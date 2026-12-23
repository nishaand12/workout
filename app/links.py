"""Patient links and workout reminders.

A physio's patient is an athlete who never makes a password. Their coach sends them an email
with a link; the link opens their workouts in a browser, where they tick off exercises the same
way any athlete does. The link stops working 72 hours after it is sent. Someone holding an
expired link can ask for a new one, which goes to the email address on file and nowhere else.

A session started from a link ends when the link does, cannot be renewed past that, and cannot
set or change a password. Links are only made for accounts that are an athlete and nothing
else, so a link never opens coach tools.

Reminders: a coach may have an email sent to their athletes on each day that has a workout, at
a time of day the coach chooses (9:00 unless they change it). A scheduler calls run_reminders
every few minutes; each athlete gets at most one email per reminder time. A patient's reminder carries a fresh
link. Every reminder says how to stop them.
"""
import hashlib
import hmac
import logging
import secrets
from datetime import datetime, timedelta, timezone
from typing import List, Optional
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

from app import recurring
from app import access, crud, notify
from app.config import settings
from app.models import AccessLink, NotificationSetting, User

logger = logging.getLogger("uvicorn.error")

# Expired links are kept this long so their holder can still ask for a new one.
KEEP_EXPIRED_DAYS = 90
# One "send me a new link" email per person in this many minutes.
RENEW_EVERY_MINUTES = 10
# A reminder still goes out this long after its time, if the scheduler was late. After that the
# day's reminder is skipped, so nobody is told about this morning's workout at night.
REMINDER_WINDOW_MINUTES = 180
DEFAULT_ZONE = "America/Toronto"
UPCOMING_DAYS = 14
UPCOMING_ROWS = 8

EXPIRED_MESSAGE = "This link has expired. We can email you a new one."
INVALID_MESSAGE = "This link does not work. Ask your coach or physio to send a new one."
RENEW_MESSAGE = "If that link was yours, a new one is on its way to your email."


def _hash(token: str) -> str:
    return hashlib.sha256((token or "").encode("utf-8")).hexdigest()


def athlete_only(user: Optional[User]) -> bool:
    return bool(user) and set(user.roles or []) == {"athlete"}


def link_hours() -> int:
    return max(1, settings.PATIENT_LINK_HOURS)


def base_url(redirect_to: Optional[str] = None) -> str:
    """Where the app lives: the configured address, else the address the coach's browser is on."""
    if settings.APP_URL:
        return settings.APP_URL
    given = crud._invite_redirect(redirect_to)
    if not given:
        return ""
    parts = urlsplit(given)
    return f"{parts.scheme}://{parts.netloc}" if parts.netloc else ""


def link_url(base: str, token: str, day: str = "") -> str:
    """The address that signs its owner in. With a day (YYYY-MM-DD) it opens on that day's workout;
    without one the app opens today's workout, or the next one coming up."""
    if not base:
        return ""
    return f"{base}/?link={token}" + (f"&day={day}" if day else "")


def _can_have_link(user: Optional[User]) -> bool:
    return bool(user and user.is_active and athlete_only(user))


def issue(db: Session, athlete: User, created_by: Optional[User] = None, purpose: str = "program") -> str:
    """Make a link for this athlete and return its token. The token is not stored: only its hash."""
    if not _can_have_link(athlete):
        raise HTTPException(status_code=400, detail="A sign-in link is only for an athlete who is not also a coach or admin.")
    now = datetime.utcnow()
    db.query(AccessLink).filter(
        AccessLink.user_id == athlete.id,
        AccessLink.expires_at < now - timedelta(days=KEEP_EXPIRED_DAYS),
    ).delete(synchronize_session=False)
    token = secrets.token_urlsafe(32)
    db.add(AccessLink(
        user_id=athlete.id, token_hash=_hash(token), created_by=created_by.id if created_by else None,
        purpose=purpose, created_at=now, expires_at=now + timedelta(hours=link_hours()),
    ))
    db.commit()
    return token


def _find(db: Session, token: str) -> Optional[AccessLink]:
    token = (token or "").strip()
    if not token or len(token) > 200:
        return None
    return db.query(AccessLink).filter(AccessLink.token_hash == _hash(token)).first()


