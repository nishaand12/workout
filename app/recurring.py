"""Questionnaires that repeat on a calendar until an end date.

A recurring questionnaire is put on real days, like anything else a coach adds, so answering it,
red flags, notes and the preview all work as they do for any other item. A day with nothing on it
gets a day of its own, which is not a workout: see questions_only.

Nothing is put on a day that has been started, and changing or stopping one only touches days from
today on where nobody has answered it.
"""
from datetime import date, datetime, timedelta, timezone
from typing import Dict, Iterable, List, Optional, Set

from fastapi import HTTPException
from sqlalchemy import case, func, or_, select
from sqlalchemy.orm import Session, joinedload

from app import library
from app.models import (
    Calendar, Exercise, ExerciseNote, RecurringQuestionnaire, SessionMessage, SetLog, User, Workout,
    WorkoutAssignment, WorkoutExercise, WorkoutSession,
)

DAILY, WORKOUTS, WEEKLY = "daily", "workouts", "weekly"
MAX_DAYS = 366
LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"


# ---- What counts as a workout ------------------------------------------------------------
def _is_note(category: Optional[str]) -> bool:
    return (category or "").strip().lower() in ("note", "notes")


def _kinds(workout: Optional[Workout]) -> tuple:
    """(has a questionnaire, has something to train)"""
    asks = trains = False
    for row in (workout.exercises if workout else []):
        category = row.exercise.category if row.exercise else ""
        if library.is_questionnaire(category):
            asks = True
        elif not _is_note(category):
            trains = True
    return asks, trains


def is_training(workout: Optional[Workout]) -> bool:
    return _kinds(workout)[1]


def questions_only(workout: Optional[Workout]) -> bool:
    """A day with a questionnaire and nothing to train. It is never a missed or a finished workout."""
    asks, trains = _kinds(workout)
    return asks and not trains


def questions_only_ids():
    """The same, as a query of workout ids."""
    category = func.lower(func.coalesce(Exercise.category, ""))
    asks = category.like("%question%")
    trains = ~or_(asks, category.in_(("note", "notes")))
    return (
        select(WorkoutExercise.workout_id)
        .join(Exercise, Exercise.id == WorkoutExercise.exercise_id)
        .group_by(WorkoutExercise.workout_id)
        .having(func.sum(case((asks, 1), else_=0)) > 0, func.sum(case((trains, 1), else_=0)) == 0)
    )


# ---- Dates -------------------------------------------------------------------------------
def _day(value: Optional[str], what: str) -> date:
    try:
        return datetime.strptime(value or "", "%Y-%m-%d").date()
    except ValueError:
        raise HTTPException(status_code=400, detail=f"Choose {what}.")


def _today(told: Optional[str]) -> date:
    """The coach's own date. It is at most a day either side of UTC's; anything else is ignored."""
    now = datetime.now(timezone.utc).date()
    try:
        theirs = datetime.strptime(told or "", "%Y-%m-%d").date()
    except ValueError:
        return now
    return theirs if abs((theirs - now).days) <= 1 else now


def _due(rule: RecurringQuestionnaire, day: str, training: bool) -> bool:
    if not rule.start_date <= day <= rule.end_date:
        return False
    if rule.frequency == WORKOUTS:
        return training
    if rule.frequency == WEEKLY:
        # Sunday is 0, as in the app.
        return datetime.strptime(day, "%Y-%m-%d").isoweekday() % 7 == rule.weekday
    return True


# ---- Putting one on a day, and taking it off ----------------------------------------------
def _place(db: Session, rule: RecurringQuestionnaire, workout: Workout) -> bool:
    rows = sorted(workout.exercises, key=lambda row: (row.order_index or 0, row.id or 0))
    if any(row.exercise_id == rule.exercise_id for row in rows):
        return False
    used = {(row.superset_group or "").upper() for row in rows}
    count = len(rule.exercise.questions)
    made = WorkoutExercise(
        exercise_id=rule.exercise_id,
        exercise=rule.exercise,
        superset_group=next((letter for letter in LETTERS if letter not in used), "Z"),
        prescription_text=f"{count} items",
        prescribed_sets=1,
        target_reps="1",
        target_weight="",
        notes="Flags:requireResponse" if rule.require_response else "",
        recurring_id=rule.id,
    )
    rows = [made] + rows if rule.placement == "start" else rows + [made]
    for index, row in enumerate(rows):
        row.order_index = index
    workout.exercises.append(made)
    return True


def _started(db: Session, workout_ids: Iterable[int]) -> Set[int]:
    """Workouts somebody has logged something in."""
    ids = list(workout_ids)
    if not ids:
        return set()
    rows = db.query(WorkoutSession.workout_id).join(SetLog, SetLog.session_id == WorkoutSession.id).filter(
        WorkoutSession.workout_id.in_(ids), SetLog.completed.is_(True),
    ).distinct()
    finished = db.query(WorkoutSession.workout_id).filter(
        WorkoutSession.workout_id.in_(ids), WorkoutSession.completed.is_(True),
    ).distinct()
    return {row[0] for row in rows} | {row[0] for row in finished}


