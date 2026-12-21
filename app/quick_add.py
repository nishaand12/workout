"""Quick add: a coach says or types what goes on a day, and a model turns it into exercises.

"Back squat, 5 sets of 5 at 100, then three sets of ten push ups" comes back as two rows the
build page can put on a day. Nothing is saved here: the coach sees what was understood and adds
it themselves.

* The model picks each exercise from the names in this gym's library. A name that is not in the
  library comes back marked unknown, and is never added.
* What the coach said and the library's exercise names are sent to the model. Nothing else is.
* Quick add is a per-gym feature: the app owner turns it on for a gym, as with handouts.
* A gym may ask AI_QUICK_ADDS_PER_DAY times a day. Each request counts when it is made.
"""
import json
import logging
import re
from typing import List

import httpx
from fastapi import HTTPException
from sqlalchemy.orm import Session

from app import crud, handouts, library
from app.config import settings
from app.models import Exercise, Gym, User

logger = logging.getLogger("uvicorn.error")

TEXT_MAX = 600
ITEMS_MAX = 12
NAMES_MAX = 2500
VALUE_MAX = 40
NOTE_MAX = 300
INTENSITY_KINDS = ("rpe", "rir", "pct1rm")
# What a set can carry, as the build page names it.
FIELDS = ("sets", "reps", "load", "rest", "time", "distance", "intensity", "tempo")

SYSTEM_PROMPT = (
    "You turn what a strength coach or physiotherapist said into exercises for a training day. "
    "The text may come from speech recognition, so expect misheard words and no punctuation.\n\n"
    "Reply with JSON only, in this shape:\n"
    '{"items": [{"exercise": "", "said": "", "sets": "", "reps": "", "load": "", "rest": "", '
    '"time": "", "distance": "", "intensity": "", "intensity_kind": "", "tempo": "", "note": ""}]}\n\n'
    "One item per exercise, in the order they were said. Every value is a string; leave it empty "
    "when it was not said. Never guess a number.\n"
    "- exercise: the one name from the library list that is the exercise meant, copied exactly. "
    "Match abbreviations and mishearings (RDL is Romanian Deadlift). If no library name is that "
    "exercise, leave it empty. Do not pick a different exercise because it is close.\n"
    "- said: the exercise name as the coach said it, tidied up.\n"
    "- sets: a number from 1 to 10, or a range like 3-5.\n"
    "- reps: one value for every set (8, or 8-10), or one per set separated by commas (8, 6, 4).\n"
    "- load: the number as said, with its unit only if a unit was said (100, 45 lb, bodyweight).\n"
    "- rest: rest between sets, in seconds. time: how long each set lasts, in seconds.\n"
    "- distance: as said, with its unit (20 m).\n"
    "- intensity and intensity_kind: the number, and rpe, rir or pct1rm. '80 percent' is "
    "intensity 80 with pct1rm.\n"
    "- tempo: as said, like 3-1-1.\n"
    "- note: any other instruction for that exercise, in the coach's words.\n"
    "Text that is not about adding exercises gives no items."
)


def adds_used(gym: Gym) -> int:
    return int(gym.ai_adds_count or 0) if gym.ai_adds_on == handouts._today() else 0


def _count(db: Session, gym: Gym) -> None:
    """Spend one of today's requests, or refuse. The row is locked so two cannot take the last."""
    locked = db.query(Gym).filter(Gym.id == gym.id).with_for_update().first()
    used = adds_used(locked)
    if used >= settings.AI_QUICK_ADDS_PER_DAY:
        raise HTTPException(
            status_code=429,
            detail=f"This gym has used today's {settings.AI_QUICK_ADDS_PER_DAY} quick adds. More are available tomorrow.",
        )
    locked.ai_adds_on = handouts._today()
    locked.ai_adds_count = used + 1
    db.commit()


def _library_names(db: Session, user: User) -> List[str]:
    """The exercises this coach can place: their gym's library, less what the gym has hidden."""
    hidden = set(crud.hidden_exercise_ids(db, user))
    rows = db.query(Exercise.id, Exercise.name, Exercise.category, Exercise.gym_id).filter(library.visible_to(user.gym_id)).all()
    names = {}
    # A gym's own entry comes before a shared one of the same name.
    for row in sorted(rows, key=lambda r: r.gym_id is None):
        category = (row.category or "").strip().lower()
        if row.id in hidden or category in handouts.NOT_DESCRIBED or not (row.name or "").strip():
            continue
        names.setdefault(row.name.strip().lower(), row.name.strip())
    return sorted(names.values(), key=str.lower)[:NAMES_MAX]