def session_token(user: User, link: AccessLink) -> str:
    return crud.create_access_token(user.id, "athlete", expires_at=link.expires_at, claims={"link": link.id})


def redeem(db: Session, token: str) -> dict:
    """Sign in with a link. 404 for a link that never existed or was turned off, 410 for one
    that has run out."""
    link = _find(db, token)
    user = crud.get_user(db, link.user_id) if link else None
    if not link or not _can_have_link(user):
        raise HTTPException(status_code=404, detail=INVALID_MESSAGE)
    if link.expires_at <= datetime.utcnow():
        raise HTTPException(status_code=410, detail=EXPIRED_MESSAGE)
    link.last_used_at = datetime.utcnow()
    if (user.role or "") != "athlete":
        user.role = "athlete"
    db.commit()
    db.refresh(user)
    return {"access_token": session_token(user, link), "token_type": "bearer", "user": user}


def session_link(db: Session, payload: dict, user: Optional[User]) -> Optional[AccessLink]:
    """The live link behind a session token that came from one, or None when the link has been
    turned off, has run out, or the account may no longer use links."""
    try:
        link_id = int(payload.get("link") or 0)
    except (TypeError, ValueError):
        return None
    if not link_id or not _can_have_link(user):
        return None
    link = db.query(AccessLink).filter(AccessLink.id == link_id, AccessLink.user_id == user.id).first()
    if not link or link.expires_at <= datetime.utcnow():
        return None
    return link


def revoke_all(db: Session, athlete: User) -> int:
    """Turn off every link this athlete holds. Sessions opened from them stop at once."""
    count = db.query(AccessLink).filter(AccessLink.user_id == athlete.id).delete(synchronize_session=False)
    db.commit()
    return count


def live_until(db: Session, athlete: User) -> Optional[datetime]:
    """When this athlete's longest-lived working link runs out. None when they hold none."""
    row = db.query(AccessLink).filter(
        AccessLink.user_id == athlete.id, AccessLink.expires_at > datetime.utcnow(),
    ).order_by(AccessLink.expires_at.desc()).first()
    return row.expires_at if row else None


# ---------------------------------------------------------------------------
# Emails
# ---------------------------------------------------------------------------

def _first_name(user: Optional[User]) -> str:
    return ((user.name or "").strip().split(" ")[0] if user else "") or "there"


def _day_label(iso: str) -> str:
    try:
        day = datetime.strptime(iso, "%Y-%m-%d")
    except (TypeError, ValueError):
        return iso or ""
    return f"{day.strftime('%a')} {day.strftime('%b')} {day.day}"


def _days_with_workouts(rows: List[dict]) -> List[dict]:
    """One row per date: the newest day saved for it, as the calendar shows. Rest days dropped."""
    by_date = {}
    for row in rows:
        date = row.get("scheduled_date") or ""
        if not date:
            continue
        if date not in by_date or row["assignment_id"] > by_date[date]["assignment_id"]:
            by_date[date] = row
    return [by_date[d] for d in sorted(by_date) if by_date[d].get("exercise_count")]


def _hours_text() -> str:
    hours = link_hours()
    return f"{hours // 24} days" if hours % 24 == 0 and hours >= 48 else f"{hours} hours"


def _zone(name: Optional[str]) -> ZoneInfo:
    try:
        return ZoneInfo((name or "").strip() or DEFAULT_ZONE)
    except Exception:
        return ZoneInfo(DEFAULT_ZONE)


def _today_for(coach: Optional[User], db: Session) -> str:
    zone = _zone(notify.get_prefs(db, coach)["reminder"]["tz"]) if coach else ZoneInfo(DEFAULT_ZONE)
    return datetime.now(timezone.utc).astimezone(zone).date().isoformat()


