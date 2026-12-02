"""Notifications: what a coach is told about, in the app and by email.

An athlete's note, a finished questionnaire, and a PR each tell one coach: the coach who owns the
calendar the athlete follows (or, for an athlete on no calendar, the coach of their team). That
coach chooses, per kind, whether to hear about it, about which athletes or groups, and whether an
email goes out as well. A coach's reply in a workout thread tells the athlete, in the app only.

Emails go through Resend when RESEND_API_KEY and NOTIFY_FROM_EMAIL are set. Without them the
in-app list still works and no email is sent.
"""
import json
import logging
from datetime import datetime, timezone
from typing import List, Optional

import httpx
from fastapi import HTTPException
from sqlalchemy import desc, func
from sqlalchemy.orm import Session

from app import access, crud
from app.config import settings
from app.models import (
    Calendar,
    Group,
    Notification,
    NotificationSetting,
    SetLog,
    User,
    WorkoutExercise,
    WorkoutSession,
)

logger = logging.getLogger("uvicorn.error")

KINDS = ("note", "questionnaire", "pr")
FLAG_OPS = ("lte", "gte", "eq", "any")
LIST_LIMIT = 40
BODY_MAX = 600


def default_prefs() -> dict:
    scope = {"scope": "all", "athlete_ids": [], "group_ids": []}
    return {
        "note": dict(on=True, email=True, **scope),
        "questionnaire": dict(on=True, email=False, which="all", questionnaire_ids=[], **scope),
        "pr": dict(on=True, email=False, **scope),
        # Red flags, by question id: {"op": "lte", "value": "3"}.
        "flags": {},
    }


def _int_list(value) -> List[int]:
    out = []
    for item in value if isinstance(value, list) else []:
        try:
            number = int(item)
        except (TypeError, ValueError):
            continue
        if number > 0 and number not in out:
            out.append(number)
    return out[:500]


def normalize_prefs(raw) -> dict:
    """Whatever was stored or sent, as a complete and valid set of choices."""
    prefs = default_prefs()
    raw = raw if isinstance(raw, dict) else {}
    for kind in KINDS:
        given = raw.get(kind) if isinstance(raw.get(kind), dict) else {}
        mine = prefs[kind]
        if "on" in given:
            mine["on"] = bool(given["on"])
        if "email" in given:
            mine["email"] = bool(given["email"])
        mine["scope"] = "some" if given.get("scope") == "some" else "all"
        mine["athlete_ids"] = _int_list(given.get("athlete_ids"))
        mine["group_ids"] = _int_list(given.get("group_ids"))
        if kind == "questionnaire":
            mine["which"] = "flagged" if given.get("which") == "flagged" else "all"
            mine["questionnaire_ids"] = _int_list(given.get("questionnaire_ids"))
    flags = raw.get("flags") if isinstance(raw.get("flags"), dict) else {}
    for key, rule in flags.items():
        try:
            question_id = int(key)
        except (TypeError, ValueError):
            continue
        if not isinstance(rule, dict) or rule.get("op") not in FLAG_OPS:
            continue
        value = str(rule.get("value") if rule.get("value") is not None else "").strip()[:20]
        if rule["op"] in ("lte", "gte"):
            try:
                value = str(int(float(value)))
            except ValueError:
                continue
        elif rule["op"] == "eq":
            if value.lower() not in ("yes", "no"):
                continue
            value = value.capitalize()
        else:
            value = ""
        prefs["flags"][str(question_id)] = {"op": rule["op"], "value": value}
    return prefs


def get_prefs(db: Session, user: User) -> dict:
    row = db.query(NotificationSetting).filter(NotificationSetting.user_id == user.id).first()
    try:
        stored = json.loads(row.prefs) if row and row.prefs else {}
    except (TypeError, ValueError):
        stored = {}
    return normalize_prefs(stored)


def save_prefs(db: Session, user: User, raw) -> dict:
    if not crud._staff_user(user):
        raise HTTPException(status_code=403, detail="Notification settings are for coaches.")
    prefs = normalize_prefs(raw)
    row = db.query(NotificationSetting).filter(NotificationSetting.user_id == user.id).first()
    if not row:
        row = NotificationSetting(user_id=user.id)
        db.add(row)
    row.prefs = json.dumps(prefs)
    db.commit()
    return prefs


