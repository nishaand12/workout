"""Saved programs: a run of days a coach keeps to put on a calendar again.

The builder in the browser owns what a day looks like, so a program is stored as the days the
builder sent, and handed back the same way. The server checks the shape and size, keeps the
title and notes, and counts the days. Putting a program on a calendar happens in the builder,
which saves each day the way it saves any other edit.

A coach sees and changes only the programs they saved.
"""
import json
from typing import List, Optional

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app import access, crud
from app.models import SavedProgram, User

TITLE_MAX = 255
NOTES_MAX = 4000
# A year of days, counting rest days inside the run.
MAX_DAYS = 366
MAX_ITEMS_PER_DAY = 80
BODY_MAX_BYTES = 2_000_000


def _require_coach(user: User) -> None:
    access.require_gym(user)
    if not crud._staff_user(user):
        raise HTTPException(status_code=403, detail="Saved programs are for coaches.")


def _clean_days(raw) -> List[dict]:
    """The days as sent, with only what a day holds, in order, one per offset."""
    if not isinstance(raw, list):
        raise HTTPException(status_code=400, detail="A program needs its days.")
    by_offset = {}
    for day in raw:
        if not isinstance(day, dict):
            continue
        try:
            offset = int(day.get("offset"))
        except (TypeError, ValueError):
            continue
        if offset < 0 or offset >= MAX_DAYS:
            raise HTTPException(status_code=400, detail=f"A program can run up to {MAX_DAYS} days.")
        items = [it for it in (day.get("items") or []) if isinstance(it, dict)] if isinstance(day.get("items"), list) else []
        if len(items) > MAX_ITEMS_PER_DAY:
            raise HTTPException(status_code=400, detail="One of those days has too many items to save.")
        if not items:
            continue
        by_offset[offset] = {
            "offset": offset,
            "title": str(day.get("title") or "")[:255],
            "color": str(day.get("color") or "")[:20],
            "items": items,
        }
    return [by_offset[key] for key in sorted(by_offset)]


def _payload(row: SavedProgram, with_days: bool = False) -> dict:
    out = {
        "id": row.id,
        "title": row.title,
        "notes": row.notes or "",
        "day_count": row.day_count or 1,
        "workout_count": row.workout_count or 0,
        "created_at": row.created_at,
        "updated_at": row.updated_at,
    }
    if with_days:
        try:
            out["days"] = (json.loads(row.body) or {}).get("days", []) if row.body else []
        except (TypeError, ValueError):
            out["days"] = []
    return out


def _title(value: Optional[str]) -> str:
    title = (value or "").strip()
    if not title:
        raise HTTPException(status_code=400, detail="Give the program a title.")
    return title[:TITLE_MAX]


def _own(db: Session, user: User, program_id: int) -> SavedProgram:
    _require_coach(user)
    row = db.query(SavedProgram).filter(SavedProgram.id == program_id, SavedProgram.coach_id == user.id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Saved program not found.")
    return row


def list_programs(db: Session, user: User) -> List[dict]:
    _require_coach(user)
    rows = db.query(SavedProgram).filter(SavedProgram.coach_id == user.id).order_by(
        SavedProgram.title.asc(), SavedProgram.id.asc()
    ).all()
    return [_payload(row) for row in rows]


def get_program(db: Session, user: User, program_id: int) -> dict:
    return _payload(_own(db, user, program_id), with_days=True)


def create_program(db: Session, user: User, title: str, notes: str, day_count: int, days) -> dict:
    _require_coach(user)
    clean = _clean_days(days)
    if not clean:
        raise HTTPException(status_code=400, detail="There are no workouts in those days to save.")
    body = json.dumps({"days": clean})
    if len(body.encode("utf-8")) > BODY_MAX_BYTES:
        raise HTTPException(status_code=400, detail="That is too much to save as one program. Save a shorter run of days.")
    span = max(int(day_count or 0), clean[-1]["offset"] + 1)
    if span > MAX_DAYS:
        raise HTTPException(status_code=400, detail=f"A program can run up to {MAX_DAYS} days.")
    row = SavedProgram(
        gym_id=user.gym_id, coach_id=user.id, title=_title(title), notes=(notes or "").strip()[:NOTES_MAX],
        day_count=span, workout_count=len(clean), body=body,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return _payload(row)


def update_program(db: Session, user: User, program_id: int, title: Optional[str], notes: Optional[str]) -> dict:
    row = _own(db, user, program_id)
    if title is not None:
        row.title = _title(title)
    if notes is not None:
        row.notes = notes.strip()[:NOTES_MAX]
    db.commit()
    db.refresh(row)
    return _payload(row)


def delete_program(db: Session, user: User, program_id: int) -> None:
    row = _own(db, user, program_id)
    db.delete(row)
    db.commit()