def send_program_link(db: Session, coach: User, athlete: User, redirect_to: Optional[str] = None,
                      note: str = "") -> dict:
    """Email an athlete a link to their workouts and mark them as someone who signs in by link.

    Returns {"status", "message", "link", "expires_at"}. The link is handed back as well, so a
    coach can pass it on themselves (a text message, say) when the email cannot be sent.
    """
    if not _can_have_link(athlete):
        raise HTTPException(status_code=400, detail="A sign-in link is only for an athlete who is not also a coach or admin.")
    base = base_url(redirect_to)
    if not base:
        raise HTTPException(status_code=400, detail="The app's address is not set up, so a link cannot be made.")
    token = issue(db, athlete, created_by=coach, purpose="program")
    if not athlete.link_sign_in:
        athlete.link_sign_in = True
        db.commit()
    url = link_url(base, token)
    expires = live_until(db, athlete)
    out = {"link": url, "expires_at": expires}
    if crud.is_placeholder_email(athlete.email):
        return {**out, "status": "no_email", "message": f"{athlete.name} has no email address. Copy the link and send it to them yourself."}
    if not notify.email_ready():
        return {**out, "status": "not_configured", "message": "Email is not set up, so nothing was sent. Copy the link and send it yourself."}

    today = _today_for(coach, db)
    upcoming = []
    try:
        end = (datetime.strptime(today, "%Y-%m-%d") + timedelta(days=UPCOMING_DAYS)).date().isoformat()
        upcoming = _days_with_workouts(crud.schedule_for_athlete(db, athlete, start=today, end=end))
    except HTTPException:
        upcoming = []
    who = (coach.name or "").strip() or "Your coach"
    gym = coach.gym.name if coach.gym else ""
    lines = [
        f"Hi {_first_name(athlete)},",
        "",
        f"{who}{' at ' + gym if gym else ''} has put your program on wourkout. Open it here. There is no password and nothing to install:",
        "",
        url,
    ]
    if (note or "").strip():
        lines += ["", f"A note from {_first_name(coach)}:", note.strip()[:1000]]
    if upcoming:
        lines += ["", "Coming up:"]
        for row in upcoming[:UPCOMING_ROWS]:
            count = row.get("exercise_count") or 0
            lines.append(f"  {_day_label(row['scheduled_date'])}: {row.get('title') or 'Workout'} ({count} exercise{'' if count == 1 else 's'})")
        if len(upcoming) > UPCOMING_ROWS:
            lines.append("  and more after that.")
    lines += [
        "",
        f"Tick off each exercise as you do it and add a note if you like. {_first_name(coach)} sees what you log.",
        "",
        f"The link works for {_hours_text()}. If it has run out when you open it, the page will offer to email you a new one.",
    ]
    if notify.send_email(athlete.email, f"Your program from {who}", "\n".join(lines), footer=False):
        return {**out, "status": "sent", "message": f"Program link sent to {athlete.email}. It works for {_hours_text()}."}
    return {**out, "status": "failed", "message": "The email could not be sent. Copy the link and send it yourself."}


def renew(db: Session, token: str, redirect_to: Optional[str] = None) -> dict:
    """Someone holding a link, working or run out, asks for a new one. It goes to the address on
    file. The answer is the same whatever happened, so it says nothing about who holds an account."""
    answer = {"message": RENEW_MESSAGE}
    link = _find(db, token)
    user = crud.get_user(db, link.user_id) if link else None
    base = base_url(redirect_to)
    if not link or not _can_have_link(user) or not base or not notify.email_ready() or crud.is_placeholder_email(user.email):
        return answer
    recent = db.query(AccessLink).filter(
        AccessLink.user_id == user.id, AccessLink.purpose == "renewal",
        AccessLink.created_at > datetime.utcnow() - timedelta(minutes=RENEW_EVERY_MINUTES),
    ).first()
    if recent:
        return answer
    fresh = issue(db, user, purpose="renewal")
    lines = [
        f"Hi {_first_name(user)},",
        "",
        "Here is a new link to your workouts:",
        "",
        link_url(base, fresh),
        "",
        f"It works for {_hours_text()}. If you did not ask for this, you can ignore it.",
    ]
    notify.send_email(user.email, "Your new wourkout link", "\n".join(lines), footer=False)
    return answer


# ---------------------------------------------------------------------------
# Reminders
# ---------------------------------------------------------------------------

def _stop_key(user_id: int) -> str:
    return hmac.new(settings.JWT_SECRET.encode(), f"stop-reminders:{user_id}".encode(), hashlib.sha256).hexdigest()[:40]