def email_ready() -> bool:
    return bool(settings.RESEND_API_KEY and settings.NOTIFY_FROM_EMAIL)


def settings_payload(db: Session, user: User) -> dict:
    return {
        "prefs": get_prefs(db, user),
        "email_ready": email_ready(),
        "email": "" if crud.is_placeholder_email(user.email) else (user.email or ""),
    }


# ---------------------------------------------------------------------------
# Who is told
# ---------------------------------------------------------------------------

def recipient_for(db: Session, athlete: User) -> Optional[User]:
    """The coach who owns the athlete's calendar. An athlete on no calendar, or on a calendar
    whose coach has left, falls to their team's coach."""
    coach_id = None
    if athlete.calendar_id:
        calendar = db.query(Calendar).filter(Calendar.id == athlete.calendar_id).first()
        coach_id = calendar.coach_id if calendar else None
    if not coach_id and athlete.team_id:
        team = db.query(Group).filter(Group.id == athlete.team_id).first()
        coach_id = team.coach_id if team else None
    if not coach_id or coach_id == athlete.id:
        return None
    coach = db.query(User).filter(User.id == coach_id).first()
    if not coach or not access.same_gym(coach, athlete) or not crud._staff_user(coach):
        return None
    return coach


def _in_scope(choice: dict, athlete: User) -> bool:
    if choice.get("scope") != "some":
        return True
    if athlete.id in choice.get("athlete_ids", []):
        return True
    groups = set(choice.get("group_ids", []))
    if not groups:
        return False
    mine = {g.id for g in (athlete.groups or [])}
    if athlete.team_id:
        mine.add(athlete.team_id)
    return bool(groups & mine)


def _wanted(prefs: dict, kind: str, athlete: User) -> Optional[dict]:
    choice = prefs.get(kind) or {}
    if not choice.get("on") or not _in_scope(choice, athlete):
        return None
    return choice


# ---------------------------------------------------------------------------
# Sending
# ---------------------------------------------------------------------------

def send_email(to: str, subject: str, text: str) -> bool:
    """One plain email through Resend. Never raises: a failed email must not fail the athlete's save."""
    to = (to or "").strip()
    if not email_ready() or not to or crud.is_placeholder_email(to):
        return False
    link = settings.APP_URL
    body = text + (f"\n\nOpen wourkout: {link}" if link else "")
    body += "\n\nYou can change which emails you get under Notification settings in wourkout."
    try:
        with httpx.Client(timeout=5.0) as client:
            res = client.post(
                "https://api.resend.com/emails",
                headers={"Authorization": f"Bearer {settings.RESEND_API_KEY}"},
                json={"from": settings.NOTIFY_FROM_EMAIL, "to": [to], "subject": subject[:200], "text": body},
            )
        if res.status_code in (200, 201, 202):
            return True
        logger.warning(f"Notification email failed ({res.status_code}): {res.text[:300]}")
    except Exception as exc:
        logger.warning(f"Notification email failed: {exc}")
    return False


def _push(
    db: Session,
    recipient: User,
    kind: str,
    athlete: Optional[User],
    title: str,
    body: str,
    data: dict,
    dedupe_key: str,
    email: bool,
    flagged: bool = False,
) -> Notification:
    """Tell one person one thing. Telling them the same thing again changes the row they already have."""
    body = (body or "").strip()[:BODY_MAX]
    title = (title or "").strip()[:255]
    row = db.query(Notification).filter(
        Notification.user_id == recipient.id, Notification.dedupe_key == dedupe_key
    ).first() if dedupe_key else None
    if row:
        if row.title == title and (row.body or "") == body and bool(row.flagged) == bool(flagged):
            return row
        row.title, row.body, row.flagged = title, body, bool(flagged)
        row.data = json.dumps(data or {})
        row.read_at = None
        row.created_at = datetime.utcnow()
        db.commit()
        return row
    row = Notification(
        user_id=recipient.id,
        kind=kind,
        athlete_id=athlete.id if athlete else None,
        title=title,
        body=body,
        flagged=bool(flagged),
        data=json.dumps(data or {}),
        dedupe_key=dedupe_key or None,
    )
    db.add(row)
    db.commit()
    if email and send_email(recipient.email, title, body):
        row.emailed_at = datetime.utcnow()
        db.commit()
    return row


