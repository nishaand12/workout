"""Quick add: a coach says or types what goes on a day, and a model turns it into a change plan.

"Back squat, 5 sets of 5 at 100, then three sets of ten push ups" comes back as a plan the
build page can show. Nothing is saved here: the coach sees the plan and applies it themselves.

* The model reads the coach's words into a structured plan: a workout title, and rows with the
  name as said, a letter, sets, reps, and the rest. It does not have to copy a library name.
* The app then matches each row to the gym's library. Names come first. If no name matches, a
  saved handout description may. One clear match is used; several matches wait for the coach
  to pick. A name that is not in the library comes back marked unknown, and is never added.
* What the coach said, the library's exercise names, and the gym's chain names are sent to the
  model. Descriptions stay on the server and are used only for matching.
* Quick add is a per-gym feature: the app owner turns it on for a gym, as with handouts.
* A gym may ask AI_QUICK_ADDS_PER_DAY times a day. Each request counts when it is made.
"""
import json
import logging
import re
import unicodedata
from typing import Dict, List, Optional, Tuple

import httpx
from fastapi import HTTPException
from sqlalchemy.orm import Session

from app import crud, handouts, library
from app.config import settings
from app.models import Exercise, ExerciseChain, ExerciseDescription, Gym, User

logger = logging.getLogger("uvicorn.error")

TEXT_MAX = 600
ITEMS_MAX = 12
NAMES_MAX = 2500
VALUE_MAX = 40
INTENSITY_MAX = 80
NOTE_MAX = 300
TITLE_MAX = 120
CANDIDATES_MAX = 6
INTENSITY_KINDS = ("rpe", "rir", "pct1rm")
LETTERS = set("ABCDEFGHIJ")
# What a set can carry, as the build page names it.
FIELDS = ("sets", "reps", "load", "rest", "time", "distance", "intensity", "tempo")

