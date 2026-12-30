"""Notifications: what a coach is told about, in the app and by email.

An athlete's message, a finished questionnaire, and a PR each tell one coach: the coach who owns
the calendar the athlete follows (or, for an athlete on no calendar, the coach of their team). That
coach chooses, per kind, whether to hear about it, about which athletes or groups, and whether an
email goes out as well. A coach's reply in a thread tells the athlete, who chooses whether that is
emailed too.

Someone who coaches their own calendar is told about their own athlete side as well: what they
wrote as the athlete shows under the bell in the coach view, and their reply in the athlete view.

Emails go through Resend when RESEND_API_KEY and NOTIFY_FROM_EMAIL are set. Without them the
in-app list still works and no email is sent.
"""
import base64
import json
import re
import logging
from datetime import datetime, timezone
from typing import List, Optional
from zoneinfo import ZoneInfo

import httpx
from fastapi import HTTPException
from sqlalchemy import desc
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
# Kinds sent to a person as an athlete. Every other kind is sent to them as a coach.
ATHLETE_KINDS = ("reply",)
FLAG_OPS = ("lte", "gte", "eq", "any", "words")
FLAG_WORDS_MAX = 300  # characters in one question's list of words to flag
QUESTIONNAIRE_MODES = ("all", "flagged", "off")
LIST_LIMIT = 40
REMINDER_TIME = "09:00"
REMINDER_ZONE = "America/Toronto"
BODY_MAX = 600


def default_prefs() -> dict:
    scope = {"scope": "all", "athlete_ids": [], "group_ids": []}
    return {
        "note": dict(on=True, email=False, **scope),
        # "which" is the choice for a questionnaire with none of its own in "modes"
        # (by questionnaire id: "all", "flagged" or "off").
        "questionnaire": dict(on=True, email=False, which="all", questionnaire_ids=[], modes={}, **scope),
        # "reps" adds rep maxes (more reps at a weight than before) to heaviest-weight PRs.
        "pr": dict(on=True, email=False, reps=False, **scope),
        # Red flags, by question id: {"op": "lte", "value": "3"}.
        "flags": {},
        # The athlete's side: a coach's reply.
        "reply": {"email": False},
        # An email to the coach's athletes on each day that has a workout, at these times of day
        # in the coach's time zone. Off until the coach turns it on.
        "reminder": dict(on=False, time=REMINDER_TIME, times=[REMINDER_TIME], tz=REMINDER_ZONE, **scope),
        # The athlete's side: whether they want those reminders. Off until they turn it on.
        "reminders": {"email": False},
    }


def _clock(value) -> str:
    """A time of day as HH:MM, or the default when it is not one."""
    hours, sep, minutes = str(value or "").strip().partition(":")
    try:
        h, m = int(hours), int(minutes[:2] or 0)
    except ValueError:
        return REMINDER_TIME
    if not sep or not (0 <= h <= 23 and 0 <= m <= 59):
        return REMINDER_TIME
    return f"{h:02d}:{m:02d}"


def _zone_name(value) -> str:
    name = str(value or "").strip()[:64]
    try:
        ZoneInfo(name)
    except Exception:
        return REMINDER_ZONE
    return name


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
            modes = given.get("modes") if isinstance(given.get("modes"), dict) else {}
            for key, mode in modes.items():
                try:
                    form_id = int(key)
                except (TypeError, ValueError):
                    continue
                if form_id > 0 and mode in QUESTIONNAIRE_MODES:
                    mine["modes"][str(form_id)] = mode
        if kind == "pr":
            mine["reps"] = bool(given.get("reps"))
    flags = raw.get("flags") if isinstance(raw.get("flags"), dict) else {}
    for key, rule in flags.items():
        try:
            question_id = int(key)
        except (TypeError, ValueError):
            continue
        if not isinstance(rule, dict) or rule.get("op") not in FLAG_OPS:
            continue
        value = str(rule.get("value") if rule.get("value") is not None else "").strip()
        if rule["op"] == "words":
            value = ", ".join(flag_words(value))
            if not value:
                continue
            prefs["flags"][str(question_id)] = {"op": "words", "value": value}
            continue
        value = value[:20]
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
    reply = raw.get("reply") if isinstance(raw.get("reply"), dict) else {}
    if "email" in reply:
        prefs["reply"]["email"] = bool(reply["email"])
    reminder = raw.get("reminder") if isinstance(raw.get("reminder"), dict) else {}
    mine = prefs["reminder"]
    mine["on"] = bool(reminder.get("on"))
    times = reminder.get("times") if isinstance(reminder.get("times"), list) else None
    if not times:
        times = [reminder.get("time") or REMINDER_TIME]
    cleaned = []
    for item in times:
        clock = _clock(item)
        if clock not in cleaned:
            cleaned.append(clock)
    cleaned = sorted(cleaned)[:6] or [REMINDER_TIME]
    mine["times"] = cleaned
    mine["time"] = cleaned[0]
    mine["tz"] = _zone_name(reminder.get("tz") or REMINDER_ZONE)
    mine["scope"] = "some" if reminder.get("scope") == "some" else "all"
    mine["athlete_ids"] = _int_list(reminder.get("athlete_ids"))
    mine["group_ids"] = _int_list(reminder.get("group_ids"))
    reminders = raw.get("reminders") if isinstance(raw.get("reminders"), dict) else {}
    if "email" in reminders:
        prefs["reminders"]["email"] = bool(reminders["email"])
    return prefs