def _calendar_days(db: Session, calendar_id: int, start: str, end: str) -> Dict[str, Workout]:
    """The workout each date shows: the newest one scheduled for it."""
    rows = db.query(WorkoutAssignment).filter(
        WorkoutAssignment.calendar_id == calendar_id,
        WorkoutAssignment.scheduled_date >= start,
        WorkoutAssignment.scheduled_date <= end,
    ).options(
        joinedload(WorkoutAssignment.workout).selectinload(Workout.exercises).joinedload(WorkoutExercise.exercise)
    ).order_by(WorkoutAssignment.id.asc()).all()
    return {row.scheduled_date: row.workout for row in rows if row.workout}


def _apply(db: Session, rule: RecurringQuestionnaire, today: date) -> int:
    """Put it on every day it is due from today on. Returns how many days it went on."""
    first = max(_day(rule.start_date, "a start date"), today)
    last = _day(rule.end_date, "an end date")
    days = _calendar_days(db, rule.calendar_id, first.isoformat(), last.isoformat())
    started = _started(db, {workout.id for workout in days.values()})
    added = 0
    current = first
    while current <= last:
        key = current.isoformat()
        workout = days.get(key)
        if _due(rule, key, is_training(workout)):
            if workout is None:
                workout = Workout(
                    title=rule.exercise.name, program_name="wourkout " + rule.calendar.name, calendar_date=key,
                    scheduled_date=key, day_of_week=current.strftime("%A"), description="",
                    gym_id=rule.calendar.gym_id, created_by_coach_id=rule.created_by,
                )
                db.add(workout)
                db.flush()
                db.add(WorkoutAssignment(
                    workout_id=workout.id, assigned_by_coach_id=rule.created_by, calendar_id=rule.calendar_id,
                    scheduled_date=key, notes="Recurring questionnaire",
                ))
            elif not workout.exercises and (workout.title or "").strip() in ("", "Rest"):
                workout.title = rule.exercise.name
            if workout.id not in started and _place(db, rule, workout):
                added += 1
        current += timedelta(days=1)
    db.flush()
    return added


def _clear(db: Session, rule: RecurringQuestionnaire, today: date) -> int:
    """Take it off the days from today on that it was put on, where nobody has answered it.

    One a coach placed by hand is theirs, and stays."""
    placed = db.query(WorkoutExercise).join(
        WorkoutAssignment, WorkoutAssignment.workout_id == WorkoutExercise.workout_id
    ).filter(WorkoutExercise.recurring_id == rule.id, WorkoutAssignment.scheduled_date >= today.isoformat())
    rows = {row.id: row for row in placed}
    if not rows:
        return 0
    kept = {row[0] for row in db.query(SetLog.workout_exercise_id).filter(
        SetLog.workout_exercise_id.in_(rows), or_(SetLog.completed.is_(True), SetLog.details.like('%"athlete": {"%'), SetLog.details.like('%"athlete":{"%')),
    )}
    kept |= {row[0] for row in db.query(ExerciseNote.workout_exercise_id).filter(ExerciseNote.workout_exercise_id.in_(rows))}
    kept |= {row[0] for row in db.query(SessionMessage.workout_exercise_id).filter(SessionMessage.workout_exercise_id.in_(rows))}
    removed = 0
    for row_id, row in rows.items():
        if row_id in kept:
            continue
        workout = row.workout
        workout.exercises.remove(row)
        removed += 1
        if workout.exercises or workout.title != rule.exercise.name:
            continue
        # The day was only there for this. Keep it if the athlete wrote anything about it.
        wrote = any(s.messages or s.exercise_notes or (s.athlete_note or "").strip() for s in workout.sessions)
        if wrote:
            workout.title = "Rest"
        else:
            db.delete(workout)
    db.flush()
    return removed


def fill_day(db: Session, calendar_id: Optional[int], day: str, workout: Optional[Workout], became_workout: bool = False) -> bool:
    """Add what is due on a day that was just scheduled, or that just became a workout.

    A day that only became a workout is given the every-workout-day ones: the rest were put on it
    already, and one that is missing was taken off by a coach.
    """
    if not calendar_id or not day or not workout:
        return False
    rules = db.query(RecurringQuestionnaire).filter(
        RecurringQuestionnaire.calendar_id == calendar_id,
        RecurringQuestionnaire.start_date <= day, RecurringQuestionnaire.end_date >= day,
    ).order_by(RecurringQuestionnaire.id.asc()).all()
    if became_workout:
        rules = [rule for rule in rules if rule.frequency == WORKOUTS]
    training = is_training(workout)
    rules = [rule for rule in rules if _due(rule, day, training)]
    if not rules or workout.id in _started(db, [workout.id]):
        return False
    # Those at the start go in last first, so they end up in the order they were made.
    ordered = [r for r in rules if r.placement != "start"] + [r for r in reversed(rules) if r.placement == "start"]
    placed = [_place(db, rule, workout) for rule in ordered]
    if any(placed):
        db.commit()
    return any(placed)


