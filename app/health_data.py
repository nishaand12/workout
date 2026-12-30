"""Apple Health data an athlete chooses to share, sent by the iPhone app.

The athlete connects on their own phone and picks, kind by kind, what the coaches and admins who
can already see them may look at. Nothing is shown to anyone else until they pick it. Disconnecting
deletes everything stored here. None of it is ever sent to the AI service.

The app keeps its own upload key, because it sends in the background after a sign-in has run out.
That key can only add to its owner's health data: it cannot read anything or sign in. Only its hash
is stored.
"""
import hashlib
import secrets
from datetime import date, datetime, timedelta
from typing import List, Optional

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.models import HealthConnection, HealthDay, HealthWorkout, User
from app.schemas import HealthUpload

# kind -> the HealthDay column it is kept in. Workouts have a table of their own.
DAY_COLUMNS = {
    "sleep": "sleep_minutes",
    "resting_hr": "resting_hr",
    "hrv": "hrv_ms",
    "steps": "steps",
}
KINDS = tuple(DAY_COLUMNS) + ("workouts",)
SHOW_DAYS = 30


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def shared_kinds(row: Optional[HealthConnection]) -> List[str]:
    picked = set((row.shared or "").split(",")) if row else set()
    return [kind for kind in KINDS if kind in picked]


def _clean(shared: List[str]) -> str:
    unknown = [kind for kind in shared if kind not in KINDS]
    if unknown:
        raise HTTPException(status_code=400, detail="That is not something the app shares.")
    return ",".join(kind for kind in KINDS if kind in shared)


def connect(db: Session, user: User, shared: List[str]) -> str:
    """Record the athlete's agreement and hand their phone a new upload key. An older phone's key
    stops working, so one phone sends at a time."""
    picked = _clean(shared)
    token = secrets.token_urlsafe(32)
    row = db.get(HealthConnection, user.id)
    if not row:
        row = HealthConnection(user_id=user.id)
        db.add(row)
    row.token_hash = _hash(token)
    row.shared = picked
    row.consented_at = datetime.utcnow()
    db.commit()
    return token


def set_shared(db: Session, user: User, shared: List[str]) -> None:
    row = db.get(HealthConnection, user.id)
    if not row:
        raise HTTPException(status_code=404, detail="Apple Health is not connected.")
    row.shared = _clean(shared)
    db.commit()


def erase(db: Session, user_id: int, commit: bool = True) -> None:
    for model in (HealthWorkout, HealthDay, HealthConnection):
        db.query(model).filter(model.user_id == user_id).delete(synchronize_session=False)
    if commit:
        db.commit()


def _bounds(today: date) -> tuple:
    # A phone's date can be a day ahead of the server's.
    return (today - timedelta(days=60)).isoformat(), (today + timedelta(days=1)).isoformat()


def receive(db: Session, token: str, body: HealthUpload) -> None:
    """Store what a phone sent. A figure that was left out is kept as it is; one sent as null has
    gone from Apple Health, so it goes from here too."""
    # The lock makes two uploads from one phone take turns, and holds off a disconnect.
    row = db.query(HealthConnection).filter(
        HealthConnection.token_hash == _hash(token or "")
    ).with_for_update().first()
    user = db.get(User, row.user_id) if row else None
    if not user or not user.is_active:
        raise HTTPException(status_code=401, detail="This phone is not connected.")
    first, last = _bounds(datetime.utcnow().date())
    dates = [day.date for day in body.days if first <= day.date <= last]
    have = {d.date: d for d in db.query(HealthDay).filter(
        HealthDay.user_id == user.id, HealthDay.date.in_(dates))} if dates else {}
    for day in body.days:
        if not first <= day.date <= last:
            continue
        stored = have.get(day.date)
        if not stored:
            stored = have[day.date] = HealthDay(user_id=user.id, date=day.date)
            db.add(stored)
        for column in DAY_COLUMNS.values():
            if column in day.model_fields_set:
                setattr(stored, column, getattr(day, column))
    if body.workouts is not None and body.workouts_from:
        # The phone sends every workout from this day on, so what is missing was deleted there.
        start = max(body.workouts_from, first)
        db.query(HealthWorkout).filter(
            HealthWorkout.user_id == user.id, HealthWorkout.date >= start
        ).delete(synchronize_session=False)
        for item in {w.source_id: w for w in body.workouts}.values():
            if start <= item.date <= last:
                db.add(HealthWorkout(user_id=user.id, **item.model_dump()))
    row.last_upload_at = datetime.utcnow()
    db.commit()


def summary(db: Session, user_id: int, only_shared: bool = False) -> dict:
    """The last month, newest first. only_shared is what a coach gets: just the kinds picked."""
    row = db.get(HealthConnection, user_id)
    shared = shared_kinds(row)
    kinds = shared if only_shared else list(KINDS)
    if not row or not kinds:
        return {"connected": bool(row) and not only_shared, "shared": shared, "last_upload_at": None, "days": [], "workouts": []}
    since = (datetime.utcnow().date() - timedelta(days=SHOW_DAYS)).isoformat()
    columns = [DAY_COLUMNS[kind] for kind in kinds if kind in DAY_COLUMNS]
    days = []
    for day in db.query(HealthDay).filter(
        HealthDay.user_id == user_id, HealthDay.date >= since
    ).order_by(HealthDay.date.desc()):
        figures = {column: getattr(day, column) for column in columns}
        if any(value is not None for value in figures.values()):
            days.append({"date": day.date, **figures})
    workouts = []
    if "workouts" in kinds:
        workouts = [{"date": w.date, "started": w.started, "name": w.name, "minutes": w.minutes} for w in db.query(
            HealthWorkout
        ).filter(HealthWorkout.user_id == user_id, HealthWorkout.date >= since).order_by(
            HealthWorkout.date.desc(), HealthWorkout.started.desc())]
    return {"connected": True, "shared": shared, "last_upload_at": row.last_upload_at, "days": days, "workouts": workouts}


def sharing_ids(db: Session, user_ids: List[int]) -> set:
    """Which of these people let their coaches see something."""
    if not user_ids:
        return set()
    return {row[0] for row in db.query(HealthConnection.user_id).filter(
        HealthConnection.user_id.in_(user_ids), HealthConnection.shared != "")}
