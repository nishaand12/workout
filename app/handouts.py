"""Printed handouts: a gym's own description of each exercise, and AI drafts of them.

A handout is a patient's program on paper: the days, then how to do each exercise. The page
itself is laid out in the browser. This module keeps what it prints.

Three rules hold everything together:

* Handouts are a per-gym feature. The app owner (SUPER_ADMIN_EMAILS) turns it on for a gym;
  until then every route here answers 403. Quick add (app/quick_add.py) has its own switch,
  kept here beside this one. Once plans are switched on (app/plans.py) the gym's plan decides
  both instead: handouts for everyone, AI drafts and quick add for Plus.
* Only a description a coach saved prints. An AI draft is kept beside it and waits for a coach
  to read, change and save it.
* A gym may ask for AI_DRAFTS_PER_DAY drafts a day. Each request counts when it is made, not
  when it succeeds, so a fault that keeps failing cannot keep spending.

Only the exercise's name, category and the coach's cues are sent to the model. Nothing about
any athlete is.
"""
import logging
from datetime import datetime
from typing import List, Optional

import httpx
from fastapi import HTTPException
from sqlalchemy.orm import Session

from app import access, library, plans
from app.config import settings
from app.models import Exercise, ExerciseDescription, Gym, User

logger = logging.getLogger("uvicorn.error")

TEXT_MAX = 1200
IMAGE_URL_MAX = 500
# A note or a questionnaire is not something to demonstrate.
NOT_DESCRIBED = ("notes", "questionnaire")
UNSURE = "UNSURE"

SYSTEM_PROMPT = (
    "You write the how-to text for exercises on a printed handout that a physiotherapist or "
    "strength coach gives to a patient or athlete. The reader is an adult with no training "
    "background, reading on paper at home.\n\n"
    "Given an exercise name, its category and any cues from the coach, write how to do it:\n"
    "- 3 to 5 numbered steps, one short sentence each, in the order they happen.\n"
    "- Then one line starting 'Keep in mind:' with the single most useful form point.\n"
    "- Plain words. No jargon, no brand names, no sets, reps, weights or times (the coach sets "
    "those), no medical advice, no greeting, no title, no markdown.\n"
    "- Under 90 words in total.\n"
    "- Where the coach's cues say how they want it done, follow them.\n\n"
    f"If the name is not an exercise you can recognise with confidence, or could mean several "
    f"different movements, reply with exactly {UNSURE} and nothing else. A wrong description is "
    "worse than none."
)


def ai_ready() -> bool:
    return bool(settings.OPENAI_API_KEY)


def _today() -> str:
    return datetime.utcnow().date().isoformat()


def _gym(db: Session, user: User) -> Gym:
    access.require_gym(user)
    if not (access.is_admin(user) or access.is_coach(user)):
        raise HTTPException(status_code=403, detail="Athlete accounts do not have coach tools.")
    gym = db.query(Gym).filter(Gym.id == user.gym_id).first()
    if not gym:
        raise HTTPException(status_code=404, detail="Gym not found")
    return gym


def require_enabled(db: Session, user: User) -> Gym:
    gym = _gym(db, user)
    if not plans.has_handouts(db, gym):
        raise HTTPException(status_code=403, detail="Handouts are not turned on for this gym.")
    return gym


def drafts_used(gym: Gym) -> int:
    return int(gym.ai_drafts_count or 0) if gym.ai_drafts_on == _today() else 0


def _row_payload(row: ExerciseDescription) -> dict:
    return {
        "exercise_id": row.exercise_id,
        "text": row.text or "",
        "draft": row.draft or "",
        "image_url": row.image_url or "",
        "image_mid_url": row.image_mid_url or "",
        "image_end_url": row.image_end_url or "",
        "approved_at": row.approved_at,
        "drafted_at": row.drafted_at,
    }


def _empty_payload(exercise_id: int) -> dict:
    return {"exercise_id": exercise_id, "text": "", "draft": "", "image_url": "", "image_mid_url": "", "image_end_url": "", "approved_at": None, "drafted_at": None}