def get_prefs(db: Session, user: User) -> dict:
    row = db.query(NotificationSetting).filter(NotificationSetting.user_id == user.id).first()
    try:
        stored = json.loads(row.prefs) if row and row.prefs else {}
    except (TypeError, ValueError):
        stored = {}
    return normalize_prefs(stored)


def save_prefs(db: Session, user: User, raw) -> dict:
    """Save one person's choices. An athlete's are about replies; a coach's are about the rest."""
    prefs = normalize_prefs(raw)
    row = db.query(NotificationSetting).filter(NotificationSetting.user_id == user.id).first()
    if not row:
        row = NotificationSetting(user_id=user.id)
        db.add(row)
    row.prefs = json.dumps(prefs)
    db.commit()
    return prefs


def _require_coach(user: User) -> None:
    if not crud._staff_user(user):
        raise HTTPException(status_code=403, detail="Questionnaire notifications are for coaches.")


def set_question_flag(db: Session, user: User, question_id: int, op: str, value: str) -> dict:
    """Set or clear (empty op) this coach's red flag on one question. Edited with the question."""
    _require_coach(user)
    prefs = get_prefs(db, user)
    key = str(int(question_id))
    if not op:
        prefs["flags"].pop(key, None)
    else:
        if op not in FLAG_OPS:
            raise HTTPException(status_code=400, detail="That is not a red flag rule.")
        prefs["flags"][key] = {"op": op, "value": value}
        if key not in normalize_prefs(prefs)["flags"]:
            detail = "Type at least one word to flag." if op == "words" else "That red flag needs a number, or Yes or No."
            raise HTTPException(status_code=400, detail=detail)
    return save_prefs(db, user, prefs)


def set_questionnaire_mode(db: Session, user: User, exercise_id: int, mode: str) -> dict:
    """Choose what one questionnaire tells this coach: every response, red flags only, nothing,
    or (empty) whatever their general setting says. Edited with the questionnaire."""
    _require_coach(user)
    prefs = get_prefs(db, user)
    key = str(int(exercise_id))
    if not mode:
        prefs["questionnaire"]["modes"].pop(key, None)
    elif mode in QUESTIONNAIRE_MODES:
        prefs["questionnaire"]["modes"][key] = mode
    else:
        raise HTTPException(status_code=400, detail="Pick every response, red flags only, or off.")
    return save_prefs(db, user, prefs)


def email_ready() -> bool:
    return bool(settings.RESEND_API_KEY and settings.NOTIFY_FROM_EMAIL)


def settings_payload(db: Session, user: User) -> dict:
    return {
        "prefs": get_prefs(db, user),
        "email_ready": email_ready(),
        "email": "" if crud.is_placeholder_email(user.email) else (user.email or ""),
        # Reminders go out only when a scheduler is set up to trigger them.
        "reminders_ready": bool(email_ready() and settings.CRON_SECRET and settings.APP_URL),
    }


# ---------------------------------------------------------------------------
# Who is told
# ---------------------------------------------------------------------------