SYSTEM_PROMPT = (
    "You turn what a strength coach or physiotherapist said into a plan for one training day. "
    "The text may come from speech recognition, so expect misheard words and no punctuation.\n\n"
    "Reply with JSON only, in this shape:\n"
    '{"title": "", "items": [{"said": "", "kind": "", "letter": "", "sets": "", "reps": "", '
    '"load": "", "rest": "", "time": "", "distance": "", "intensity": "", "intensity_kind": "", '
    '"tempo": "", "note": ""}]}\n\n'
    "title: the workout name if they asked to set or change it, else empty.\n"
    "One item per exercise or chain, in the order they were said. Every value is a string; "
    "leave it empty when it was not said. Never guess a number.\n"
    "- said: the exercise or chain name as the coach said it, tidied up. Keep their words; "
    "do not replace them with a different movement.\n"
    "- kind: chain if they asked for a saved chain, warm-up, circuit, or cooldown by name; "
    "exercise if it is one movement; empty if you cannot tell.\n"
    "- letter: A to J if they named a letter or a superset slot, else empty.\n"
    "- sets: a number from 1 to 10, or a range like 3-5.\n"
    "- reps: one value for every set (8, or 8-10), or one per set separated by commas (8, 6, 4).\n"
    "- load: the number as said, with its unit only if a unit was said (100, 45 lb, bodyweight).\n"
    "- rest: rest between sets, in seconds. time: how long each set lasts, in seconds.\n"
    "- distance: as said, with its unit (20 m).\n"
    "- intensity and intensity_kind: the number, and rpe, rir or pct1rm. '80 percent' is "
    "intensity 80 with pct1rm. If only some sets have an intensity, give one value per set, "
    "separated by commas, with an empty slot where none was said (, , , 7-8, 7-8).\n"
    "- tempo: as said, like 3-1-1.\n"
    "- note: any other instruction for that exercise, in the coach's words.\n"
    "Text that is not about adding exercises or naming the workout gives an empty title and no items."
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


def search_key(text: str) -> str:
    raw = unicodedata.normalize("NFD", str(text or ""))
    raw = "".join(ch for ch in raw if unicodedata.category(ch) != "Mn")
    return "".join(ch for ch in raw.lower() if ch.isalnum())


def search_words(text: str) -> List[str]:
    raw = unicodedata.normalize("NFD", str(text or ""))
    raw = "".join(ch for ch in raw if unicodedata.category(ch) != "Mn").lower()
    return [word for word in re.split(r"[^0-9a-z]+", raw) if word]


def _stem(word: str) -> str:
    if len(word) > 3 and word.endswith("s") and not word.endswith("ss"):
        return word[:-1]
    return word


def _stem_key(text: str) -> str:
    return "".join(_stem(word) for word in search_words(text))


def _text_matches(hay: str, query: str) -> bool:
    q = search_key(query)
    if not q:
        return False
    key = search_key(hay)
    if q in key or _stem_key(query) and _stem_key(query) in _stem_key(hay):
        return True
    words = [_stem(word) for word in search_words(query)]
    hay_words = [_stem(word) for word in search_words(hay)]
    return bool(words) and all(word in hay_words or word in _stem_key(hay) for word in words)


def _rank(hay: str, query: str) -> int:
    """Lower is a closer name match. 9 means no match."""
    if not search_key(query) or not search_key(hay):
        return 9
    if search_key(hay) == search_key(query) or _stem_key(hay) == _stem_key(query):
        return 0
    if _stem_key(hay).startswith(_stem_key(query)) or _stem_key(query).startswith(_stem_key(hay)):
        return 1
    if _text_matches(hay, query):
        return 2
    return 9


def _pick(rows: List[dict], query: str) -> Tuple[Optional[dict], List[dict]]:
    ranked = []
    for row in rows:
        rank = _rank(row["name"], query)
        if rank < 9:
            ranked.append((rank, row["name"].lower(), row))
    if not ranked:
        return None, []
    ranked.sort(key=lambda item: (item[0], item[1]))
    best = ranked[0][0]
    top = [row for rank, _, row in ranked if rank == best]
    if len(top) == 1:
        return top[0], []
    return None, top[:CANDIDATES_MAX]


def _library_exercises(db: Session, user: User) -> List[dict]:
    """The exercises this coach can place: their gym's library, less what they have hidden."""
    hidden = set(crud.hidden_exercise_ids(db, user))
    rows = db.query(Exercise.id, Exercise.name, Exercise.category, Exercise.gym_id).filter(library.visible_to(user.gym_id)).all()
    found = {}
    # A gym's own entry comes before a shared one of the same name.
    for row in sorted(rows, key=lambda r: r.gym_id is None):
        category = (row.category or "").strip().lower()
        name = (row.name or "").strip()
        if row.id in hidden or category in handouts.NOT_DESCRIBED or not name:
            continue
        found.setdefault(name.lower(), {"kind": "exercise", "id": row.id, "name": name})
    return sorted(found.values(), key=lambda row: row["name"].lower())[:NAMES_MAX]


def _library_chains(db: Session, user: User) -> List[dict]:
    hidden = set(crud.hidden_chain_ids(db, user))
    rows = db.query(ExerciseChain).filter(ExerciseChain.gym_id == user.gym_id).all() if user.gym_id else []
    found = []
    for row in rows:
        name = (row.name or "").strip()
        if row.id in hidden or not name:
            continue
        found.append({"kind": "chain", "id": row.id, "name": name})
    return sorted(found, key=lambda row: row["name"].lower())


def _descriptions(db: Session, gym: Gym, exercises: List[dict]) -> Dict[int, str]:
    if not gym.handouts_enabled:
        return {}
    ids = [row["id"] for row in exercises]
    if not ids:
        return {}
    rows = db.query(ExerciseDescription).filter(
        ExerciseDescription.gym_id == gym.id,
        ExerciseDescription.exercise_id.in_(ids),
    ).all()
    return {row.exercise_id: row.text for row in rows if (row.text or "").strip()}


def match_said(said: str, kind: str, exercises: List[dict], chains: List[dict], descriptions: Dict[int, str]) -> dict:
    """Match what was said to one library row, or return the choices when several fit."""
    query = (said or "").strip()
    empty = {"name": query, "known": False, "kind": kind or "exercise", "id": 0, "matched_by": "", "candidates": []}
    if not query:
        return empty
    want = (kind or "").strip().lower()
    exercise_hit, exercise_choices = (None, []) if want == "chain" else _pick(exercises, query)
    chain_hit, chain_choices = (None, []) if want == "exercise" else _pick(chains, query)
    if exercise_hit and not chain_hit and not chain_choices:
        return {**exercise_hit, "known": True, "matched_by": "name", "candidates": []}
    if chain_hit and not exercise_hit and not exercise_choices:
        return {**chain_hit, "known": True, "matched_by": "name", "candidates": []}
    choices = exercise_choices + chain_choices
    if exercise_hit:
        choices = [exercise_hit] + choices
    if chain_hit:
        choices = [chain_hit] + choices
    if choices:
        return {**empty, "candidates": choices[:CANDIDATES_MAX]}
    if want == "chain" or not descriptions:
        return empty
    desc_rows = []
    for row in exercises:
        text = descriptions.get(row["id"]) or ""
        if text and _text_matches(text, query):
            desc_rows.append(row)
    if len(desc_rows) == 1:
        return {**desc_rows[0], "known": True, "matched_by": "description", "candidates": []}
    if desc_rows:
        return {**empty, "candidates": desc_rows[:CANDIDATES_MAX]}
    return empty


def _library_names(db: Session, user: User) -> List[str]:
    return [row["name"] for row in _library_exercises(db, user)]


def _ask_model(text: str, names: List[str], chains: List[str]) -> dict:
    asked = "Library:\n" + "\n".join(names)
    if chains:
        asked += "\n\nChains:\n" + "\n".join(chains)
    asked += "\n\nThe coach said:\n" + text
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


def _letter(raw) -> str:
    letter = _value(raw, 8).upper().replace("LETTER", "").strip()
    return letter if letter in LETTERS else ""


def _clean_items(parsed: dict, exercises: List[dict], chains: List[dict], descriptions: Dict[int, str]) -> List[dict]:
    """Match each row to the library. The model does not have to copy a library name."""
    raw_items = parsed.get("items")
    items = []
    for raw in (raw_items if isinstance(raw_items, list) else [])[:ITEMS_MAX]:
        if not isinstance(raw, dict):
            continue
        said = _value(raw.get("said"), 120) or _value(raw.get("exercise"), 120)
        kind = _value(raw.get("kind"), 20).lower()
        if kind not in ("exercise", "chain"):
            kind = ""
        if not said:
            continue
        matched = match_said(said, kind, exercises, chains, descriptions)
        # An older reply may still name the library exercise exactly.
        if not matched["known"]:
            named = _value(raw.get("exercise"), 200)
            if named and named.lower() != said.lower():
                older = match_said(named, kind, exercises, chains, descriptions)
                if older["known"]:
                    matched = older
        item = {
            "name": matched["name"] if matched["known"] else said,
            "known": matched["known"],
            "said": said,
            "kind": matched["kind"] if matched["known"] else (kind or "exercise"),
            "id": matched["id"] if matched["known"] else 0,
            "matched_by": matched.get("matched_by") or "",
            "candidates": matched.get("candidates") or [],
            "letter": _letter(raw.get("letter")),
        }
        for field in FIELDS:
            limit = INTENSITY_MAX if field == "intensity" else VALUE_MAX
            item[field] = _value(raw.get(field), limit)
        for field in ("rest", "time"):
            # Seconds, as the bare number: "90 seconds" is 90.
            item[field] = re.sub(r"\s*s(ec(ond)?s?)?\.?$", "", item[field], flags=re.I)
        if not re.fullmatch(r"\d{1,2}(\s*-\s*\d{1,2})?", item["sets"]):
            item["sets"] = ""
        intensity_kind = _value(raw.get("intensity_kind")).lower()
        item["intensity_kind"] = intensity_kind if intensity_kind in INTENSITY_KINDS and item["intensity"] else ""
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
    exercises = _library_exercises(db, user)
    chains = _library_chains(db, user)
    descriptions = _descriptions(db, gym, exercises)
    _count(db, gym)
    parsed = _ask_model(said, [row["name"] for row in exercises], [row["name"] for row in chains])
    items = _clean_items(parsed, exercises, chains, descriptions)
    db.refresh(gym)
    return {
        "title": _value(parsed.get("title"), TITLE_MAX),
        "items": items,
        "used": adds_used(gym),
        "cap": settings.AI_QUICK_ADDS_PER_DAY,
    }