def _ask_model(text: str, names: List[str]) -> dict:
    asked = "Library:\n" + "\n".join(names) + "\n\nThe coach said:\n" + text
    try:
        with httpx.Client(timeout=40.0) as client:
            res = client.post(
                f"{settings.OPENAI_BASE_URL}/chat/completions",
                headers={"Authorization": f"Bearer {settings.OPENAI_API_KEY}"},
                json={
                    "model": settings.OPENAI_MODEL,
                    "messages": [
                        {"role": "system", "content": SYSTEM_PROMPT},
                        {"role": "user", "content": asked},
                    ],
                    "response_format": {"type": "json_object"},
                    "max_completion_tokens": 3000,
                },
            )
    except Exception as exc:
        logger.warning(f"Quick add failed: {exc}")
        raise HTTPException(status_code=502, detail="The AI service could not be reached. Try again, or add the exercises by hand.")
    if res.status_code != 200:
        logger.warning(f"Quick add failed ({res.status_code}): {res.text[:300]}")
        if res.status_code == 429:
            raise HTTPException(status_code=502, detail="The AI service is out of credit or too busy. Try again later, or add the exercises by hand.")
        raise HTTPException(status_code=502, detail="The AI service refused the request. Try again later, or add the exercises by hand.")
    try:
        content = (res.json()["choices"][0]["message"]["content"] or "").strip()
        # Some services wrap the JSON in a code fence.
        content = re.sub(r"^```(?:json)?\s*|\s*```$", "", content)
        parsed = json.loads(content)
    except Exception:
        parsed = None
    if not isinstance(parsed, dict):
        raise HTTPException(status_code=502, detail="The AI service sent back something unreadable. Try again, or add the exercises by hand.")
    return parsed


def _value(raw, limit: int = VALUE_MAX) -> str:
    if raw is None or isinstance(raw, (dict, list, bool)):
        return ""
    return " ".join(str(raw).split())[:limit]


def _clean_items(parsed: dict, names: List[str]) -> List[dict]:
    """Only what the build page can use. The model's exercise must be one of the library's names."""
    by_key = {name.lower(): name for name in names}
    raw_items = parsed.get("items")
    items = []
    for raw in (raw_items if isinstance(raw_items, list) else [])[:ITEMS_MAX]:
        if not isinstance(raw, dict):
            continue
        name = by_key.get(_value(raw.get("exercise"), 200).lower(), "")
        said = _value(raw.get("said"), 120) or name
        if not name:
            # The coach may have said a library name exactly and the model left it out.
            name = by_key.get(said.lower(), "")
        if not name and not said:
            continue
        item = {"name": name or said, "known": bool(name), "said": said}
        for field in FIELDS:
            item[field] = _value(raw.get(field))
        for field in ("rest", "time"):
            # Seconds, as the bare number: "90 seconds" is 90.
            item[field] = re.sub(r"\s*s(ec(ond)?s?)?\.?$", "", item[field], flags=re.I)
        if not re.fullmatch(r"\d{1,2}(\s*-\s*\d{1,2})?", item["sets"]):
            item["sets"] = ""
        kind = _value(raw.get("intensity_kind")).lower()
        item["intensity_kind"] = kind if kind in INTENSITY_KINDS and item["intensity"] else ""
        item["note"] = _value(raw.get("note"), NOTE_MAX)
        items.append(item)
    return items


def understand(db: Session, user: User, text: str) -> dict:
    gym = handouts._gym(db, user)
    if not gym.quick_add_enabled:
        raise HTTPException(status_code=403, detail="Quick add is not turned on for this gym.")
    if not handouts.ai_ready():
        raise HTTPException(status_code=503, detail="Quick add is not set up. Add the exercises by hand.")
    said = " ".join((text or "").split())
    if not said:
        raise HTTPException(status_code=400, detail="Say or type what to add first.")
    if len(said) > TEXT_MAX:
        raise HTTPException(status_code=400, detail=f"Keep it under {TEXT_MAX} characters, a few exercises at a time.")
    names = _library_names(db, user)
    _count(db, gym)
    items = _clean_items(_ask_model(said, names), names)
    db.refresh(gym)
    return {"items": items, "used": adds_used(gym), "cap": settings.AI_QUICK_ADDS_PER_DAY}