def recipient_for(db: Session, athlete: User) -> Optional[User]:
    """The athlete's coach, who is the one told.

    The coach who owns the calendar the athlete follows. An athlete on no calendar (or on one
    whose coach has left) falls to their team's coach. A coach who trains on their own
    programming, on no calendar or team, is their own coach: they see it under the bell in the
    coach view.
    """
    coach_id = None
    if athlete.calendar_id:
        calendar = db.query(Calendar).filter(Calendar.id == athlete.calendar_id).first()
        coach_id = calendar.coach_id if calendar else None
    if not coach_id and athlete.team_id:
        team = db.query(Group).filter(Group.id == athlete.team_id).first()
        coach_id = team.coach_id if team else None
    if not coach_id and crud._staff_user(athlete):
        coach_id = athlete.id
    if not coach_id:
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

def send_welcome_email(user: User, password: str, link: str, coach: Optional[User] = None) -> bool:
    """Tell someone a coach just added how to sign in: their email and a temporary password."""
    first = (user.name or "").strip().split(" ")[0] or "there"
    who = (coach.name or "").strip() if coach else ""
    gym = (coach.gym.name if coach and coach.gym else "") or ""
    added = f"{who or 'Your coach'} added you to {gym + ' on ' if gym else ''}wourkout, where your workouts are posted."
    lines = [
        f"Hi {first},",
        "",
        added,
        "",
        f"Sign in at {link} with:" if link else "Sign in with:",
        f"  Email: {user.email}",
        f"  Temporary password: {password}",
        "",
        "Once you are in, you can choose your own password under Profile.",
        "If you have more than one of these emails, use the newest. Only its password works.",
        "If you cannot get in, choose Forgot password on the sign-in page to be sent another.",
    ]
    return send_email(user.email, "Welcome to wourkout: how to sign in", "\n".join(lines), footer=False)


def send_reset_email(user: User, password: str, link: str) -> bool:
    """A temporary password for someone who cannot sign in."""
    first = (user.name or "").strip().split(" ")[0] or "there"
    lines = [
        f"Hi {first},",
        "",
        "Here is a temporary password for your wourkout account.",
        "",
        f"Sign in at {link} with:" if link else "Sign in with:",
        f"  Email: {user.email}",
        f"  Temporary password: {password}",
        "",
        f"It works for {crud.RESET_HOURS} hours. Once you are in, choose your own password under Profile.",
        "If you have more than one of these emails, use the newest.",
        "",
        "If you did not ask for this, ignore it. Your own password still works.",
    ]
    return send_email(user.email, "Your temporary wourkout password", "\n".join(lines), footer=False)


def send_coach_role_email(user: User, link: str, admin: Optional[User] = None) -> bool:
    """Tell someone who already had an account that they are now a coach too."""
    first = (user.name or "").strip().split(" ")[0] or "there"
    who = (admin.name or "").strip() if admin else ""
    gym = (admin.gym.name if admin and admin.gym else "") or ""
    lines = [
        f"Hi {first},",
        "",
        f"{who or 'Your gym admin'} made you a coach{' at ' + gym if gym else ''} on wourkout.",
        "",
        f"Sign in at {link} the way you already do, with this email address and your own password." if link
        else "Sign in the way you already do, with this email address and your own password.",
        "If you have forgotten your password, use Forgot password on the sign-in page.",
    ]
    return send_email(user.email, "You are now a coach on wourkout", "\n".join(lines), footer=False)


def send_email(to: str, subject: str, text: str, footer: bool = True) -> bool:
    """One plain email through Resend. Never raises: a failed email must not fail the athlete's save."""
    to = (to or "").strip()
    if not email_ready() or not to or crud.is_placeholder_email(to):
        return False
    link = settings.APP_URL
    body = text
    if footer:
        body += f"\n\nOpen wourkout: {link}" if link else ""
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


def send_file_email(to: str, subject: str, text: str, filename: str, content: bytes, reply_to: str = "") -> bool:
    """One plain email with a file attached, through Resend. Never raises."""
    to = (to or "").strip()
    if not email_ready() or not to or crud.is_placeholder_email(to):
        return False
    message = {
        "from": settings.NOTIFY_FROM_EMAIL, "to": [to], "subject": subject[:200], "text": text,
        "attachments": [{"filename": filename, "content": base64.b64encode(content).decode("ascii")}],
    }
    if reply_to:
        message["reply_to"] = reply_to
    try:
        with httpx.Client(timeout=15.0) as client:
            res = client.post(
                "https://api.resend.com/emails",
                headers={"Authorization": f"Bearer {settings.RESEND_API_KEY}"},
                json=message,
            )
        if res.status_code in (200, 201, 202):
            return True
        logger.warning(f"Email with attachment failed ({res.status_code}): {res.text[:300]}")
    except Exception as exc:
        logger.warning(f"Email with attachment failed: {exc}")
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