def stop_url(base: str, user: User) -> str:
    return f"{base}/reminders/stop?u={user.id}&k={_stop_key(user.id)}" if base else ""


def stop_user(db: Session, user_id: int, key: str) -> Optional[User]:
    """The person a stop-reminders link belongs to, or None when the link is not a real one."""
    if not user_id or not hmac.compare_digest(_stop_key(user_id), key or ""):
        return None
    return crud.get_user(db, user_id)


def stop_reminders(db: Session, user: User) -> None:
    prefs = notify.get_prefs(db, user)
    prefs["reminders"]["email"] = False
    notify.save_prefs(db, user, prefs)


def _minutes(clock: str) -> int:
    hours, _, minutes = (clock or "").partition(":")
    return int(hours) * 60 + int(minutes)


def _day_kind(workout) -> str:
    return "questionnaire" if recurring.questions_only(workout) else "workout"


def _reminder_text(db: Session, athlete: User, coach: User, row: dict, base: str) -> str:
    workout = row.get("workout")
    names = []
    for item in (workout.exercises if workout else []):
        name = item.exercise.name if item.exercise else ""
        if name and name not in names:
            names.append(name)
    title = row.get("title") or "Workout"
    lines = [f"Hi {_first_name(athlete)},", "", f"You have a {_day_kind(workout)} today from {(coach.name or '').strip() or 'your coach'}: {title}"]
    if names:
        lines.append("")
        lines += [f"  - {name}" for name in names[:12]]
        if len(names) > 12:
            lines.append(f"  and {len(names) - 12} more.")
    lines.append("")
    if athlete.link_sign_in and athlete_only(athlete):
        token = issue(db, athlete, purpose="reminder")
        lines += ["Open it here, no password needed:", "", link_url(base, token, row.get("scheduled_date") or ""), "", f"The link works for {_hours_text()}."]
    else:
        lines += [f"Open wourkout: {base}"]
    lines += ["", f"To stop these reminders: {stop_url(base, athlete)}"]
    return "\n".join(lines)


def clean_reminder_time(value) -> str:
    """An athlete's reminder choice as stored: "" (their coach's time), "off", or "HH:MM"."""
    text = str(value or "").strip().lower()
    if text in ("", "off"):
        return text
    hours, sep, minutes = text.partition(":")
    if not sep or not hours.isdigit() or not minutes.isdigit() or len(minutes) != 2:
        raise HTTPException(status_code=400, detail="Enter the reminder time as a time of day, such as 07:30.")
    h, m = int(hours), int(minutes)
    if h > 23 or m > 59:
        raise HTTPException(status_code=400, detail="Enter the reminder time as a time of day, such as 07:30.")
    return f"{h:02d}:{m:02d}"


def set_reminder_time(db: Session, coach: User, athlete: User, value, tz: Optional[str] = None) -> dict:
    athlete.reminder_time = clean_reminder_time(value)
    db.commit()
    told = notify.recipient_for(db, athlete)
    prefs = notify.get_prefs(db, told) if told else None
    # A coach who has never turned reminders on has never said where they are. The first time
    # they give one of their own athletes a time, it is read on the clock they set it from.
    if prefs and tz and told.id == coach.id and not prefs["reminder"]["on"] and athlete.reminder_time not in ("", "off"):
        zone = notify._zone_name(tz)
        if zone != prefs["reminder"]["tz"]:
            prefs["reminder"]["tz"] = zone
            prefs = notify.save_prefs(db, told, prefs)
    return {
        "reminder_time": athlete.reminder_time,
        "tz": prefs["reminder"]["tz"] if prefs else notify.REMINDER_ZONE,
    }


def _due_today(now: datetime, zone_name: str, clock: str) -> Optional[str]:
    """Today's date where the coach is, when a reminder set for this time of day is due now."""
    local = now.astimezone(_zone(zone_name))
    try:
        waited = local.hour * 60 + local.minute - _minutes(clock)
    except ValueError:
        return None
    if waited < 0 or waited >= REMINDER_WINDOW_MINUTES:
        return None
    return local.date().isoformat()


