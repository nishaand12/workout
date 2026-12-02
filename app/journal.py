"""What athletes write, and where their coach reads it.

Three kinds of writing meet here:

* a note on one exercise of one day, which also shows in that exercise's history;
* the note to the coach on a workout, which is a thread the coach can reply in;
* journal entries.

The coach reads all three for the athletes they can see. An athlete reads their own.
A coach's or admin's own journal stays private to them.
"""
import json
from datetime import datetime, timezone
from typing import List, Optional

from fastapi import HTTPException
from sqlalchemy import desc, or_
from sqlalchemy.orm import Session, joinedload, selectinload

from app import access, crud
from app.models import (
    Exercise,
    ExerciseNote,
    GymItem,
    SessionMessage,
    SetLog,
    User,
    Workout,
    WorkoutExercise,
    WorkoutSession,
)

NOTE_MAX = 2000
HISTORY_LIMIT = 40
FEED_LIMIT = 150


def _stamp(value: Optional[datetime]) -> str:
    """A stored timestamp (naive UTC) as ISO text a browser reads in its own time zone."""
    if not value:
        return ""
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _workout_date(workout: Optional[Workout], stamp: Optional[datetime]) -> str:
    return (workout.calendar_date if workout and workout.calendar_date else "") or crud.eastern_date_iso(stamp)


def _clean(text: Optional[str]) -> str:
    return (text or "").strip()[:NOTE_MAX]


def _entered(log: SetLog) -> dict:
    """What the athlete typed for a set beyond weight and reps: time, distance, and so on."""
    try:
        details = json.loads(log.details) if log.details else {}
    except (TypeError, ValueError):
        return {}
    entered = details.get("athlete") if isinstance(details, dict) else None
    if not isinstance(entered, dict):
        return {}
    return {str(key): str(value) for key, value in entered.items() if value is not None and str(value).strip() != ""}


def _set_touched(log: SetLog) -> bool:
    return bool(log.completed or (log.weight or 0) or (log.reps or 0) or _entered(log))


# ---------------------------------------------------------------------------
# Exercise notes
# ---------------------------------------------------------------------------

def save_exercise_note(db: Session, viewer: User, session_id: int, workout_exercise_id: int, body: str) -> dict:
    """Write, change, or clear (empty text) the note on one exercise of one session.

    Returns the note, with "changed" telling whether the text is different from before.
    """
    session = crud.session_for_writer(db, viewer, session_id)
    row = db.query(WorkoutExercise).filter(
        WorkoutExercise.id == workout_exercise_id,
        WorkoutExercise.workout_id == session.workout_id,
    ).first()
    if not row:
        raise HTTPException(status_code=400, detail="That exercise is not in this session's workout.")
    text = _clean(body)
    note = db.query(ExerciseNote).filter(
        ExerciseNote.session_id == session.id,
        ExerciseNote.workout_exercise_id == row.id,
    ).first()
    before = (note.body or "") if note else ""
    if not text:
        if note:
            db.delete(note)
            db.commit()
        return {"id": None, "session_id": session.id, "workout_exercise_id": row.id, "body": "", "changed": bool(before)}
    if not note:
        note = ExerciseNote(
            session_id=session.id,
            workout_exercise_id=row.id,
            user_id=session.user_id,
            exercise_id=row.exercise_id,
        )
        db.add(note)
    note.body = text
    db.commit()
    db.refresh(note)
    return {
        "id": note.id,
        "session_id": session.id,
        "workout_exercise_id": row.id,
        "body": note.body,
        "changed": before != text,
        "exercise_name": row.exercise.name if row.exercise else "",
    }


# ---------------------------------------------------------------------------
# Exercise history
# ---------------------------------------------------------------------------