def _email(choice: dict, recipient: User, about: Optional[User]) -> bool:
    """Whether this also goes out by email. Nobody is emailed about what they wrote themselves."""
    if not recipient.contact_consent_at:
        return False
    return bool(choice.get("email")) and not (about and about.id == recipient.id)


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
    feedback: bool = False,
):
    """An athlete wrote to their coach: a note on a workout, feedback on an exercise, or a journal entry."""
    coach = recipient_for(db, athlete)
    if not coach:
        return None
    choice = _wanted(get_prefs(db, coach), "note", athlete)
    if not choice:
        return None
    if journal:
        title = f"{_name(athlete)} wrote in their journal"
    elif feedback:
        title = f"{_name(athlete)} sent feedback" + (f" on {where}" if where else "")
    else:
        title = f"{_name(athlete)} left a note" + (f" on {where}" if where else "")
    payload = dict(data or {}, athlete_id=athlete.id)
    return _push(db, coach, "note", athlete, title, text, payload, key, email=_email(choice, coach, athlete))


@_safely
def coach_replied(db: Session, coach: User, athlete: User, text: str, where: str, message_id: int, data: Optional[dict] = None):
    """A coach answered in a thread. The athlete sees it in the app, and by email unless they turned that off."""
    title = f"{_name(coach)} replied" + (f" on {where}" if where else "")
    payload = dict(data or {}, athlete_id=athlete.id)
    email = _email(get_prefs(db, athlete)["reply"], athlete, coach)
    return _push(db, athlete, "reply", athlete, title, text, payload, f"reply:{message_id}", email=email)


def flag_words(value: str) -> list:
    """A coach's typed list ("pain, sharp, dizzy") as words and phrases: no blanks, no repeats."""
    words, seen = [], set()
    for part in re.split(r"[,;\n]", str(value or "")[:FLAG_WORDS_MAX]):
        word = " ".join(part.split())
        if word and word.lower() not in seen:
            seen.add(word.lower())
            words.append(word)
    return words


def _has_flag_word(answer: str, words: list) -> bool:
    """True when the answer holds one of the words, in any case, at the start of a word.

    So "pain" flags "Painful today" and "knee pain", and leaves "Spain" alone.
    """
    text = " ".join(str(answer).split())
    for word in words:
        if re.search(r"(?<!\w)" + re.escape(word), text, re.IGNORECASE):
            return True
    return False


def _is_flagged(rule: Optional[dict], answer: str) -> bool:
    if not rule or str(answer).strip() == "":
        return False
    op, value = rule.get("op"), rule.get("value", "")
    if op == "any":
        return True
    if op == "words":
        return _has_flag_word(answer, flag_words(value))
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
    mode = (choice.get("modes") or {}).get(str(row.exercise_id))
    if not mode:
        # No choice of its own: the general setting, and the older "only these questionnaires" list.
        only = choice.get("questionnaire_ids") or []
        mode = "off" if only and row.exercise_id not in only else choice.get("which", "all")
    if mode == "off":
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
    if mode == "flagged" and not flagged:
        # An answer changed back out of the red: take the alert away again.
        _drop(db, coach, key)
        return None
    name = row.exercise.name if row.exercise else "a questionnaire"
    title = f"{_name(athlete)} {'flagged an answer on' if flagged else 'filled in'} {name}"
    body = "\n".join(flagged_lines if mode == "flagged" else lines)
    data = {"athlete_id": athlete.id, "session_id": session.id, "workout_id": session.workout_id}
    return _push(db, coach, "questionnaire", athlete, title, body, data, key, email=_email(choice, coach, athlete), flagged=flagged)


def _weight_text(weight: float, athlete: User) -> str:
    unit = "lbs" if str(athlete.load_unit or "").lower() == "lbs" else "kg"
    return f"{_number(weight)} {unit}"


def _number(value: float) -> str:
    return f"{value:.2f}".rstrip("0").rstrip(".")