# ---- What a coach does --------------------------------------------------------------------
def payload(rule: RecurringQuestionnaire) -> dict:
    return {
        "id": rule.id,
        "calendar_id": rule.calendar_id,
        "exercise_id": rule.exercise_id,
        "name": rule.exercise.name if rule.exercise else "",
        "frequency": rule.frequency,
        "weekday": rule.weekday,
        "start_date": rule.start_date,
        "end_date": rule.end_date,
        "placement": rule.placement,
        "require_response": bool(rule.require_response),
    }


def for_calendars(db: Session, calendar_ids: List[int]) -> Dict[int, List[dict]]:
    found: Dict[int, List[dict]] = {}
    if calendar_ids:
        rows = db.query(RecurringQuestionnaire).options(joinedload(RecurringQuestionnaire.exercise)).filter(
            RecurringQuestionnaire.calendar_id.in_(calendar_ids)
        ).order_by(RecurringQuestionnaire.id.asc())
        for row in rows:
            found.setdefault(row.calendar_id, []).append(payload(row))
    return found


def _fill_in(db: Session, viewer: User, rule: RecurringQuestionnaire, body, today: date) -> None:
    exercise = library.find_visible(db, viewer, body.exercise_id)
    if not exercise or not library.is_questionnaire(exercise.category):
        raise HTTPException(status_code=400, detail="Choose a questionnaire.")
    if body.frequency not in (DAILY, WORKOUTS, WEEKLY):
        raise HTTPException(status_code=400, detail="Choose how often it repeats.")
    if body.placement not in ("start", "end"):
        raise HTTPException(status_code=400, detail="Choose the beginning or the end of the day.")
    if body.frequency == WEEKLY and body.weekday not in range(7):
        raise HTTPException(status_code=400, detail="Choose a day of the week.")
    start, end = _day(body.start_date, "a start date"), _day(body.end_date, "an end date")
    if end < start:
        raise HTTPException(status_code=400, detail="The end date is before the start date.")
    if end < today:
        raise HTTPException(status_code=400, detail="The end date has passed.")
    if (end - start).days >= MAX_DAYS:
        raise HTTPException(status_code=400, detail="A questionnaire can repeat for up to a year.")
    clash = db.query(RecurringQuestionnaire).filter(
        RecurringQuestionnaire.calendar_id == rule.calendar_id,
        RecurringQuestionnaire.exercise_id == exercise.id,
        RecurringQuestionnaire.start_date <= body.end_date,
        RecurringQuestionnaire.end_date >= body.start_date,
    )
    if rule.id:
        clash = clash.filter(RecurringQuestionnaire.id != rule.id)
    if clash.first():
        raise HTTPException(status_code=400, detail="That questionnaire already repeats on this calendar in those dates. Change that one instead.")
    rule.exercise = exercise
    rule.frequency = body.frequency
    rule.weekday = body.weekday if body.frequency == WEEKLY else None
    rule.start_date, rule.end_date = start.isoformat(), end.isoformat()
    rule.placement = body.placement
    rule.require_response = bool(body.require_response)


def create(db: Session, viewer: User, calendar: Calendar, body) -> dict:
    today = _today(body.today)
    rule = RecurringQuestionnaire(calendar_id=calendar.id, created_by=viewer.id)
    with db.no_autoflush:
        _fill_in(db, viewer, rule, body, today)
    rule.calendar = calendar
    db.add(rule)
    db.flush()
    days = _apply(db, rule, today)
    db.commit()
    return {**payload(rule), "days": days}


def change(db: Session, viewer: User, rule: RecurringQuestionnaire, body) -> dict:
    today = _today(body.today)
    _clear(db, rule, today)
    try:
        _fill_in(db, viewer, rule, body, today)
    except HTTPException:
        db.rollback()
        raise
    db.flush()
    db.expire_all()
    days = _apply(db, rule, today)
    db.commit()
    return {**payload(rule), "days": days}


def stop(db: Session, rule: RecurringQuestionnaire, told_today: Optional[str]) -> int:
    removed = _clear(db, rule, _today(told_today))
    db.query(WorkoutExercise).filter(WorkoutExercise.recurring_id == rule.id).update({"recurring_id": None}, synchronize_session="fetch")
    db.delete(rule)
    db.commit()
    return removed


def forget(db: Session, calendar_ids: Optional[List[int]] = None, exercise_id: Optional[int] = None) -> None:
    """Drop the rules for calendars being deleted, or for a questionnaire taken out of them. Not committed."""
    query = db.query(RecurringQuestionnaire).filter(RecurringQuestionnaire.calendar_id.in_(calendar_ids or [-1]))
    if exercise_id is not None:
        query = query.filter(RecurringQuestionnaire.exercise_id == exercise_id)
    query.delete(synchronize_session="fetch")