def _already_sent(reminded_on: str, today: str, clock: str) -> bool:
    """True when this slot already went out. A bare date is an older reminder for that whole day."""
    value = (reminded_on or "").strip()
    if value == today:
        return True
    return value == f"{today} {clock}"


def _due_slot(now: datetime, zone_name: str, times: list, reminded_on: str) -> Optional[tuple]:
    """The earliest reminder time that is due now and has not been sent, or None."""
    for clock in times:
        today = _due_today(now, zone_name, clock)
        if today and not _already_sent(reminded_on, today, clock):
            return today, clock
    return None


def run_reminders(db: Session, now: Optional[datetime] = None) -> dict:
    """Send today's reminder to every athlete who is due one. Safe to call as often as wanted:
    each athlete is marked with the slot before their email goes, so nobody gets the same slot twice."""
    result = {"sent": 0, "coaches": 0}
    base = settings.APP_URL
    if not notify.email_ready() or not base:
        return {**result, "skipped": "email or APP_URL is not set up"}
    now = now or datetime.now(timezone.utc)
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    for row in db.query(NotificationSetting).all():
        coach = crud.get_user(db, row.user_id)
        if not coach or not coach.is_active or not coach.gym_id or not crud._staff_user(coach):
            continue
        choice = notify.get_prefs(db, coach)["reminder"]
        if not choice["on"]:
            continue
        times = choice.get("times") or [choice["time"]]
        if not any(_due_today(now, choice["tz"], clock) for clock in times):
            continue
        result["coaches"] += 1
        # Athletes with a time of their own, or switched off, are not sent the coach's.
        athletes = db.query(User).filter(
            User.gym_id == coach.gym_id, User.is_athlete.is_(True), User.is_active.is_(True),
            func.coalesce(User.reminder_time, "") == "",
        ).all()
        for athlete in athletes:
            try:
                slot = _due_slot(now, choice["tz"], times, athlete.reminded_on)
                if slot and _remind(db, athlete, coach, choice, slot[0], base, slot[1]):
                    result["sent"] += 1
            except Exception as exc:  # one person's failure must not stop the rest
                db.rollback()
                logger.warning(f"Workout reminder failed for user {athlete.id}: {exc}")
    # Athletes whose coach gave them a time of their own. It is read in that coach's time zone
    # and goes out whether or not the coach's general reminders are on.
    zones = {}
    own = db.query(User).filter(
        User.is_athlete.is_(True), User.is_active.is_(True), User.reminder_time.like("__:__"),
    ).all()
    for athlete in own:
        try:
            coach = notify.recipient_for(db, athlete)
            if not coach or not coach.is_active:
                continue
            if coach.id not in zones:
                zones[coach.id] = notify.get_prefs(db, coach)["reminder"]["tz"]
            slot = _due_slot(now, zones[coach.id], [athlete.reminder_time], athlete.reminded_on)
            if not slot:
                continue
            if _remind(db, athlete, coach, {"scope": "all"}, slot[0], base, slot[1]):
                result["sent"] += 1
        except Exception as exc:
            db.rollback()
            logger.warning(f"Workout reminder failed for user {athlete.id}: {exc}")
    return result


def _remind(db: Session, athlete: User, coach: User, choice: dict, today: str, base: str, clock: str = "") -> bool:
    if crud.is_placeholder_email(athlete.email) or not notify._in_scope(choice, athlete):
        return False
    told = notify.recipient_for(db, athlete)
    if not told or told.id != coach.id:
        return False
    if not athlete.contact_consent_at:
        return False
    if not notify.get_prefs(db, athlete)["reminders"]["email"]:
        return False
    days = _days_with_workouts(crud.schedule_for_athlete(db, athlete, start=today, end=today, with_workouts=True))
    if not days:
        return False
    day = days[0]
    if day.get("items_total") and day.get("items_done", 0) >= day["items_total"]:
        return False
    athlete.reminded_on = f"{today} {clock}" if clock else today
    db.commit()
    text = _reminder_text(db, athlete, coach, day, base)
    return notify.send_email(athlete.email, f"Today's {_day_kind(day.get('workout'))}: {day.get('title') or 'Workout'}", text, footer=False)