def rep_maxes(today: list, before: list) -> list:
    """Today's sets that are rep maxes: more reps than on any earlier day at that weight or heavier.

    Each is (weight, reps, most reps before at that weight or heavier). A set heavier than
    anything before is the weight PR, not a rep max, and is left out.
    """
    out = []
    best = [s for s in today if s[0] > 0 and s[1] > 0]
    # Only today's best sets: one that another of today's sets matches or beats says nothing new.
    best = [s for s in best if not any(o != s and o[0] >= s[0] and o[1] >= s[1] for o in best)]
    for weight, reps in sorted(set(best), reverse=True):
        earlier = [r for w, r in before if w >= weight and r > 0]
        if not earlier:
            continue
        most = max(earlier)
        if reps > most:
            out.append((weight, reps, most))
    return out


@_safely
def pr_check(db: Session, athlete: User, session: WorkoutSession, row: WorkoutExercise):
    """After a set is saved: is today a PR on this exercise?

    Always: today's heaviest set is heavier than every day before. With rep maxes turned on, also:
    more reps than ever before at a weight. The first day an athlete logs an exercise is not a PR:
    there is nothing to beat yet.
    """
    coach = recipient_for(db, athlete)
    if not coach:
        return None
    choice = _wanted(get_prefs(db, coach), "pr", athlete)
    if not choice:
        return None
    logs = (
        db.query(SetLog.session_id, SetLog.weight, SetLog.reps)
        .join(WorkoutSession, SetLog.session_id == WorkoutSession.id)
        .join(WorkoutExercise, SetLog.workout_exercise_id == WorkoutExercise.id)
        .filter(WorkoutSession.user_id == athlete.id, WorkoutExercise.exercise_id == row.exercise_id)
        .all()
    )
    today_sets = [(w or 0, r or 0) for sid, w, r in logs if sid == session.id]
    before_sets = [(w or 0, r or 0) for sid, w, r in logs if sid != session.id]
    today = max([w for w, _ in today_sets], default=0)
    before = max([w for w, _ in before_sets], default=0)
    key = f"pr:{session.id}:{row.exercise_id}"
    lines = []
    if before > 0 and today > before:
        lines.append(f"{_weight_text(today, athlete)}, up from {_weight_text(before, athlete)}.")
    if choice.get("reps") and before > 0:
        for weight, reps, most in rep_maxes(today_sets, before_sets):
            lines.append(f"{_weight_text(weight, athlete)} × {_number(reps)}: a rep max, up from {_number(most)} reps.")
    if not lines:
        # A mistyped weight that was corrected: the PR it announced never happened.
        _drop(db, coach, key)
        return None
    name = row.exercise.name if row.exercise else "an exercise"
    title = f"{_name(athlete)} hit a PR on {name}"
    body = "\n".join(lines)
    data = {"athlete_id": athlete.id, "session_id": session.id, "workout_id": session.workout_id, "exercise_id": row.exercise_id}
    return _push(db, coach, "pr", athlete, title, body, data, key, email=_email(choice, coach, athlete))


# ---------------------------------------------------------------------------
# Reading
# ---------------------------------------------------------------------------

def _stamp(value: Optional[datetime]) -> str:
    if not value:
        return ""
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _in_view(query, user: User):
    """Someone who both coaches and trains sees, in each view, what was sent to that side of them."""
    if crud._staff_user(user) and access.is_athlete(user):
        if (user.role or "").lower() in ("athlete", "student"):
            return query.filter(Notification.kind.in_(ATHLETE_KINDS))
        return query.filter(Notification.kind.notin_(ATHLETE_KINDS))
    return query


def listing(db: Session, user: User) -> dict:
    mine = _in_view(db.query(Notification).filter(Notification.user_id == user.id), user)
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
    mine = db.query(Notification).filter(Notification.user_id == user.id, Notification.read_at.is_(None))
    return _in_view(mine, user).count()


def mark_read(db: Session, user: User, ids: Optional[List[int]] = None, everything: bool = False) -> dict:
    query = _in_view(db.query(Notification).filter(Notification.user_id == user.id, Notification.read_at.is_(None)), user)
    if not everything:
        wanted = _int_list(ids or [])
        if not wanted:
            return listing(db, user)
        query = query.filter(Notification.id.in_(wanted))
    query.update({Notification.read_at: datetime.utcnow()}, synchronize_session=False)
    db.commit()
    return listing(db, user)