def exercise_history(db: Session, viewer: User, exercise_id: int, user_id: Optional[int] = None) -> dict:
    """Every day one athlete logged one exercise: the sets, and the note they left. Newest first."""
    target = viewer
    if user_id is not None and user_id != viewer.id:
        target = crud.get_user(db, user_id)
        if not target or not access.can_see_user(db, viewer, target):
            raise HTTPException(status_code=403, detail="You cannot see that athlete.")
    exercise = db.query(Exercise).filter(Exercise.id == exercise_id).first()
    if not exercise:
        raise HTTPException(status_code=404, detail="Exercise not found.")

    rows = (
        db.query(SetLog, WorkoutSession, Workout)
        .join(WorkoutSession, SetLog.session_id == WorkoutSession.id)
        .join(WorkoutExercise, SetLog.workout_exercise_id == WorkoutExercise.id)
        .join(Workout, WorkoutSession.workout_id == Workout.id)
        .filter(WorkoutSession.user_id == target.id, WorkoutExercise.exercise_id == exercise_id)
        .all()
    )
    entries = {}

    def entry_for(session: WorkoutSession, workout: Optional[Workout], we_id: int) -> dict:
        key = (session.id, we_id)
        if key not in entries:
            entries[key] = {
                "session_id": session.id,
                "workout_exercise_id": we_id,
                "workout_title": workout.title if workout else "",
                "date": _workout_date(workout, session.start_time),
                "sets": [],
                "note": "",
            }
        return entries[key]

    for log, session, workout in rows:
        if not _set_touched(log):
            continue
        entry_for(session, workout, log.workout_exercise_id)["sets"].append({
            "set_number": log.set_number,
            "weight": log.weight or 0,
            "reps": log.reps or 0,
            "completed": bool(log.completed),
            "entered": _entered(log),
        })

    notes = (
        db.query(ExerciseNote, WorkoutSession, Workout)
        .join(WorkoutSession, ExerciseNote.session_id == WorkoutSession.id)
        .join(Workout, WorkoutSession.workout_id == Workout.id)
        .filter(ExerciseNote.user_id == target.id, ExerciseNote.exercise_id == exercise_id)
        .all()
    )
    for note, session, workout in notes:
        if (note.body or "").strip():
            entry_for(session, workout, note.workout_exercise_id)["note"] = note.body

    ordered = sorted(entries.values(), key=lambda e: (e["date"], e["session_id"]), reverse=True)[:HISTORY_LIMIT]
    for entry in ordered:
        entry["sets"].sort(key=lambda s: s["set_number"])
    return {
        "exercise_id": exercise.id,
        "exercise_name": exercise.name,
        "user_id": target.id,
        "user_name": target.name or "",
        "load_unit": "lbs" if str(target.load_unit or "").lower() == "lbs" else "kg",
        "entries": ordered,
    }


# ---------------------------------------------------------------------------
# The thread on a workout: the athlete's note to their coach, and the replies
# ---------------------------------------------------------------------------

def _message_payload(message: SessionMessage, session: WorkoutSession, viewer: User) -> dict:
    author = message.author
    return {
        "id": message.id,
        "author_id": message.author_id,
        "author_name": (author.name if author else "") or "",
        "from_athlete": message.author_id == session.user_id,
        "mine": message.author_id == viewer.id,
        "body": message.body or "",
        "at": _stamp(message.created_at),
    }


def thread(session: WorkoutSession, viewer: User, owner: Optional[User] = None) -> List[dict]:
    """The session's messages, oldest first. A note sent before threads existed opens the thread."""
    rows = list(session.messages)
    out = [_message_payload(m, session, viewer) for m in rows]
    opener = (session.athlete_note or "").strip()
    if opener and not any(m.author_id == session.user_id for m in rows):
        person = owner or session.user
        out.insert(0, {
            "id": None,
            "author_id": session.user_id,
            "author_name": (person.name if person else "") or "",
            "from_athlete": True,
            "mine": session.user_id == viewer.id,
            "body": opener,
            "at": _stamp(session.start_time),
        })
    return out


def add_message(db: Session, session: WorkoutSession, author: User, body: str) -> Optional[SessionMessage]:
    """Add one message to a session's thread. Returns None when the same text was just sent."""
    text = _clean(body)
    if not text:
        raise HTTPException(status_code=400, detail="Write a message first.")
    from_athlete = author.id == session.user_id
    rows = list(session.messages)
    opener = (session.athlete_note or "").strip()
    if opener and not any(m.author_id == session.user_id for m in rows):
        # Keep the note the athlete sent before threads existed as the thread's first message.
        db.add(SessionMessage(
            session_id=session.id, author_id=session.user_id, body=opener,
            created_at=session.start_time or datetime.utcnow(),
        ))
        db.flush()
        if from_athlete and opener == text:
            db.commit()
            return None
    elif rows and rows[-1].author_id == author.id and (rows[-1].body or "") == text:
        return None
    message = SessionMessage(session_id=session.id, author_id=author.id, body=text)
    db.add(message)
    if from_athlete:
        session.athlete_note = text
    db.commit()
    db.refresh(message)
    db.refresh(session)
    return message


def athlete_message(db: Session, user: User, workout_id: int, note: str):
    """The athlete sends a note to their coach on one of their workouts. Returns (session, message)."""
    session = crud.athlete_note_session(db, user, workout_id)
    message = add_message(db, session, user, note)
    return session, message


def reply(db: Session, viewer: User, session_id: int, body: str):
    """Anyone in the thread writes in it: the athlete, their coach, or a gym admin."""
    session = crud.session_for_writer(db, viewer, session_id)
    message = add_message(db, session, viewer, body)
    return session, message


# ---------------------------------------------------------------------------
# The feed: notes, threads, and journal entries, newest first
# ---------------------------------------------------------------------------