def _drop(db: Session, recipient: User, dedupe_key: str) -> None:
    gone = db.query(Notification).filter(
        Notification.user_id == recipient.id, Notification.dedupe_key == dedupe_key
    ).delete(synchronize_session=False)
    if gone:
        db.commit()


def _name(user: Optional[User]) -> str:
    return ((user.name if user else "") or "An athlete").strip()


def _safely(action):
    """A notification is a side effect of the athlete's save. If it breaks, the save still stands."""
    def run(db: Session, *args, **kwargs):
        try:
            return action(db, *args, **kwargs)
        except Exception as exc:
            logger.warning(f"Notification skipped ({action.__name__}): {exc}")
            try:
                db.rollback()
            except Exception:
                pass
            return None
    run.__name__ = action.__name__
    return run


# ---------------------------------------------------------------------------
# What happened
# ---------------------------------------------------------------------------

@_safely
def athlete_wrote(
    db: Session, athlete: User, text: str, where: str, key: str, data: Optional[dict] = None, journal: bool = False,
):
    """An athlete left a note: on a workout, on an exercise, or in their journal."""
    coach = recipient_for(db, athlete)
    if not coach:
        return None
    choice = _wanted(get_prefs(db, coach), "note", athlete)
    if not choice:
        return None
    if journal:
        title = f"{_name(athlete)} wrote in their journal"
    else:
        title = f"{_name(athlete)} left a note" + (f" on {where}" if where else "")
    payload = dict(data or {}, athlete_id=athlete.id)
    return _push(db, coach, "note", athlete, title, text, payload, key, email=choice.get("email", False))


@_safely
def note_cleared(db: Session, athlete: User, key: str):
    coach = recipient_for(db, athlete)
    if coach:
        _drop(db, coach, key)


@_safely
def coach_replied(db: Session, coach: User, athlete: User, text: str, where: str, message_id: int, data: Optional[dict] = None):
    """A coach answered in a workout thread. The athlete sees it in the app."""
    if coach.id == athlete.id:
        return None
    title = f"{_name(coach)} replied" + (f" on {where}" if where else "")
    payload = dict(data or {}, athlete_id=athlete.id)
    return _push(db, athlete, "reply", athlete, title, text, payload, f"reply:{message_id}", email=False)


def _is_flagged(rule: Optional[dict], answer: str) -> bool:
    if not rule or str(answer).strip() == "":
        return False
    op, value = rule.get("op"), rule.get("value", "")
    if op == "any":
        return True
    if op == "eq":
        return str(answer).strip().lower() == str(value).strip().lower()
    try:
        number, limit = float(answer), float(value)
    except (TypeError, ValueError):
        return False
    return number <= limit if op == "lte" else number >= limit


@_safely
def questionnaire_done(db: Session, athlete: User, session: WorkoutSession, row: WorkoutExercise, details: Optional[str]):
    """An athlete finished a questionnaire. The coach hears about all of them, or only red-flagged ones."""
    coach = recipient_for(db, athlete)
    if not coach:
        return None
    prefs = get_prefs(db, coach)
    choice = _wanted(prefs, "questionnaire", athlete)
    key = f"q:{session.id}:{row.id}"
    if not choice:
        return None
    only = choice.get("questionnaire_ids") or []
    if only and row.exercise_id not in only:
        return None
    try:
        parsed = json.loads(details) if details else {}
    except (TypeError, ValueError):
        parsed = {}
    answers = parsed.get("athlete") if isinstance(parsed, dict) and isinstance(parsed.get("athlete"), dict) else {}
    lines, flagged_lines = [], []
    questions = list(row.exercise.questions) if row.exercise else []
    for question in questions:
        answer = answers.get(f"q{question.id}")
        if answer is None or str(answer).strip() == "":
            continue
        line = f"{question.text} {answer}"
        if _is_flagged(prefs["flags"].get(str(question.id)), str(answer)):
            flagged_lines.append(line)
            line = "⚑ " + line
        lines.append(line)
    flagged = bool(flagged_lines)
    if choice.get("which") == "flagged" and not flagged:
        # An answer changed back out of the red: take the alert away again.
        _drop(db, coach, key)
        return None
    name = row.exercise.name if row.exercise else "a questionnaire"
    title = f"{_name(athlete)} {'flagged an answer on' if flagged else 'filled in'} {name}"
    body = "\n".join(flagged_lines if choice.get("which") == "flagged" else lines)
    data = {"athlete_id": athlete.id, "session_id": session.id, "workout_id": session.workout_id}
    return _push(db, coach, "questionnaire", athlete, title, body, data, key, email=choice.get("email", False), flagged=flagged)