def _usage(db: Session, gym: Gym) -> dict:
    return {"ai_ready": ai_ready() and plans.has_drafts(db, gym), "drafts_used": drafts_used(gym), "drafts_cap": settings.AI_DRAFTS_PER_DAY}


def context_flags(db: Session, user: User) -> dict:
    """What the coach's screen needs to know up front."""
    gym = db.query(Gym).filter(Gym.id == user.gym_id).first() if user.gym_id else None
    return {
        "handouts_enabled": bool(gym and plans.has_handouts(db, gym)),
        "ai_drafts_ready": ai_ready() and bool(gym and plans.has_drafts(db, gym)),
        "quick_add_enabled": bool(gym and plans.has_quick_add(db, gym)) and ai_ready(),
        "plan": plans.summary(db, user),
        "can_manage_features": library.is_super_admin(user),
    }


def list_descriptions(db: Session, user: User) -> dict:
    gym = require_enabled(db, user)
    rows = db.query(ExerciseDescription).filter(ExerciseDescription.gym_id == gym.id).all()
    return {**_usage(db, gym), "rows": [_row_payload(row) for row in rows if row.text or row.draft or row.image_url or row.image_mid_url or row.image_end_url]}


def _exercise(db: Session, user: User, exercise_id: int) -> Exercise:
    exercise = library.find_visible(db, user, exercise_id)
    if not exercise:
        raise HTTPException(status_code=404, detail="Exercise not found")
    return exercise


def _row(db: Session, gym: Gym, exercise: Exercise, create: bool = False) -> Optional[ExerciseDescription]:
    row = db.query(ExerciseDescription).filter(
        ExerciseDescription.gym_id == gym.id, ExerciseDescription.exercise_id == exercise.id,
    ).first()
    if not row and create:
        row = ExerciseDescription(gym_id=gym.id, exercise_id=exercise.id, text="", draft="", image_url="", image_mid_url="", image_end_url="")
        db.add(row)
    return row


def _clean_image_url(value: str) -> str:
    url = (value or "").strip()
    if not url:
        return ""
    if len(url) > IMAGE_URL_MAX or not url.lower().startswith("https://") or any(ch in url for ch in ' "<>\n\r\t'):
        raise HTTPException(status_code=400, detail="A picture link must be a full https:// address.")
    return url


def save_description(db: Session, user: User, exercise_id: int, text: Optional[str] = None,
                     image_url: Optional[str] = None, discard_draft: bool = False,
                     image_mid_url: Optional[str] = None, image_end_url: Optional[str] = None) -> dict:
    """A coach saves the text that prints. Saving it is the approval, and clears any draft."""
    gym = require_enabled(db, user)
    exercise = _exercise(db, user, exercise_id)
    row = _row(db, gym, exercise, create=True)
    if text is not None:
        cleaned = text.replace("\r\n", "\n").strip()
        if len(cleaned) > TEXT_MAX:
            raise HTTPException(status_code=400, detail=f"Keep a description under {TEXT_MAX} characters.")
        row.text = cleaned
        row.draft = ""
        row.approved_by = user.id if cleaned else None
        row.approved_at = datetime.utcnow() if cleaned else None
    for field, value in (("image_url", image_url), ("image_mid_url", image_mid_url), ("image_end_url", image_end_url)):
        if value is not None:
            setattr(row, field, _clean_image_url(value))
    if discard_draft:
        row.draft = ""
    db.commit()
    db.refresh(row)
    return _row_payload(row)


def _count_draft(db: Session, gym: Gym) -> None:
    """Spend one of today's drafts, or refuse. The row is locked so two requests cannot both
    take the last one."""
    locked = db.query(Gym).filter(Gym.id == gym.id).with_for_update().first()
    today = _today()
    used = int(locked.ai_drafts_count or 0) if locked.ai_drafts_on == today else 0
    if used >= settings.AI_DRAFTS_PER_DAY:
        raise HTTPException(
            status_code=429,
            detail=f"This gym has used today's {settings.AI_DRAFTS_PER_DAY} AI drafts. More are available tomorrow, or write this one yourself.",
        )
    locked.ai_drafts_on = today
    locked.ai_drafts_count = used + 1
    db.commit()