def _feed_people(db: Session, viewer: User, mine: bool, calendar_id: Optional[int], user_id: Optional[int]) -> List[User]:
    staff = crud._staff_user(viewer)
    if mine or not staff:
        return [viewer]
    if user_id:
        target = crud.get_user(db, user_id)
        if not target or not access.can_see_user(db, viewer, target):
            raise HTTPException(status_code=403, detail="You cannot see that athlete.")
        return [target]
    if access.is_admin(viewer):
        people = [
            u for u in db.query(User).filter(User.gym_id == viewer.gym_id).all()
            if u.id != viewer.id and (u.team_id or "athlete" in u.roles)
        ]
    else:
        people = access.athletes_for(db, viewer)
    if calendar_id:
        calendar = crud.require_calendar(db, viewer, calendar_id)
        on_calendar = {u.id for u in crud.calendar_athletes(db, calendar.id)}
        seen = {u.id for u in people}
        people = [u for u in people if u.id in on_calendar]
        # A coach who trains on their own calendar sees their own notes there too.
        if viewer.id in on_calendar and viewer.id not in seen:
            people.append(viewer)
    return people


def entry_shared(body: dict, author: Optional[User]) -> bool:
    """Whether a journal entry is for the coach to read.

    Everything an athlete writes is, including entries from before the journal said so.
    Someone who also coaches keeps their own journal: only what they wrote as an athlete
    (saved with ``shared``) is shared.
    """
    if isinstance(body, dict) and body.get("shared"):
        return True
    return bool(author) and not crud._staff_user(author)


def _journal_body(row: GymItem) -> dict:
    try:
        body = json.loads(row.body) if row.body else {}
    except (TypeError, ValueError):
        body = {}
    return body if isinstance(body, dict) else {}


def feed(
    db: Session,
    viewer: User,
    mine: bool = False,
    calendar_id: Optional[int] = None,
    user_id: Optional[int] = None,
) -> List[dict]:
    if not viewer.gym_id:
        return []
    people = _feed_people(db, viewer, mine, calendar_id, user_id)
    by_id = {p.id: p for p in people}
    if not by_id:
        return []
    ids = list(by_id)
    items = []

    with_messages = db.query(SessionMessage.session_id)
    sessions = (
        db.query(WorkoutSession)
        .filter(
            WorkoutSession.user_id.in_(ids),
            or_(
                (WorkoutSession.athlete_note.isnot(None)) & (WorkoutSession.athlete_note != ""),
                WorkoutSession.id.in_(with_messages),
            ),
        )
        .options(
            joinedload(WorkoutSession.workout),
            selectinload(WorkoutSession.messages).joinedload(SessionMessage.author),
        )
        .order_by(desc(WorkoutSession.id))
        .limit(FEED_LIMIT)
        .all()
    )
    for session in sessions:
        owner = by_id.get(session.user_id)
        messages = thread(session, viewer, owner)
        if not messages:
            continue
        items.append({
            "id": f"s{session.id}",
            "kind": "workout",
            "session_id": session.id,
            "workout_id": session.workout_id,
            "user_id": session.user_id,
            "user_name": (owner.name if owner else "") or "",
            "date": _workout_date(session.workout, session.start_time),
            "workout_title": session.workout.title if session.workout else "",
            "body": messages[0]["body"],
            "messages": messages,
            "at": messages[-1]["at"],
        })

    notes = (
        db.query(ExerciseNote, WorkoutSession, Workout, Exercise)
        .join(WorkoutSession, ExerciseNote.session_id == WorkoutSession.id)
        .join(Workout, WorkoutSession.workout_id == Workout.id)
        .join(Exercise, ExerciseNote.exercise_id == Exercise.id)
        .filter(ExerciseNote.user_id.in_(ids))
        .order_by(desc(ExerciseNote.id))
        .limit(FEED_LIMIT)
        .all()
    )
    for note, session, workout, exercise in notes:
        if not (note.body or "").strip():
            continue
        owner = by_id.get(note.user_id)
        items.append({
            "id": f"e{note.id}",
            "kind": "exercise",
            "session_id": session.id,
            "workout_id": session.workout_id,
            "user_id": note.user_id,
            "user_name": (owner.name if owner else "") or "",
            "date": _workout_date(workout, session.start_time),
            "workout_title": workout.title if workout else "",
            "exercise_id": exercise.id,
            "exercise_name": exercise.name,
            "body": note.body,
            "messages": [],
            "at": _stamp(note.updated_at or note.created_at),
        })

    entries = (
        db.query(GymItem)
        .filter(GymItem.gym_id == viewer.gym_id, GymItem.kind == "journal", GymItem.user_id.in_(ids))
        .order_by(desc(GymItem.id))
        .limit(FEED_LIMIT)
        .all()
    )
    for row in entries:
        body = _journal_body(row)
        owner = by_id.get(row.user_id)
        shared = entry_shared(body, owner)
        # A coach's own journal stays with them.
        if row.user_id != viewer.id and not shared:
            continue
        items.append({
            "id": f"j{row.id}",
            "kind": "journal",
            "item_id": row.id,
            "user_id": row.user_id,
            "user_name": (owner.name if owner else "") or "",
            "date": crud.eastern_date_iso(row.created_at),
            "title": str(body.get("title") or ""),
            "body": str(body.get("body") or ""),
            "shared": shared,
            "messages": [],
            "at": _stamp(row.created_at),
        })

    items.sort(key=lambda item: item["at"], reverse=True)
    return items[:FEED_LIMIT]