def _weight_text(weight: float, athlete: User) -> str:
    unit = "lbs" if str(athlete.load_unit or "").lower() == "lbs" else "kg"
    number = f"{weight:.2f}".rstrip("0").rstrip(".")
    return f"{number} {unit}"


@_safely
def pr_check(db: Session, athlete: User, session: WorkoutSession, row: WorkoutExercise):
    """After a set is saved: is today's heaviest set on this exercise heavier than every day before?

    The first day an athlete logs an exercise is not a PR: there is nothing to beat yet.
    """
    coach = recipient_for(db, athlete)
    if not coach:
        return None
    choice = _wanted(get_prefs(db, coach), "pr", athlete)
    if not choice:
        return None
    same_exercise = (
        db.query(func.max(SetLog.weight))
        .join(WorkoutSession, SetLog.session_id == WorkoutSession.id)
        .join(WorkoutExercise, SetLog.workout_exercise_id == WorkoutExercise.id)
        .filter(WorkoutSession.user_id == athlete.id, WorkoutExercise.exercise_id == row.exercise_id)
    )
    today = same_exercise.filter(SetLog.session_id == session.id).scalar() or 0
    before = same_exercise.filter(SetLog.session_id != session.id).scalar() or 0
    key = f"pr:{session.id}:{row.exercise_id}"
    if not (before > 0 and today > before):
        # A mistyped weight that was corrected: the PR it announced never happened.
        _drop(db, coach, key)
        return None
    name = row.exercise.name if row.exercise else "an exercise"
    title = f"{_name(athlete)} hit a PR on {name}"
    body = f"{_weight_text(today, athlete)}, up from {_weight_text(before, athlete)}."
    data = {"athlete_id": athlete.id, "session_id": session.id, "workout_id": session.workout_id, "exercise_id": row.exercise_id}
    return _push(db, coach, "pr", athlete, title, body, data, key, email=choice.get("email", False))


# ---------------------------------------------------------------------------
# Reading
# ---------------------------------------------------------------------------

def _stamp(value: Optional[datetime]) -> str:
    if not value:
        return ""
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def listing(db: Session, user: User) -> dict:
    mine = db.query(Notification).filter(Notification.user_id == user.id)
    unread = mine.filter(Notification.read_at.is_(None)).count()
    rows = mine.order_by(desc(Notification.created_at), desc(Notification.id)).limit(LIST_LIMIT).all()
    items = []
    for row in rows:
        try:
            data = json.loads(row.data) if row.data else {}
        except (TypeError, ValueError):
            data = {}
        items.append({
            "id": row.id,
            "kind": row.kind,
            "title": row.title or "",
            "body": row.body or "",
            "flagged": bool(row.flagged),
            "athlete_id": row.athlete_id,
            "data": data if isinstance(data, dict) else {},
            "at": _stamp(row.created_at),
            "read": row.read_at is not None,
        })
    return {"unread": unread, "items": items}


def unread_count(db: Session, user: User) -> int:
    return db.query(Notification).filter(Notification.user_id == user.id, Notification.read_at.is_(None)).count()


def mark_read(db: Session, user: User, ids: Optional[List[int]] = None, everything: bool = False) -> dict:
    query = db.query(Notification).filter(Notification.user_id == user.id, Notification.read_at.is_(None))
    if not everything:
        wanted = _int_list(ids or [])
        if not wanted:
            return listing(db, user)
        query = query.filter(Notification.id.in_(wanted))
    query.update({Notification.read_at: datetime.utcnow()}, synchronize_session=False)
    db.commit()
    return listing(db, user)