def _ask_model(name: str, category: str, cues: str) -> str:
    """One description from the model. Raises HTTPException with words a coach can act on."""
    asked = f"Exercise: {name}\nCategory: {category or 'Strength'}"
    if cues.strip():
        asked += f"\nCoach's cues: {cues.strip()[:500]}"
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
                    # Room for a reasoning model's own thinking as well as ninety words.
                    "max_completion_tokens": 2000,
                },
            )
    except Exception as exc:
        logger.warning(f"AI draft failed: {exc}")
        raise HTTPException(status_code=502, detail="The AI service could not be reached. Try again, or write this one yourself.")
    if res.status_code != 200:
        logger.warning(f"AI draft failed ({res.status_code}): {res.text[:300]}")
        if res.status_code == 429:
            raise HTTPException(status_code=502, detail="The AI service is out of credit or too busy. Try again later, or write this one yourself.")
        raise HTTPException(status_code=502, detail="The AI service refused the request. Try again later, or write this one yourself.")
    try:
        text = (res.json()["choices"][0]["message"]["content"] or "").strip()
    except Exception:
        text = ""
    if not text:
        raise HTTPException(status_code=502, detail="The AI service sent nothing back. Try again, or write this one yourself.")
    return text


def draft_description(db: Session, user: User, exercise_id: int) -> dict:
    """Ask the model for a draft and keep it beside the gym's text. It does not print until a
    coach saves it."""
    gym = require_enabled(db, user)
    if not ai_ready():
        raise HTTPException(status_code=503, detail="AI drafts are not set up. Write the description yourself.")
    if not plans.has_drafts(db, gym):
        raise HTTPException(status_code=403, detail="AI drafts are part of the Plus plan. Write the description yourself.")
    exercise = _exercise(db, user, exercise_id)
    if (exercise.category or "").strip().lower() in NOT_DESCRIBED:
        raise HTTPException(status_code=400, detail="Notes and questionnaires do not have a description.")
    view = library.resolve_one(db, user, exercise)
    _count_draft(db, gym)
    text = _ask_model(exercise.name, exercise.category or "", view.default_notes or "")
    db.refresh(gym)
    if text.strip().strip(".").upper() == UNSURE:
        raise HTTPException(
            status_code=422,
            detail=f"The AI could not tell what “{exercise.name}” is, so it wrote nothing. Write this one yourself.",
        )
    row = _row(db, gym, exercise, create=True)
    row.draft = text[:TEXT_MAX]
    row.drafted_at = datetime.utcnow()
    db.commit()
    db.refresh(row)
    return {**_row_payload(row), **_usage(db, gym)}


# ------------------------------------------------------------------ the app owner's switch

def _require_owner(user: User) -> None:
    if not library.is_super_admin(user):
        raise HTTPException(status_code=403, detail="Only the app owner can do that.")


def _features_payload(db: Session, gym: Gym) -> dict:
    used = int(gym.ai_adds_count or 0) if gym.ai_adds_on == _today() else 0
    return {
        "id": gym.id, "name": gym.name,
        "handouts_enabled": bool(gym.handouts_enabled), "quick_add_enabled": bool(gym.quick_add_enabled),
        "drafts_used": drafts_used(gym), "quick_adds_used": used,
        **plans.owner_view(db, gym),
    }


def list_gym_features(db: Session, user: User) -> List[dict]:
    _require_owner(user)
    return [_features_payload(db, gym) for gym in db.query(Gym).order_by(Gym.name.asc()).all()]


def set_gym_features(db: Session, user: User, gym_id: int, handouts_enabled: Optional[bool] = None,
                     quick_add_enabled: Optional[bool] = None, free: Optional[bool] = None) -> dict:
    _require_owner(user)
    gym = db.query(Gym).filter(Gym.id == gym_id).first()
    if not gym:
        raise HTTPException(status_code=404, detail="Gym not found")
    if handouts_enabled is not None:
        gym.handouts_enabled = bool(handouts_enabled)
    if quick_add_enabled is not None:
        gym.quick_add_enabled = bool(quick_add_enabled)
    db.commit()
    if free is not None:
        plans.set_free(db, gym, free)
    return _features_payload(db, gym)
