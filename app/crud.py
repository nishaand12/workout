import base64
import binascii
import hashlib
import hmac
import json
import logging
import os
import re
import secrets
from datetime import datetime, timedelta, timezone
from typing import List, Optional, Tuple
from zoneinfo import ZoneInfo
import httpx
from fastapi import HTTPException
from sqlalchemy.orm import Session, joinedload, selectinload
from sqlalchemy import and_, or_, desc, asc, func
from sqlalchemy.exc import IntegrityError

from app.models import LinkedSignIn, Exercise, ExerciseChain, ExerciseChainMember, Workout, WorkoutExercise, WorkoutSession, SetLog, PersonalRecord, User, Group, WorkoutAssignment, Gym, JoinCode, GymItem, GymHiddenExercise, CoachHiddenExercise, CoachHiddenChain, WeekNote, Calendar, Phase, Question, QuestionnaireItem
from app import access
from app import health_data
from app import library
from app import recurring
from app.schemas import (
    ExerciseCreate, ExerciseUpdate, WorkoutCreate, WorkoutUpdate, PersonalRecordCreate,
    CopyWeekRequest, AddWorkoutToDayRequest, SaveProgramTemplateRequest,
    UserCreate, UserUpdate, GroupCreate, GroupUpdate, WorkoutAssignmentCreate, UserRegister,
    ChainWrite, ChainEditRequest,
)
from app.config import settings

logger = logging.getLogger(__name__)

# Authentication & Password Security
def hash_password(password: str) -> str:
    if not password:
        return ""
    salt = secrets.token_hex(16)
    key = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 100000)
    return f"pbkdf2:sha256:100000${salt}${key.hex()}"

def verify_password(plain_password: str, hashed_password: str) -> bool:
    if not plain_password or not hashed_password or "$" not in hashed_password:
        return False
    try:
        parts = hashed_password.split("$")
        if len(parts) != 3:
            return False
        salt = parts[1]
        key_hex = parts[2]
        computed = hashlib.pbkdf2_hmac("sha256", plain_password.encode("utf-8"), salt.encode("utf-8"), 100000)
        return hmac.compare_digest(computed.hex(), key_hex)
    except Exception:
        return False

def create_access_token(user_id: int, role: str = "athlete", expires_hours: Optional[int] = None,
                        expires_at: Optional[datetime] = None, claims: Optional[dict] = None) -> str:
    """expires_at (UTC) sets the exact end, in place of a number of hours from now. claims are
    extra facts carried in the token, such as the emailed link a session came from."""
    hours = expires_hours or settings.ACCESS_TOKEN_EXPIRE_HOURS
    # A naive datetime's .timestamp() is read as local time, the same way for the end written
    # here and the "now" it is compared with in decode_access_token.
    end = expires_at or (datetime.utcnow() + timedelta(hours=hours))
    payload = {
        "sub": str(user_id),
        "role": role,
        "exp": end.timestamp()
    }
    payload.update(claims or {})
    payload_b64 = base64.urlsafe_b64encode(json.dumps(payload).encode()).decode().rstrip("=")
    signature = hmac.new(settings.JWT_SECRET.encode(), payload_b64.encode(), hashlib.sha256).hexdigest()
    return f"{payload_b64}.{signature}"

def session_hours(user) -> int:
    """How long a sign-in lasts. Only an athlete-only account gets the long session."""
    roles = set(getattr(user, "roles", None) or [])
    role = getattr(user, "role", "") or ""
    if role == "student":
        role = "athlete"
    if role:
        roles.add(role)
    roles = {"athlete" if r == "student" else r for r in roles}
    if roles == {"athlete"}:
        return max(1, settings.ATHLETE_SESSION_DAYS) * 24
    return settings.ACCESS_TOKEN_EXPIRE_HOURS

def create_session_token(user) -> str:
    return create_access_token(user.id, user.role, expires_hours=session_hours(user))

def decode_access_token(token: str) -> Optional[dict]:
    try:
        parts = token.split(".")
        if len(parts) != 2:
            return None
        payload_b64, signature = parts
        padding = "=" * (-len(payload_b64) % 4)
        expected_sig = hmac.new(settings.JWT_SECRET.encode(), payload_b64.encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(signature, expected_sig):
            return None
        payload = json.loads(base64.urlsafe_b64decode(payload_b64 + padding).decode())
        if payload.get("exp", 0) < datetime.utcnow().timestamp():
            return None
        return payload
    except Exception:
        return None

async def verify_supabase_token(access_token: str) -> Optional[dict]:
    if not settings.SUPABASE_URL or not access_token:
        return None
    try:
        headers = {"Authorization": f"Bearer {access_token}"}
        if settings.SUPABASE_ANON_KEY:
            headers["apikey"] = settings.SUPABASE_ANON_KEY
        async with httpx.AsyncClient(timeout=8.0) as client:
            res = await client.get(f"{settings.SUPABASE_URL}/auth/v1/user", headers=headers)
            if res.status_code == 200:
                return res.json()
    except Exception as exc:
        logger.warning(f"Supabase token verification error: {exc}")
    return None

def is_placeholder_email(email: str) -> bool:
    """Bulk uploads without an email get a made-up @gymN.wourkout.app address nobody can receive."""
    return (email or "").strip().lower().endswith(".wourkout.app")


def _invite_redirect(redirect_to: Optional[str]) -> Optional[str]:
    url = (redirect_to or "").strip()
    return url if url.startswith(("https://", "http://")) else None


def send_login_invite(email: str, name: str = "", redirect_to: Optional[str] = None,
                      temp_password: Optional[str] = None) -> dict:
    """Email an athlete a link that opens wourkout and asks them to choose a password.

    Supabase sends the email. Someone who already has a Supabase login (say, from Google)
    cannot be invited again, so they get a set-password email instead. Supabase only follows
    a redirect_to on its allowed Redirect URLs list; anything else goes to the project Site URL.

    With temp_password, the invite carries it (and the sign-in address) as template data, so the
    project's Invite email template can print them: {{ .Data.temp_password }} and
    {{ .Data.sign_in_url }}. The README has the template.
    Returns {"status": sent | reset_sent | not_configured | no_email | failed, "message": ...}.
    """
    email = (email or "").strip().lower()
    if not email or is_placeholder_email(email):
        return {"status": "no_email", "message": "No invite sent: this athlete has no real email address."}
    if not settings.SUPABASE_URL or not settings.SUPABASE_SERVICE_ROLE_KEY:
        return {"status": "not_configured", "message": "No invite sent: email is not set up on the server (SUPABASE_SERVICE_ROLE_KEY)."}
    key = settings.SUPABASE_SERVICE_ROLE_KEY
    headers = {"apikey": key, "Authorization": f"Bearer {key}"}
    params = {}
    redirect = _invite_redirect(redirect_to)
    if redirect:
        params["redirect_to"] = redirect
    data = {"full_name": (name or "").strip()}
    if temp_password:
        data["temp_password"] = temp_password
        data["sign_in_url"] = settings.APP_URL or redirect or ""
    try:
        with httpx.Client(timeout=10.0) as client:
            res = client.post(
                f"{settings.SUPABASE_URL}/auth/v1/invite",
                params=params,
                headers=headers,
                json={"email": email, "data": data},
            )
            if res.status_code in (200, 201):
                if temp_password:
                    _forget_invite_password(client, headers, res)
                return {"status": "sent", "message": f"Invite emailed to {email}."}
            text = res.text.lower()
            if res.status_code in (400, 409, 422) and ("already" in text or "registered" in text or "exists" in text):
                again = client.post(f"{settings.SUPABASE_URL}/auth/v1/recover", params=params, headers=headers, json={"email": email})
                if again.status_code in (200, 201):
                    return {"status": "reset_sent", "message": f"{email} already has a login, so a set-password email was sent instead."}
                logger.warning(f"Supabase recover failed ({again.status_code}): {again.text[:300]}")
                if again.status_code == 429:
                    return {"status": "failed", "message": "No email sent: too many emails were sent recently. Try again in a little while."}
                return {"status": "failed", "message": f"{email} already has a login, but the set-password email could not be sent."}
            logger.warning(f"Supabase invite failed ({res.status_code}): {res.text[:300]}")
            if res.status_code == 429:
                return {"status": "failed", "message": "No invite sent: too many emails were sent recently. Try again in a little while."}
            return {"status": "failed", "message": "The invite email could not be sent. Try Send invite again from Manage Users."}
    except Exception as exc:
        logger.warning(f"Supabase invite error: {exc}")
        return {"status": "failed", "message": "The invite email could not be sent. Try Send invite again from Manage Users."}


def _forget_invite_password(client, headers: dict, invite_response) -> None:
    """The email is written by now, so the password need not stay on the Supabase account."""
    try:
        uid = (invite_response.json() or {}).get("id")
        if uid:
            client.put(
                f"{settings.SUPABASE_URL}/auth/v1/admin/users/{uid}",
                headers=headers,
                json={"user_metadata": {"temp_password": None}},
            )
    except Exception as exc:
        logger.warning(f"Supabase invite cleanup error: {exc}")


# A password emailed by Forgot password works for this long, and this many are sent in that time.
RESET_HOURS = 24
RESETS_MAX = 5
RESET_WAIT = timedelta(minutes=2)


def password_matches(typed: str, hashed: str, temporary: bool = False) -> bool:
    """Whether this is the password. One we made is read off an email and pasted or typed on a
    phone, so its case and any spaces or dashes round it do not count."""
    typed = typed or ""
    tries = [typed, typed.strip()]
    if temporary:
        plain = re.sub(r"[^A-Za-z0-9]", "", typed).upper()
        tries.append(plain)
        if len(plain) == 8 or (len(plain) == 12 and plain.startswith("JOIN")):
            # Older ones were "Join-" and eight characters, and a double tap copies only the eight.
            tries.append("Join-" + plain[-8:])
    return any(verify_password(text, hashed) for text in dict.fromkeys(tries))


def sign_in(db: Session, identity: str, password: str) -> Optional[User]:
    """The person this password belongs to, or None."""
    user = get_user_by_email_or_username(db, identity)
    if not user:
        return None
    if password_matches(password, user.password_hash, user.password_is_temporary):
        if user.reset_hash and user.is_active:
            # They remembered it. The emailed one is not needed any more.
            user.reset_hash = None
            db.commit()
        return user
    fresh = user.reset_sent_at and datetime.utcnow() - user.reset_sent_at < timedelta(hours=RESET_HOURS)
    if user.reset_hash and fresh and password_matches(password, user.reset_hash, True):
        if user.is_active:
            user.password_hash, user.reset_hash = user.reset_hash, None
            user.password_is_temporary = True
            db.commit()
        return user
    return None


def start_password_reset(db: Session, user: User) -> Optional[str]:
    """A temporary password that works beside the account's own until it is used. None when one
    was sent a moment ago, or too many were sent today. The caller emails it."""
    db.refresh(user, with_for_update=True)
    now = datetime.utcnow()
    since = now - user.reset_sent_at if user.reset_sent_at else None
    count = (user.reset_count or 0) if since is not None and since < timedelta(hours=RESET_HOURS) else 0
    if count and (since < RESET_WAIT or count >= RESETS_MAX):
        return None
    password = _temporary_password()
    user.reset_hash = hash_password(password)
    user.reset_sent_at = now
    user.reset_count = count + 1
    db.commit()
    return password


def cancel_password_reset(db: Session, user: User) -> None:
    """The email did not go out, so let them ask again straight away."""
    user.reset_hash = None
    user.reset_sent_at = None
    db.commit()


# A second click on Add or Send invite inside this time sends nothing more.
WELCOME_WAIT = timedelta(minutes=1)


def just_welcomed(user: User) -> bool:
    return bool(user.welcome_sent_at and datetime.utcnow() - user.welcome_sent_at < WELCOME_WAIT)


def welcome_not_sent(db: Session, user: User) -> None:
    """The email did not go out, so let the coach try again straight away."""
    user.welcome_sent_at = None
    db.commit()


def issue_temporary_password(db: Session, user: User) -> Optional[str]:
    """A fresh temporary password for someone who has not chosen their own yet. None when one was
    emailed in the last minute: a new one would stop that one working."""
    # Locked, so of two requests at the same moment the second sees what the first did.
    db.refresh(user, with_for_update=True)
    if just_welcomed(user):
        db.rollback()
        return None
    password = _temporary_password()
    user.welcome_sent_at = datetime.utcnow()
    user.password_hash = hash_password(password)
    user.password_is_temporary = True
    user.reset_hash = None
    db.commit()
    return password


def set_own_password(db: Session, user: User, new_password: str) -> None:
    user.password_hash = hash_password(new_password)
    user.password_is_temporary = False
    user.reset_hash = None
    db.commit()


def get_user_by_email_or_username(db: Session, identifier: str) -> Optional[User]:
    ident = (identifier or "").strip().lower()
    if not ident:
        return None
    # Compared exactly: in a LIKE pattern the "_" in an address stands for any character, which
    # could find somebody else.
    return (db.query(User).filter(func.lower(User.email) == ident).first()
            or db.query(User).filter(func.lower(User.username) == ident).first())

def get_user_by_supabase_uid(db: Session, uid: str) -> Optional[User]:
    if not uid:
        return None
    return (db.query(User).filter(User.supabase_uid == uid).first()
            or db.query(User).join(LinkedSignIn, LinkedSignIn.user_id == User.id).filter(LinkedSignIn.supabase_uid == uid).first())

def link_supabase_login(db: Session, user: User, uid: str) -> None:
    """Let one more Google or Apple login open this account."""
    owner = get_user_by_supabase_uid(db, uid)
    if owner:
        if owner.id != user.id:
            raise HTTPException(status_code=409, detail="That sign-in already belongs to another account.")
        return
    if user.supabase_uid:
        db.add(LinkedSignIn(supabase_uid=uid, user_id=user.id))
    else:
        user.supabase_uid = uid
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="That sign-in is already connected. Try signing in again.")

def supabase_logins(db: Session, user: User) -> List[str]:
    """Every outside login that opens this account."""
    linked = [row[0] for row in db.query(LinkedSignIn.supabase_uid).filter(LinkedSignIn.user_id == user.id)]
    return ([user.supabase_uid] if user.supabase_uid else []) + linked

def create_auth_user(db: Session, user_in: UserRegister) -> User:
    role = (user_in.role or "athlete").lower()
    if role not in ["coach", "athlete", "admin"]:
        role = "athlete"
    email = user_in.email.strip().lower()
    username = user_in.username.strip().lower() if user_in.username else email.split("@")[0]

    existing_u = db.query(User).filter(User.username == username).first()
    if existing_u:
        username = f"{username}_{secrets.token_hex(3)}"

    user = User(
        name=user_in.name,
        email=email,
        username=username,
        password_hash=hash_password(user_in.password) if user_in.password else None,
        supabase_uid=user_in.supabase_uid,
        role=role,
        title=user_in.title or ("Head Coach" if role == "coach" else ("System Admin" if role == "admin" else "Athlete")),
        position_tag=user_in.position_tag or "Athlete",
        is_active=True
    )
    access.apply_role_flags(user, role)
    db.add(user)
    db.commit()
    db.refresh(user)
    return user

def seed_default_users(db: Session):
    defaults = [
        ("System Admin", "admin@wourkout.app", "admin", "admin", "AdminPassword123!", "System Administrator", "#ef4444"),
        ("Head Coach", "coach@wourkout.app", "coach", "coach", "CoachPassword123!", "Head Strength Coach", "#3b82f6"),
        ("Varsity Athlete", "athlete@wourkout.app", "athlete", "athlete", "AthletePassword123!", "Varsity Athlete", "#10b981"),
        ("Eric Van Zeumeren", "ericvanzeumeren@gmail.com", "eric", "athlete", "AthletePassword123!", "Varsity Athlete", "#0ea5e9"),
        ("Leah Van Zeumeren", "leah@example.com", "leah", "athlete", "AthletePassword123!", "Varsity Athlete", "#a855f7")
    ]
    for name, email, uname, role, pwd, title, color in defaults:
        existing = db.query(User).filter((User.email == email) | (User.username == uname)).first()
        if not existing:
            u = User(
                name=name,
                email=email,
                username=uname,
                password_hash=hash_password(pwd),
                role=role,
                title=title,
                avatar_color=color,
                is_active=True
            )
            access.apply_role_flags(u, role)
            db.add(u)
        else:
            if not existing.password_hash:
                existing.password_hash = hash_password(pwd)
            if not existing.username:
                existing.username = uname
            if not existing.role or existing.role == "student":
                existing.role = role
            access.apply_role_flags(existing, role)
    try:
        db.commit()
    except Exception as e:
        db.rollback()
        logger.warning(f"Error seeding default users: {e}")
        return
    try:
        _seed_demo_gym(db)
    except Exception as e:
        db.rollback()
        logger.warning(f"Error seeding demo gym: {e}")

MONTH_MAP = {'JAN': 1, 'FEB': 2, 'MAR': 3, 'APR': 4, 'MAY': 5, 'JUN': 6, 'JUL': 7, 'AUG': 8, 'SEP': 9, 'OCT': 10, 'NOV': 11, 'DEC': 12}

def parse_calendar_date(raw_date_str: str):
    """Returns (YYYY-MM-DD, DayOfWeek)"""
    if not raw_date_str:
        return ("", "Monday")
    if re.match(r'^\d{4}-\d{2}-\d{2}$', raw_date_str):
        try:
            dt = datetime.strptime(raw_date_str, "%Y-%m-%d")
            return (raw_date_str, dt.strftime("%A"))
        except Exception:
            return (raw_date_str, "Monday")

    m = re.search(r'([A-Za-z]+)\s*-\s*([A-Za-z]{3,4})\.?\s+(\d{1,2}),\s*(\d{4})', raw_date_str)
    if m:
        dow = m.group(1).capitalize()
        mon = MONTH_MAP.get(m.group(2).upper()[:3], 1)
        day = int(m.group(3))
        yr = int(m.group(4))
        return (f"{yr:04d}-{mon:02d}-{day:02d}", dow)
    return ("", "Monday")

def extract_week_number(title: str, program_name: str) -> int:
    m = re.search(r'Week\s*(\d+)', title, re.IGNORECASE) or re.search(r'Week\s*(\d+)', program_name, re.IGNORECASE)
    if m:
        return int(m.group(1))
    return 1

def seed_database_if_empty(db: Session):
    # Check if exercises already exist
    if db.query(Exercise).first():
        return

    seed_path = settings.SEED_DATA_PATH
    if not os.path.exists(seed_path):
        # Fallback to relative or current directory
        alt_paths = ["clean_seed_data.json", "reference/clean_seed_data.json", "/home/nishaand/projects/workout/reference/clean_seed_data.json"]
        for p in alt_paths:
            if os.path.exists(p):
                seed_path = p
                break

    if not os.path.exists(seed_path):
        print(f"Warning: Seed file not found at {seed_path}")
        return

    with open(seed_path, "r", encoding="utf-8") as f:
        data = json.load(f)

    print("Seeding exercises into database...")
    exercise_map = {}
    for ex_data in data.get("exercises", []):
        exercise = Exercise(
            name=ex_data["name"],
            category=ex_data.get("category", "Strength"),
            default_notes=ex_data.get("default_notes", ""),
            video_url=ex_data.get("video_url", "")
        )
        db.add(exercise)
        db.flush()
        exercise_map[exercise.name] = exercise

    print(f"Seeded {len(exercise_map)} exercises.")
    if settings.SUPABASE_URL:
        db.commit()
        return

    print("Seeding workouts into database...")
    created_workouts = []
    for w_data in data.get("workouts", []):
        cal_date, dow = parse_calendar_date(w_data.get("date", ""))
        wk_num = extract_week_number(w_data["title"], w_data.get("program_name", "General"))
        workout = Workout(
            title=w_data["title"],
            program_name=w_data.get("program_name", "General"),
            scheduled_date=w_data.get("date", ""),
            calendar_date=cal_date,
            week_number=wk_num,
            day_of_week=dow,
            description=w_data.get("description", "")
        )
        db.add(workout)
        db.flush()

        for idx, item in enumerate(w_data.get("exercises", [])):
            ex_name = item["name"]
            # lookup exercise
            ex_obj = exercise_map.get(ex_name)
            if not ex_obj:
                ex_obj = Exercise(
                    name=ex_name,
                    category="Strength",
                    default_notes=item.get("notes", ""),
                    video_url=""
                )
                db.add(ex_obj)
                db.flush()
                exercise_map[ex_name] = ex_obj

            workout_ex = WorkoutExercise(
                workout_id=workout.id,
                exercise_id=ex_obj.id,
                superset_group=item.get("superset_group", "A"),
                order_index=idx,
                prescription_text=item.get("prescription_text", ""),
                prescribed_sets=item.get("prescribed_sets", 3),
                target_reps=item.get("target_reps", "10"),
                target_weight=item.get("target_weight", "0"),
                rest_seconds=item.get("rest_seconds", 0),
                notes=item.get("notes", ""),
                is_ea=item.get("is_ea", False)
            )
            db.add(workout_ex)

        created_workouts.append(workout)

    db.commit()
    print(f"Seeded {len(created_workouts)} workouts successfully.")

    # Create active session for Day 1 - Week 4 (matches user screenshots)
    if created_workouts:
        day1 = created_workouts[0]
        session = WorkoutSession(
            workout_id=day1.id,
            start_time=datetime.utcnow(),
            completed=False,
            notes="Active workout session"
        )
        db.add(session)
        db.flush()

        # Pre-initialize set logs for all exercises in Day 1
        for we in day1.exercises:
            target_reps_num = 10.0
            try:
                # parse numeric reps from target_reps like "12 ea." or "8"
                digits = "".join([c for c in we.target_reps if c.isdigit() or c == '.'])
                if digits:
                    target_reps_num = float(digits)
            except Exception:
                target_reps_num = 10.0

            target_wt_num = 0.0
            try:
                target_wt_num = float(we.target_weight)
            except Exception:
                target_wt_num = 0.0

            for s_num in range(1, we.prescribed_sets + 1):
                set_log = SetLog(
                    session_id=session.id,
                    workout_exercise_id=we.id,
                    set_number=s_num,
                    weight=target_wt_num,
                    reps=target_reps_num,
                    completed=False
                )
                db.add(set_log)

        # Seed PRs
        pr_seeds = [
            ("Back Squat", 217.0, 8, "Recorded from wourkout card"),
            ("Reverse Lunge", 213.0, 4, "Barbell Reverse Lunge PR"),
            ("RDL", 180.0, 8, "Romanian Deadlift PR"),
            ("Kickstand RDL", 80.0, 8, "Kickstand Dumbbell RDL"),
            ("FFE Split Squat", 70.0, 8, "Front Foot Elevated Split Squat"),
        ]
        for ex_title, wt, rps, note in pr_seeds:
            if ex_title in exercise_map:
                pr = PersonalRecord(
                    exercise_id=exercise_map[ex_title].id,
                    weight=wt,
                    reps=rps,
                    notes=note
                )
                db.add(pr)

        db.commit()
        print("Initialized Day 1 active session and PR records!")

EXERCISE_CATEGORIES = (
    "Strength",
    "Warm up",
    "Speed/agility/cardio",
    "Cooldown",
    "Circuit",
    "Questionnaire",
    "Notes",
)
_CATEGORY_ALIASES = {
    "strength": "Strength",
    "lift": "Strength",
    "lifts": "Strength",
    "warm up": "Warm up",
    "warmup": "Warm up",
    "warm-up": "Warm up",
    "warm ups": "Warm up",
    "warmups": "Warm up",
    "speed/agility/cardio": "Speed/agility/cardio",
    "speed": "Speed/agility/cardio",
    "agility": "Speed/agility/cardio",
    "cardio": "Speed/agility/cardio",
    "cooldown": "Cooldown",
    "cooldowns": "Cooldown",
    "cool down": "Cooldown",
    "cool-down": "Cooldown",
    "circuit": "Circuit",
    "circuits": "Circuit",
    "questionnaire": "Questionnaire",
    "questionnaires": "Questionnaire",
    "note": "Notes",
    "notes": "Notes",
}
_INTENSITY_ALIASES = {
    "rpe": "rpe",
    "rir": "rir",
    "pct1rm": "pct1rm",
    "%of1-repmax": "pct1rm",
    "%of1repmax": "pct1rm",
    "percentof1-repmax": "pct1rm",
    "percentof1repmax": "pct1rm",
    "percent": "pct1rm",
}
_EXERCISE_WRITE_EXTRAS = ("rpe", "rir", "pct_1rm")


def canonical_category(value: Optional[str]) -> str:
    raw = str(value or "").strip()
    if not raw:
        return "Strength"
    return _CATEGORY_ALIASES.get(raw.lower(), raw)


def normalize_distance_unit(value: Optional[str]) -> str:
    v = str(value or "").strip().lower()
    if v in ("km", "kilometre", "kilometres", "kilometer", "kilometers"):
        return "km"
    if v in ("yd", "yard", "yards"):
        return "yd"
    if v in ("mi", "mile", "miles"):
        return "mi"
    return "m"


_INTENSITY_RANGE = re.compile(r"^(\d+(?:\.\d+)?)\s*%?\s*(?:-|\u2013|\u2014|to)\s*(\d+(?:\.\d+)?)\s*%?$", re.IGNORECASE)


def _intensity_single(kind: str, raw: str) -> str:
    text = str(raw or "").strip().rstrip("%").strip()
    if not text:
        raise HTTPException(status_code=400, detail="Enter an intensity number")
    try:
        number = float(text)
    except ValueError:
        raise HTTPException(status_code=400, detail="Enter an intensity number")
    if kind in ("rpe", "rir"):
        if number < 1 or number > 10 or number != int(number):
            raise HTTPException(status_code=400, detail="RPE and RIR stay between 1 and 10")
        return str(int(number))
    if number <= 0:
        raise HTTPException(status_code=400, detail="Enter an intensity number")
    if number == int(number):
        return str(int(number))
    return str(number)


def _intensity_number(kind: str, raw: str) -> str:
    """One number, or a low-high range such as 5-7."""
    text = str(raw or "").strip()
    match = _INTENSITY_RANGE.match(text)
    if not match:
        return _intensity_single(kind, text)
    low = _intensity_single(kind, match.group(1))
    high = _intensity_single(kind, match.group(2))
    if float(low) == float(high):
        return low
    if float(low) > float(high):
        raise HTTPException(status_code=400, detail="Put the lower intensity first, like 5-7")
    return low + "-" + high


def _one_intensity(data: dict, existing_kind: str = "", existing_value: str = "") -> Tuple[str, str]:
    filled = []
    for key, kind in (("rpe", "rpe"), ("rir", "rir"), ("pct_1rm", "pct1rm")):
        if str(data.get(key) or "").strip():
            filled.append((kind, str(data.get(key)).strip()))
    kind_set = "intensity_kind" in data
    value_set = "intensity_value" in data
    kind_raw = str(data.get("intensity_kind") if kind_set else existing_kind or "").strip()
    value_raw = str(data.get("intensity_value") if value_set else existing_value or "").strip()
    if len(filled) > 1 or (kind_raw and len({kind for kind, _ in filled}) > 1):
        raise HTTPException(status_code=400, detail="An exercise stores only one intensity")
    if filled and kind_raw:
        extra_kind = filled[0][0]
        normalized = _INTENSITY_ALIASES.get(re.sub(r"[\s_]+", "", kind_raw.lower()), "")
        if extra_kind != normalized:
            raise HTTPException(status_code=400, detail="An exercise stores only one intensity")
    if not kind_raw and len(filled) == 1:
        kind_raw = filled[0][0]
        if not value_raw:
            value_raw = filled[0][1]
    if any(sep in kind_raw for sep in (",", "+", "/", "|", "&")):
        raise HTTPException(status_code=400, detail="An exercise stores only one intensity")
    if not kind_raw or kind_raw.lower() in ("none", "unset"):
        explicit_clear = kind_set and not str(data.get("intensity_kind") or "").strip()
        if explicit_clear:
            if (value_set and str(data.get("intensity_value") or "").strip()) or filled:
                raise HTTPException(status_code=400, detail="Intensity needs one kind and one number")
            return "", ""
        if value_raw:
            raise HTTPException(status_code=400, detail="Intensity needs one kind and one number")
        return "", ""
    kind = _INTENSITY_ALIASES.get(re.sub(r"[\s_]+", "", kind_raw.lower()), "")
    if not kind:
        raise HTTPException(status_code=400, detail="Intensity is RPE, percent of a 1-rep max, or RIR")
    return kind, _intensity_number(kind, value_raw)


def prepare_exercise_write(data: dict, existing: Optional[Exercise] = None) -> dict:
    clean = {key: value for key, value in data.items() if key not in _EXERCISE_WRITE_EXTRAS}
    if "completion_only" in clean:
        clean["completion_only"] = bool(clean["completion_only"])
    if "category" in data or existing is None:
        clean["category"] = canonical_category(data.get("category") if "category" in data else (existing.category if existing else ""))
    category = clean.get("category", existing.category if existing else "Strength")
    if canonical_category(category) == "Notes":
        clean["category"] = "Notes"
        clean["default_sets"] = 0
        clean["intensity_kind"] = ""
        clean["intensity_value"] = ""
        return clean
    if existing is None or "intensity_kind" in data or "intensity_value" in data or any(data.get(key) for key in _EXERCISE_WRITE_EXTRAS):
        kind, value = _one_intensity(
            data,
            existing_kind=(existing.intensity_kind if existing else "") or "",
            existing_value=(existing.intensity_value if existing else "") or "",
        )
        clean["intensity_kind"] = kind
        clean["intensity_value"] = value
    return clean


# Exercise Queries
def get_exercises(db: Session, skip: int = 0, limit: Optional[int] = 1000, category: Optional[str] = None, search: Optional[str] = None, gym_id: Optional[int] = None):
    """The shared list and this gym's own. Where both have a name, the gym's own is the one shown."""
    query = db.query(Exercise).filter(library.visible_to(gym_id))
    if gym_id:
        own = {name.lower() for (name,) in db.query(Exercise.name).filter(Exercise.gym_id == gym_id).all()}
        if own:
            query = query.filter(or_(Exercise.gym_id.isnot(None), func.lower(Exercise.name).notin_(own)))
    if category and category != "All":
        query = query.filter(Exercise.category == category)
    if search:
        query = query.filter(Exercise.name.ilike(f"%{search}%"))
    return query.order_by(Exercise.name).offset(skip).limit(limit).all()

def get_exercise(db: Session, exercise_id: int):
    return db.query(Exercise).filter(Exercise.id == exercise_id).first()

def create_exercise(db: Session, exercise_in: ExerciseCreate, user: Optional[User] = None):
    """A new exercise goes straight into the shared list while that is open to coaches, else into
    the coach's gym. What they filled in becomes its starting defaults. A questionnaire is always
    the gym's own."""
    if user is not None:
        library.require_library_coach(user)
    payload = prepare_exercise_write(exercise_in.model_dump())
    exercise = Exercise(**payload)
    exercise.created_by = user.id if user is not None else None
    exercise.gym_id = library.gym_for_new(db, user, exercise.category, exercise.name)
    db.add(exercise)
    db.flush()
    if "question" in (exercise.category or "").lower():
        _seed_questionnaire_items(db, exercise)
    db.commit()
    db.refresh(exercise)
    return exercise

def _exercise_name_taken(db: Session, name: str, ex: Exercise, gym_id: Optional[int]) -> bool:
    return library.find_by_name(db, gym_id, name, ignore_id=ex.id) is not None


def _write_identity(db: Session, user: User, ex: Exercise, raw: dict) -> Exercise:
    """Rename or recategorise an exercise, and return the row that now holds it: the same one, or
    the gym's own version when a coach changes a shared exercise they did not add. Sending the
    name and category it already has is not a change, so the editor can always send them."""
    new_name, new_category = ex.name, ex.category
    if "name" in raw and raw["name"] is not None:
        name = str(raw["name"]).strip()[:255]
        if not name:
            raise HTTPException(status_code=400, detail="Name the exercise")
        if name != ex.name:
            library.require_identity_edit(user, ex)
            if _exercise_name_taken(db, name, ex, user.gym_id):
                raise HTTPException(status_code=400, detail="Exercise with this name already exists")
            new_name = name
    if "category" in raw and raw["category"] is not None:
        category = canonical_category(raw["category"])
        if category != canonical_category(ex.category):
            library.require_identity_edit(user, ex)
            if library.is_questionnaire(category) != library.is_questionnaire(ex.category):
                raise HTTPException(status_code=400, detail="An exercise cannot become a questionnaire, or the other way round. Make a new one instead.")
            new_category = category
    if (new_name, new_category) == (ex.name, ex.category):
        return ex
    if ex.gym_id is None and not library.edits_shared_row(user, ex):
        ex = library.gym_version(db, user, ex, new_name, new_category)
    ex.name = new_name
    if new_category != ex.category or canonical_category(new_category) == "Notes":
        ex.category = new_category
        if canonical_category(new_category) == "Notes":
            ex.default_sets = 0
            ex.intensity_kind = ""
            ex.intensity_value = ""
    return ex


def _layered_write(raw: dict, view) -> dict:
    """The default values a write names, cleaned the way the shared row always was."""
    data = {key: value for key, value in raw.items() if key not in ("name", "category")}
    prepared = prepare_exercise_write(data, existing=view)
    notes = canonical_category(view.category) == "Notes"
    return {
        field: value for field, value in prepared.items()
        if field in library.LAYERED_FIELDS
        and (field in raw or field in library.INTENSITY or (notes and field == "default_sets"))
    }


def update_exercise(db: Session, user: User, exercise_id: int, exercise_in: ExerciseUpdate):
    """Save an exercise from the editor. A new name or category goes to the shared row when its
    creator or the app owner makes it, else to the gym's own version. Defaults go to the layer
    `scope` names: the coach's own (the default), their gym's (gym admins), or the shared list's
    (the app owner)."""
    ex = library.find_visible(db, user, exercise_id)
    if not ex:
        return None
    raw = exercise_in.model_dump(exclude_unset=True)
    scope = library.require_scope(user, raw.pop("scope", None) or "coach")
    reset = raw.pop("reset_fields", None) or []
    ex = _write_identity(db, user, ex, raw)
    db.flush()
    view = library.resolve_at(db, user, ex, scope)
    library.write_defaults(db, user, ex, _layered_write(raw, view), scope, reset)
    db.commit()
    db.refresh(ex)
    return library.resolve_one(db, user, ex)

EXERCISE_IMPORT_MAX_ROWS = 2000


def bulk_import_exercises(db: Session, user: User, rows: list, on_existing: str = "skip") -> dict:
    """Add a spreadsheet of exercises to the library in one go.

    A name already in the library is skipped, or with on_existing="update" gets the cells the
    file filled in (blank cells leave what is there). One this coach had hidden comes back into
    their library either way, since they asked for it by name. A name listed twice in the file
    counts once. A row that cannot be saved is reported with its row number; the rest go in.
    """
    _require_library_coach(user)
    if len(rows or []) > EXERCISE_IMPORT_MAX_ROWS:
        raise HTTPException(status_code=400, detail=f"Import up to {EXERCISE_IMPORT_MAX_ROWS} exercises at a time.")
    update = on_existing == "update"
    hidden = set(hidden_exercise_ids(db, user))
    created = updated = skipped = unhidden = 0
    errors = []
    seen = set()
    for index, row in enumerate(rows or [], start=1):
        filled = {
            key: value for key, value in row.model_dump(exclude_unset=True).items()
            if value is not None and not (isinstance(value, str) and not value.strip())
        }
        name = str(filled.pop("name", "") or "").strip()
        if not name:
            errors.append({"row": index, "message": "No name"})
            continue
        key = name.lower()
        if key in seen:
            skipped += 1
            continue
        seen.add(key)
        existing = library.find_by_name(db, user.gym_id, name)
        try:
            if existing is None:
                payload = prepare_exercise_write(ExerciseCreate(name=name, **filled).model_dump())
                payload["name"] = name[:255]
                exercise = Exercise(**payload)
                exercise.created_by = user.id
                exercise.gym_id = library.gym_for_new(db, user, exercise.category, exercise.name)
                db.add(exercise)
                db.flush()
                if "question" in (exercise.category or "").lower():
                    _seed_questionnaire_items(db, exercise)
                created += 1
                continue
            if existing.id in hidden:
                db.query(CoachHiddenExercise).filter(
                    CoachHiddenExercise.user_id == user.id,
                    CoachHiddenExercise.exercise_id == existing.id,
                ).delete()
                hidden.discard(existing.id)
                unhidden += 1
            if not update or not filled:
                skipped += 1
                continue
            # The file's values become this coach's own defaults. A new category is saved the way
            # the editor saves one.
            if "category" in filled and canonical_category(filled["category"]) != canonical_category(existing.category):
                if library.can_edit_identity(user, existing):
                    existing = _write_identity(db, user, existing, {"category": filled["category"]})
                    db.flush()
                else:
                    errors.append({"row": index, "message": f"{name}: category not changed. Only the coach who made it can change that."})
            filled.pop("category", None)
            view = library.resolve_at(db, user, existing, "coach")
            library.write_defaults(db, user, existing, _layered_write(filled, view), "coach")
            updated += 1
        except HTTPException as exc:
            errors.append({"row": index, "message": f"{name}: {exc.detail}"})
    db.commit()
    return {"created": created, "updated": updated, "skipped": skipped, "unhidden": unhidden, "errors": errors}


CHAIN_KINDS = ("Warm up", "Circuit", "Cooldown")


def canonical_chain_kind(value: str) -> str:
    text = " ".join((value or "").strip().lower().replace("_", " ").replace("-", " ").split())
    if text in ("warm up", "warmup"):
        return "Warm up"
    if text in ("circuit", "circuits"):
        return "Circuit"
    if text in ("cool down", "cooldown"):
        return "Cooldown"
    return ""


# The server does not know where each person is, so its own dates are Eastern time (Toronto).
EASTERN = ZoneInfo("America/Toronto")

def eastern_today_iso() -> str:
    return datetime.now(EASTERN).date().isoformat()

def eastern_date_iso(stamp) -> str:
    """The Eastern calendar date of a stored timestamp. Stored timestamps are naive UTC."""
    if not stamp:
        return ""
    if stamp.tzinfo is None:
        stamp = stamp.replace(tzinfo=timezone.utc)
    return stamp.astimezone(EASTERN).date().isoformat()


def _chain_member_ids(members) -> List[int]:
    ids = []
    for member in members or []:
        exercise_id = member.exercise_id if hasattr(member, "exercise_id") else member.get("exercise_id")
        if not exercise_id:
            raise HTTPException(status_code=400, detail="Each chain member needs a library exercise")
        ids.append(int(exercise_id))
    if not ids:
        raise HTTPException(status_code=400, detail="Add an exercise to the chain")
    return ids


def _require_chain_exercises(db: Session, user: User, exercise_ids: List[int]) -> dict:
    found = {
        row.id: row
        for row in db.query(Exercise).filter(Exercise.id.in_(exercise_ids), library.visible_to(user.gym_id)).all()
    }
    missing = [exercise_id for exercise_id in exercise_ids if exercise_id not in found]
    if missing:
        raise HTTPException(status_code=400, detail="Chain members must be exercises already in the library")
    return found


def _member_attr(member, name, default=None):
    if isinstance(member, dict):
        return member.get(name, default)
    return getattr(member, name, default)


def _blank_int(value):
    if value is None or value == "":
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _blank_text(value):
    if value is None:
        return None
    text = str(value).strip()
    return text if text else None


def _member_seconds(member):
    text = _blank_text(_member_attr(member, "time"))
    if text is None:
        return None
    return _blank_text(re.sub(r"s$", "", text, flags=re.IGNORECASE))


def _member_dose(member, exercise: Optional[Exercise]):
    """The reps, time, and distance a chain member names, or None when it names none of them
    (or the exercise is not one that tracks them). Naming any of the three is the whole choice:
    the member tracks exactly the ones filled in."""
    category = ((exercise.category if exercise else "") or "").lower()
    if category in ("note", "notes") or "circuit" in category or "question" in category:
        return None
    dose = {
        "reps": _blank_text(_member_attr(member, "reps")),
        "time": _member_seconds(member),
        "distance": _blank_text(_member_attr(member, "distance")),
    }
    if all(value is None for value in dose.values()):
        return None
    return dose


def _notes_with_dose(notes: str, sets: int, dose: dict) -> str:
    """Rewrite the tagged lines that say what a placed exercise tracks."""
    count = max(sets or 1, 1)
    lines = []
    flags = []
    for line in (notes or "").split("\n"):
        if line.startswith("Times:") or line.startswith("Distances:"):
            continue
        if line.startswith("Flags:"):
            flags = [
                flag for flag in line[len("Flags:"):].split(",")
                if flag and flag not in ("dose2", "trackTime", "trackDistance", "noTrackReps", "trackReps")
            ]
            continue
        if line.startswith("Props:"):
            props = [prop for prop in line[len("Props:"):].split(",") if prop and prop != "distance"]
            if props:
                lines.append("Props:" + ",".join(props))
            continue
        lines.append(line)
    if dose.get("time"):
        lines.append("Times:" + ",".join([dose["time"]] * count))
    if dose.get("distance"):
        lines.append("Distances:" + ",".join([dose["distance"]] * count))
    fresh = ["dose2"]
    if dose.get("time"):
        fresh.append("trackTime")
    if dose.get("distance"):
        fresh.append("trackDistance")
    if not dose.get("reps"):
        fresh.append("noTrackReps")
    lines.append("Flags:" + ",".join(fresh + flags))
    return "\n".join(line for line in lines if line)


def _replace_chain_members(db: Session, chain: ExerciseChain, members) -> None:
    db.query(ExerciseChainMember).filter(ExerciseChainMember.chain_id == chain.id).delete()
    for index, member in enumerate(members or []):
        exercise_id = _member_attr(member, "exercise_id")
        db.add(ExerciseChainMember(
            chain_id=chain.id,
            exercise_id=int(exercise_id),
            order_index=index,
            sets=_blank_int(_member_attr(member, "sets")),
            reps=_blank_text(_member_attr(member, "reps")),
            time=_member_seconds(member),
            distance=_blank_text(_member_attr(member, "distance")),
            notes=_blank_text(_member_attr(member, "notes")),
            per_side=bool(_member_attr(member, "per_side")),
        ))


def _chain_name_taken(db: Session, gym_id: Optional[int], name: str, ignore_id: Optional[int] = None) -> bool:
    query = db.query(ExerciseChain).filter(ExerciseChain.gym_id == gym_id, func.lower(ExerciseChain.name) == name.strip().lower())
    if ignore_id is not None:
        query = query.filter(ExerciseChain.id != ignore_id)
    return query.first() is not None


def present_chain(user: User, chain: ExerciseChain) -> ExerciseChain:
    """Say whether this coach may change the chain. A plain attribute, never a column."""
    chain.can_edit = library.can_edit_chain(user, chain)
    return chain


def list_chains(db: Session, user: User) -> List[ExerciseChain]:
    """The chains of this coach's gym. Other gyms' chains never show."""
    if not user.gym_id or not _staff_user(user):
        return []
    rows = db.query(ExerciseChain).filter(ExerciseChain.gym_id == user.gym_id).order_by(
        ExerciseChain.name.asc(), ExerciseChain.id.asc()
    ).all()
    return [present_chain(user, row) for row in rows]


def create_chain(db: Session, user: User, chain_in: ChainWrite) -> ExerciseChain:
    library.require_library_coach(user)
    name = (chain_in.name or "").strip()
    kind = canonical_chain_kind(chain_in.kind)
    if not name:
        raise HTTPException(status_code=400, detail="Name the chain")
    if not kind:
        raise HTTPException(status_code=400, detail="A chain is a warm-up, a circuit, or a cooldown")
    if _chain_name_taken(db, user.gym_id, name):
        raise HTTPException(status_code=400, detail="A chain with this name already exists")
    exercise_ids = _chain_member_ids(chain_in.members)
    _require_chain_exercises(db, user, exercise_ids)
    chain = ExerciseChain(name=name, kind=kind, gym_id=user.gym_id, created_by=user.id)
    db.add(chain)
    db.flush()
    _replace_chain_members(db, chain, chain_in.members)
    db.commit()
    db.refresh(chain)
    return present_chain(user, chain)


def _we_has_set_logs(db: Session, workout_exercise_id: int) -> bool:
    return db.query(SetLog.id).filter(SetLog.workout_exercise_id == workout_exercise_id).first() is not None


def _tagged_defaults(exercise: Exercise, sets: int) -> str:
    lines = []
    category = (exercise.category or "").lower()
    # Circuits and questionnaires keep distance as a property. Every other exercise
    # tracks any mix of reps, time, and distance, named in Flags.
    dosed = "circuit" not in category and "question" not in category
    if "circuit" in category:
        if exercise.default_stations:
            lines.append(exercise.default_stations)
        for line in (exercise.default_notes or "").split("\n"):
            if line:
                lines.append("Additional:" + line)
    elif exercise.default_notes:
        lines.append(exercise.default_notes)
    count = max(sets, 1)
    props = []
    flags = []

    def add(key, label, value):
        if value is None or str(value) == "":
            return False
        if key:
            props.append(key)
        lines.append(label + ":" + ",".join([str(value)] * count))
        return True

    add("rest", "Rests", exercise.default_rest or "")
    add("restRep", "RestReps", exercise.default_rest_rep or "")
    if dosed:
        timed = add("", "Times", exercise.default_time or "")
        ranged = add("", "Distances", exercise.default_distance or "")
        flags.append("dose2")
        if timed:
            flags.append("trackTime")
        if ranged:
            flags.append("trackDistance")
        if (timed or ranged) and not str(exercise.default_reps or "").strip():
            flags.append("noTrackReps")
    else:
        add("distance", "Distances", exercise.default_distance or "")
    add("tempo", "Tempos", exercise.default_tempo or "")
    add("velocity", "Velocities", exercise.default_velocity or "")
    add("power", "Powers", exercise.default_power or "")
    add("pct", "Pcts", exercise.default_pct or "")
    if exercise.intensity_kind and str(exercise.intensity_value or "") != "":
        props.append("intensity")
        lines.append("IntensityKind:" + exercise.intensity_kind)
        lines.append("Intensities:" + ",".join([str(exercise.intensity_value)] * count))
    if props:
        lines.append("Props:" + ",".join(props))
    if exercise.completion_only and "circuit" not in category:
        flags.append("completionOnly")
    if flags:
        lines.append("Flags:" + ",".join(flags))
    return "\n".join(lines)


def _placed_notes(exercise: Exercise, sets: int, member_notes, note_category: bool) -> str:
    chosen = _blank_text(member_notes)
    if note_category:
        return chosen if chosen is not None else (exercise.default_notes or "")
    if chosen is None:
        return _tagged_defaults(exercise, sets)
    saved = exercise.default_notes
    exercise.default_notes = chosen
    try:
        return _tagged_defaults(exercise, sets)
    finally:
        exercise.default_notes = saved


def _notes_flag(notes: str, flag: str, on: bool) -> str:
    """Set or clear one flag on the Flags: line of a placed exercise's notes."""
    out = []
    found = False
    for line in (notes or "").split("\n"):
        if line.startswith("Flags:"):
            found = True
            flags = [f for f in line[len("Flags:"):].split(",") if f and f != flag]
            if on:
                flags.append(flag)
            if flags:
                out.append("Flags:" + ",".join(flags))
            continue
        out.append(line)
    if on and not found:
        out.append("Flags:" + flag)
    return "\n".join(line for line in out if line)


def _new_chain_member(workout: Workout, exercise: Exercise, chain_id: int, instance: str, name: str, kind: str, index: int, member, letter: str) -> WorkoutExercise:
    category = (exercise.category or "").lower()
    note = category in ("note", "notes")
    member_sets = _blank_int(_member_attr(member, "sets"))
    member_reps = _blank_text(_member_attr(member, "reps"))
    if note:
        sets = 0
        reps = ""
    else:
        sets = member_sets if member_sets is not None else (exercise.default_sets if exercise.default_sets is not None else 1)
        if sets < 1:
            sets = 1
        reps = member_reps if member_reps is not None else (exercise.default_reps if exercise.default_reps is not None else "1")
    dose = _member_dose(member, exercise)
    if dose and dose["reps"] is None:
        reps = "1"
    loads = ""
    if not note and exercise.default_load:
        loads = ",".join([str(exercise.default_load)] * sets)
    rest_seconds = 0
    if not note and exercise.default_rest:
        digits = "".join(ch for ch in str(exercise.default_rest) if ch.isdigit())
        rest_seconds = int(digits or "0")
    target_reps = "" if note else ",".join([str(reps)] * max(sets, 1))[:50]
    placed_notes = (
        _notes_with_dose(_placed_notes(exercise, max(sets, 1), _member_attr(member, "notes"), note), sets, dose)
        if dose else _placed_notes(exercise, max(sets, 1), _member_attr(member, "notes"), note)
    )
    if _member_attr(member, "per_side") and not note:
        placed_notes = _notes_flag(placed_notes, "perSide", True)
    return WorkoutExercise(
        workout_id=workout.id,
        exercise_id=exercise.id,
        superset_group=letter or "",
        order_index=10 ** 6,
        prescription_text=((exercise.default_notes or "Note") if note else f"{sets} X {reps}")[:100],
        prescribed_sets=sets,
        target_reps=target_reps or ("" if note else "1"),
        target_weight=loads[:50],
        rest_seconds=rest_seconds,
        notes=placed_notes,
        is_ea=False,
        chain_id=chain_id,
        chain_instance=instance,
        chain_name=name,
        chain_kind=kind,
        chain_order=index,
        chain_coach_open=False,
        chain_athlete_open=False,
    )


def _apply_explicit_member_prescription(we: WorkoutExercise, exercise: Exercise, member) -> None:
    if exercise is None:
        return
    note = (exercise.category or "").lower() in ("note", "notes")
    member_sets = _blank_int(_member_attr(member, "sets"))
    member_reps = _blank_text(_member_attr(member, "reps"))
    member_notes = _blank_text(_member_attr(member, "notes"))
    if member_sets is not None and not note:
        sets = member_sets if member_sets >= 1 else 1
        we.prescribed_sets = sets
        if member_reps is None:
            first = ((we.target_reps or "10").split(",")[0] or "10")
            we.target_reps = ",".join([first] * sets)[:50]
    if member_reps is not None and not note:
        count = we.prescribed_sets or 1
        if count < 1:
            count = 1
        we.target_reps = ",".join([member_reps] * count)[:50]
    if member_notes is not None:
        we.notes = _placed_notes(exercise, max(we.prescribed_sets or 1, 1), member_notes, note)
    dose = _member_dose(member, exercise)
    if dose:
        we.notes = _notes_with_dose(we.notes or "", we.prescribed_sets or 1, dose)
    if not note:
        we.notes = _notes_flag(we.notes or "", "perSide", bool(_member_attr(member, "per_side")))
    if not note:
        rep = ((we.target_reps or "").split(",")[0] or "")
        we.prescription_text = f"{we.prescribed_sets} X {rep}"[:100]


def _ordered_workout_exercises(workout: Workout) -> List[WorkoutExercise]:
    return sorted(list(workout.exercises or []), key=lambda row: ((row.order_index or 0), row.id or 0))


def _rewrite_chain_instance(db: Session, workout: Workout, chain_id: int, instance: str, name: str, kind: str, members, exercises: dict) -> None:
    before = [we for we in _ordered_workout_exercises(workout) if we not in db.deleted]
    rows = [
        we for we in before
        if we.chain_id == chain_id and (we.chain_instance or "") == (instance or "")
    ]
    if not rows:
        return
    before_ids = []
    for we in before:
        if we.chain_id == chain_id and (we.chain_instance or "") == (instance or ""):
            break
        before_ids.append(we.id)
    used = set()
    kept = []
    block_letter = ""
    for we in rows:
        if (we.superset_group or "").strip():
            block_letter = (we.superset_group or "").strip()
            break
    for index, member in enumerate(members or []):
        exercise_id = int(_member_attr(member, "exercise_id"))
        match = next((we for we in rows if we.id not in used and we.exercise_id == exercise_id), None)
        if match is not None:
            used.add(match.id)
            match.chain_id = chain_id
            match.chain_instance = instance or ""
            match.chain_name = name
            match.chain_kind = kind
            match.chain_order = index
            _apply_explicit_member_prescription(match, exercises.get(exercise_id) or match.exercise, member)
            kept.append(match)
            continue
        exercise = exercises.get(exercise_id)
        if exercise is None:
            continue
        created = _new_chain_member(workout, exercise, chain_id, instance or "", name, kind, index, member, block_letter)
        db.add(created)
        db.flush()
        kept.append(created)
    detached = []
    for we in rows:
        if we.id in used:
            continue
        if _we_has_set_logs(db, we.id):
            we.chain_id = None
            we.chain_instance = ""
            we.chain_name = ""
            we.chain_kind = ""
            we.chain_order = 0
            detached.append(we)
        else:
            db.delete(we)
    db.flush()
    block = kept + detached
    block_ids = {we.id for we in block}
    before_set = set(before_ids)
    others = [
        we for we in _ordered_workout_exercises(workout)
        if we not in db.deleted and we.id not in block_ids
    ]
    insert_at = sum(1 for we in others if we.id in before_set)
    sequence = others[:insert_at] + block + others[insert_at:]
    for index, we in enumerate(sequence):
        we.order_index = index


def _apply_chain_to_workout(db: Session, workout: Workout, chain_id: int, name: str, kind: str, members, exercises: dict) -> bool:
    instances = []
    seen = set()
    for we in _ordered_workout_exercises(workout):
        if we.chain_id != chain_id or we in db.deleted:
            continue
        key = we.chain_instance or ""
        if key in seen:
            continue
        seen.add(key)
        instances.append(key)
    if not instances:
        return False
    for instance in instances:
        _rewrite_chain_instance(db, workout, chain_id, instance, name, kind, members, exercises)
    return True


def _workouts_for_chain_scope(db: Session, gym_id: int, chain_id: int, scope: str, workout_id: Optional[int]) -> List[Workout]:
    """The days a chain edit rewrites. Never a day in another gym."""
    if scope == "one":
        workout = db.query(Workout).filter(Workout.id == workout_id, Workout.gym_id == gym_id).first() if workout_id else None
        if workout is None:
            raise HTTPException(status_code=400, detail="Choose the day this edit applies to")
        return [workout]
    ids = [
        row[0]
        for row in db.query(WorkoutExercise.workout_id).filter(WorkoutExercise.chain_id == chain_id).distinct().all()
    ]
    workouts = db.query(Workout).filter(Workout.id.in_(ids or [-1]), Workout.gym_id == gym_id).all() if ids else []
    if scope == "everywhere":
        return workouts
    today = eastern_today_iso()
    return [workout for workout in workouts if (workout.calendar_date or "") >= today]


def edit_chain(db: Session, user: User, chain_id: int, req: ChainEditRequest) -> dict:
    """Change a chain, on one day, on future days, or everywhere in this gym. Any coach in the gym
    may change it on one day; the template belongs to the coach who made it and the gym's admins."""
    library.require_library_coach(user)
    chain = library.chain_in_gym(user, db.query(ExerciseChain).filter(ExerciseChain.id == chain_id).first())
    scope = (req.scope or "").strip().lower()
    source = (req.source or "").strip().lower()
    if scope not in ("one", "future", "everywhere"):
        raise HTTPException(status_code=400, detail="Choose only this one, future workouts, or change everywhere")
    if source not in ("library", "day"):
        raise HTTPException(status_code=400, detail="Edit a chain from the library or from a day")
    name = (req.name or "").strip()
    kind = canonical_chain_kind(req.kind)
    if not name:
        raise HTTPException(status_code=400, detail="Name the chain")
    if not kind:
        raise HTTPException(status_code=400, detail="A chain is a warm-up, a circuit, or a cooldown")
    if not (source == "day" and scope == "one"):
        library.require_chain_edit(user, chain)
    if _chain_name_taken(db, user.gym_id, name, ignore_id=chain.id):
        raise HTTPException(status_code=400, detail="A chain with this name already exists")
    exercise_ids = _chain_member_ids(req.members)
    found = _require_chain_exercises(db, user, exercise_ids)
    # Members a day gains take this coach's defaults, as they would placing the chain in Build.
    exercises = {row.id: row for row in library.resolve_for(db, user, list(found.values()))}
    update_template = source == "library" or scope == "everywhere"
    if update_template:
        chain.name = name
        chain.kind = kind
        _replace_chain_members(db, chain, req.members)
        db.flush()
    if source == "library" and scope == "one":
        workouts = []
    else:
        workouts = _workouts_for_chain_scope(db, user.gym_id, chain.id, "one" if scope == "one" else scope, req.workout_id)
    updated = []
    for workout in workouts:
        if _apply_chain_to_workout(db, workout, chain.id, name, kind, req.members, exercises):
            updated.append(workout.id)
    if source == "day" and scope == "one" and not updated:
        raise HTTPException(status_code=400, detail="That day does not use this chain")
    db.commit()
    chain = db.query(ExerciseChain).filter(ExerciseChain.id == chain_id).first()
    return {"chain": present_chain(user, chain), "updated_workout_ids": updated}


def set_chain_fold(db: Session, workout_id: int, instance: str, audience: str, expanded: bool):
    workout = db.query(Workout).filter(Workout.id == workout_id).first()
    if not workout:
        return None
    key = (instance or "").strip()
    if not key:
        return None
    field = "chain_athlete_open" if audience == "athlete" else "chain_coach_open"
    found = False
    for we in list(workout.exercises or []):
        if (we.chain_instance or "") != key:
            continue
        setattr(we, field, bool(expanded))
        found = True
    if not found:
        return None
    db.commit()
    db.refresh(workout)
    workout.exercise_count = len(workout.exercises)
    return workout


# Workout Queries
def get_workouts(db: Session, skip: int = 0, limit: int = 500, program: Optional[str] = None):
    query = db.query(Workout)
    if program and program != "All":
        query = query.filter(Workout.program_name == program)
    workouts = query.order_by(Workout.id.asc()).offset(skip).limit(limit).all()
    # attach exercise count
    for w in workouts:
        w.exercise_count = len(w.exercises)
    return workouts

def get_workout(db: Session, workout_id: int):
    w = db.query(Workout).options(workout_detail_loads()).filter(Workout.id == workout_id).first()
    if w:
        w.exercise_count = len(w.exercises)
    return w

def _payload_get(item, name, default=None):
    if isinstance(item, dict):
        return item.get(name, default)
    return getattr(item, name, default)


def _workout_exercise_values(item, idx: int) -> dict:
    p_sets = _payload_get(item, "prescribed_sets", 3)
    t_reps = _payload_get(item, "target_reps", "10")
    presc = _payload_get(item, "prescription_text", "") or ""
    if not presc:
        presc = f"{p_sets} X {str(t_reps).upper()}"
    chain_id = _payload_get(item, "chain_id", None)
    chain_order = _payload_get(item, "chain_order", 0)
    chain_instance = _payload_get(item, "chain_instance", "") or ""
    raw_group = _payload_get(item, "superset_group", None)
    if raw_group is None:
        superset = "A"
    else:
        superset = str(raw_group)
    if not chain_instance and not superset:
        superset = "A"
    return {
        "exercise_id": _payload_get(item, "exercise_id"),
        "superset_group": superset,
        "order_index": idx,
        "prescription_text": presc,
        "prescribed_sets": 3 if p_sets is None else p_sets,
        "target_reps": str(t_reps if t_reps is not None else "10"),
        # A load left blank stays blank; reading it back as "0" showed a 0 load on every one-set lift.
        "target_weight": "0" if _payload_get(item, "target_weight", None) is None else str(_payload_get(item, "target_weight")),
        "rest_seconds": _payload_get(item, "rest_seconds", 0) or 0,
        "notes": _payload_get(item, "notes", "") or "",
        "is_ea": bool(_payload_get(item, "is_ea", False)),
        "chain_id": chain_id or None,
        "chain_instance": chain_instance,
        "chain_name": _payload_get(item, "chain_name", "") or "",
        "chain_kind": _payload_get(item, "chain_kind", "") or "",
        "chain_order": 0 if chain_order is None else chain_order,
        "chain_coach_open": bool(_payload_get(item, "chain_coach_open", False)),
        "chain_athlete_open": bool(_payload_get(item, "chain_athlete_open", False)),
    }


def _clone_workout_exercise(src: WorkoutExercise, workout_id: int, **overrides) -> WorkoutExercise:
    values = {
        "workout_id": workout_id,
        "exercise_id": src.exercise_id,
        "superset_group": src.superset_group,
        "order_index": src.order_index,
        "prescription_text": src.prescription_text,
        "prescribed_sets": src.prescribed_sets,
        "target_reps": src.target_reps,
        "target_weight": src.target_weight,
        "rest_seconds": src.rest_seconds,
        "notes": src.notes,
        "is_ea": src.is_ea,
        "chain_id": src.chain_id,
        "chain_instance": src.chain_instance or "",
        "chain_name": src.chain_name or "",
        "chain_kind": src.chain_kind or "",
        "chain_order": src.chain_order or 0,
        "chain_coach_open": bool(src.chain_coach_open),
        "chain_athlete_open": bool(src.chain_athlete_open),
    }
    values.update(overrides)
    return WorkoutExercise(**values)


def create_workout(db: Session, workout_in: WorkoutCreate):
    cal_date, dow = parse_calendar_date(workout_in.calendar_date or workout_in.scheduled_date)
    wk_num = workout_in.week_number if workout_in.week_number is not None else extract_week_number(workout_in.title, workout_in.program_name or "")
    workout = Workout(
        title=workout_in.title,
        program_name=workout_in.program_name or "Custom",
        scheduled_date=workout_in.scheduled_date or "",
        calendar_date=cal_date,
        week_number=wk_num,
        day_of_week=workout_in.day_of_week or dow,
        description=workout_in.description or ""
    )
    db.add(workout)
    db.flush()

    for idx, item in enumerate(workout_in.exercises or []):
        values = _workout_exercise_values(item, idx)
        given_order = _payload_get(item, "order_index", None)
        if given_order is not None:
            values["order_index"] = given_order
        db.add(WorkoutExercise(workout_id=workout.id, **values))

    db.commit()
    db.refresh(workout)
    return workout

def _replace_workout_exercises(db: Session, workout: Workout, exercises_data) -> None:
    """Replace a day's exercises. Rows the client still names by id are updated in place so their SetLog rows stay."""
    existing = {we.id: we for we in list(workout.exercises or [])}
    named = False
    for item in exercises_data:
        item_id = _payload_get(item, "id", None)
        if item_id and item_id in existing:
            named = True
            break
    if not named:
        db.query(WorkoutExercise).filter(WorkoutExercise.workout_id == workout.id).delete()
        for idx, item in enumerate(exercises_data):
            db.add(WorkoutExercise(workout_id=workout.id, **_workout_exercise_values(item, idx)))
        return

    seen = set()
    for idx, item in enumerate(exercises_data):
        item_id = _payload_get(item, "id", None)
        we = existing.get(item_id) if item_id else None
        values = _workout_exercise_values(item, idx)
        if we is None or we.id in seen:
            db.add(WorkoutExercise(workout_id=workout.id, **values))
            continue
        seen.add(we.id)
        for field, val in values.items():
            setattr(we, field, val)
    for we in list(existing.values()):
        if we.id in seen:
            continue
        db.delete(we)


def update_workout(db: Session, workout_id: int, workout_in: WorkoutUpdate):
    w = db.query(Workout).filter(Workout.id == workout_id).first()
    if not w:
        return None
    
    update_data = workout_in.model_dump(exclude_unset=True)
    exercises_data = update_data.pop("exercises", None)

    if "calendar_date" in update_data and update_data["calendar_date"]:
        cal_date, dow = parse_calendar_date(update_data["calendar_date"])
        w.calendar_date = cal_date
        if "day_of_week" not in update_data:
            w.day_of_week = dow

    for field, val in update_data.items():
        setattr(w, field, val)

    trained = recurring.is_training(w)
    if exercises_data is not None:
        _replace_workout_exercises(db, w, exercises_data)

    db.commit()
    db.refresh(w)
    if not trained and recurring.is_training(w):
        for row in w.assignments:
            recurring.fill_day(db, row.calendar_id, row.scheduled_date, w, became_workout=True)
        db.refresh(w)
    w.exercise_count = len(w.exercises)
    sync_group_day_to_members(db, w)
    db.refresh(w)
    w.exercise_count = len(w.exercises)
    return w

def add_workout_to_day(db: Session, req: AddWorkoutToDayRequest, viewer: User) -> Optional[Workout]:
    src_w = db.query(Workout).filter(Workout.id == req.workout_id).first()
    if not src_w:
        return None
    
    if req.duplicate_as_new:
        new_title = f"{req.day_of_week} - {src_w.title}"
        new_w = Workout(
            title=new_title,
            program_name=req.program_name,
            week_number=req.week_number,
            day_of_week=req.day_of_week,
            calendar_date=req.calendar_date or src_w.calendar_date,
            scheduled_date=src_w.scheduled_date,
            description=src_w.description,
            gym_id=viewer.gym_id,
            created_by_coach_id=viewer.id,
        )
        db.add(new_w)
        db.flush()

        for src_we in src_w.exercises:
            db.add(_clone_workout_exercise(src_we, new_w.id))
        db.commit()
        db.refresh(new_w)
        new_w.exercise_count = len(new_w.exercises)
        return new_w
    else:
        src_w.program_name = req.program_name
        src_w.week_number = req.week_number
        src_w.day_of_week = req.day_of_week
        if req.calendar_date:
            src_w.calendar_date = req.calendar_date
        db.commit()
        db.refresh(src_w)
        src_w.exercise_count = len(src_w.exercises)
        return src_w

def save_program_template(db: Session, req: SaveProgramTemplateRequest, viewer: User) -> List[Workout]:
    in_gym = Workout.gym_id == viewer.gym_id if viewer.gym_id else Workout.gym_id.is_(None)
    src_workouts = db.query(Workout).filter(
        in_gym,
        Workout.program_name == req.source_program,
        Workout.week_number == req.source_week_number
    ).all()

    if not src_workouts:
        src_workouts = db.query(Workout).filter(in_gym, Workout.program_name == req.source_program).all()

    created = []
    for src_w in src_workouts:
        new_w = Workout(
            title=src_w.title,
            program_name=req.new_program_name,
            week_number=1,
            day_of_week=src_w.day_of_week,
            calendar_date="",
            scheduled_date=src_w.scheduled_date,
            description=src_w.description,
            gym_id=viewer.gym_id,
            created_by_coach_id=viewer.id,
        )
        db.add(new_w)
        db.flush()
        for src_we in src_w.exercises:
            db.add(_clone_workout_exercise(src_we, new_w.id))
        created.append(new_w)
    db.commit()
    return created

def delete_workout(db: Session, workout_id: int):
    w = db.query(Workout).filter(Workout.id == workout_id).first()
    if not w:
        return False
    db.delete(w)
    db.commit()
    return True

# Session & Set Logging
def _note_values(notes: str, label: str) -> List[str]:
    prefix = label + ":"
    for line in (notes or "").split("\n"):
        if line.startswith(prefix):
            return line[len(prefix):].split(",")
    return []


def _nth_float(parts, index: int, default: float) -> float:
    if isinstance(parts, str):
        parts = [piece.strip() for piece in parts.split(",")] if parts else []
    piece = ""
    if index < len(parts) and str(parts[index]).strip() != "":
        piece = str(parts[index]).strip()
    elif parts and str(parts[0]).strip() != "":
        piece = str(parts[0]).strip()
    else:
        return default
    digits = "".join(ch for ch in piece if ch.isdigit() or ch == ".")
    if not digits:
        return default
    try:
        return float(digits)
    except ValueError:
        return default


def _set_rest_seconds(we, index: int) -> int:
    rests = _note_values(we.notes or "", "Rests")
    if not any(str(value).strip() for value in rests) and we.rest_seconds:
        rests = [str(we.rest_seconds)]
    return int(_nth_float(rests, index, 0))


def _set_details(we, index: int) -> str:
    extra = {}
    for key, label in (
        ("tempo", "Tempos"),
        ("velocity", "Velocities"),
        ("power", "Powers"),
        ("pct", "Pcts"),
        ("restRep", "RestReps"),
        ("distance", "Distances"),
        ("time", "Times"),
        ("intensity", "Intensities"),
    ):
        values = _note_values(we.notes or "", label)
        if not any(str(value).strip() for value in values):
            continue
        chosen = values[index] if index < len(values) else values[0]
        extra[key] = str(chosen).strip()
    kind = _note_values(we.notes or "", "IntensityKind")
    if kind and str(kind[0]).strip():
        extra["intensityKind"] = str(kind[0]).strip()
    return json.dumps(extra) if extra else ""


def latest_session(db: Session, workout_id: int, user_id: int) -> Optional[WorkoutSession]:
    """What one athlete has logged on a workout, if they have opened it. Starts nothing."""
    return db.query(WorkoutSession).options(
        selectinload(WorkoutSession.set_logs),
        selectinload(WorkoutSession.workout).options(workout_detail_loads()),
    ).filter(
        WorkoutSession.workout_id == workout_id, WorkoutSession.user_id == user_id,
    ).order_by(WorkoutSession.completed.asc(), desc(WorkoutSession.start_time)).first()


def get_or_create_active_session(db: Session, workout_id: int, user_id: Optional[int] = None):
    # Find uncompleted session for this workout and user
    query = db.query(WorkoutSession).filter(
        WorkoutSession.workout_id == workout_id,
        WorkoutSession.completed == False
    )
    if user_id is not None:
        query = query.filter(WorkoutSession.user_id == user_id)
    # The response carries the set logs and the whole workout. Load them through the session:
    # a workout held only in a local would be dropped from the identity map before the
    # response is built, and then read again one exercise at a time.
    loads = (selectinload(WorkoutSession.set_logs), selectinload(WorkoutSession.workout).options(workout_detail_loads()))
    session = query.options(*loads).order_by(desc(WorkoutSession.start_time)).first()

    workout = session.workout if session else db.query(Workout).options(workout_detail_loads()).filter(Workout.id == workout_id).first()
    if not workout:
        return None

    if not session:
        started = datetime.utcnow()
        session = WorkoutSession(
            workout_id=workout_id,
            user_id=user_id,
            start_time=started,
            completed=False
        )
        db.add(session)
        db.flush()

        # Prescription stays on the workout exercise. Seeded rows stay at 0 so
        # opening a session does not count as lifted weight on the leaderboard.
        for we in workout.exercises:
            count = we.prescribed_sets if we.prescribed_sets is not None else 1
            if count <= 0:
                continue
            for s_num in range(1, count + 1):
                index = s_num - 1
                set_log = SetLog(
                    session_id=session.id,
                    workout_exercise_id=we.id,
                    set_number=s_num,
                    weight=0.0,
                    reps=0.0,
                    rest_seconds=_set_rest_seconds(we, index),
                    details=_set_details(we, index),
                    completed=False,
                    logged_at=started,
                )
                db.add(set_log)
        db.commit()
        session = db.query(WorkoutSession).options(*loads).filter(WorkoutSession.id == session.id).first()

    return session

def log_or_update_set(
    db: Session,
    session_id: int,
    workout_exercise_id: int,
    set_number: int,
    weight: float,
    reps: float,
    completed: bool,
    rest_seconds: Optional[int] = None,
    details: Optional[str] = None,
):
    set_log = db.query(SetLog).filter(
        SetLog.session_id == session_id,
        SetLog.workout_exercise_id == workout_exercise_id,
        SetLog.set_number == set_number
    ).first()

    if set_log:
        set_log.weight = weight
        set_log.reps = reps
        set_log.completed = completed
        if rest_seconds is not None:
            set_log.rest_seconds = rest_seconds
        if details is not None:
            set_log.details = details
        set_log.logged_at = datetime.utcnow()
    else:
        set_log = SetLog(
            session_id=session_id,
            workout_exercise_id=workout_exercise_id,
            set_number=set_number,
            weight=weight,
            reps=reps,
            rest_seconds=rest_seconds or 0,
            details=details or "",
            completed=completed,
            logged_at=datetime.utcnow()
        )
        db.add(set_log)

    db.commit()
    db.refresh(set_log)
    return set_log

def get_session_details(db: Session, session_id: int):
    return db.query(WorkoutSession).filter(WorkoutSession.id == session_id).first()

def get_recent_sessions(db: Session, viewer: User, limit: int = 20):
    ids = [u.id for u in access.visible_users(db, viewer)]
    return db.query(WorkoutSession).filter(WorkoutSession.user_id.in_(ids)).order_by(desc(WorkoutSession.start_time)).limit(limit).all()

def complete_session(db: Session, session_id: int, notes: str = ""):
    session = db.query(WorkoutSession).filter(WorkoutSession.id == session_id).first()
    if session:
        session.completed = True
        session.end_time = datetime.utcnow()
        if notes:
            session.notes = notes
        db.commit()
        db.refresh(session)
    return session

# Personal Records
def get_personal_records(db: Session, user_id: Optional[int] = None, include_global: bool = True, viewer: Optional[User] = None):
    query = db.query(PersonalRecord)
    if viewer is not None and viewer.gym_id:
        gym_user_ids = [
            u.id for u in db.query(User).filter(User.gym_id == viewer.gym_id).all()
        ]
        if user_id is not None:
            query = query.filter(PersonalRecord.user_id == user_id)
        else:
            query = query.filter(PersonalRecord.user_id.in_(gym_user_ids or [-1]))
    elif user_id is not None:
        if include_global:
            query = query.filter(or_(PersonalRecord.user_id == user_id, PersonalRecord.user_id.is_(None)))
        else:
            query = query.filter(PersonalRecord.user_id == user_id)
    return query.order_by(desc(PersonalRecord.weight)).all()

def add_personal_record(db: Session, record_in: PersonalRecordCreate):
    pr = PersonalRecord(
        exercise_id=record_in.exercise_id,
        user_id=record_in.user_id,
        weight=record_in.weight,
        reps=record_in.reps or 1,
        notes=record_in.notes or "",
        date=datetime.utcnow()
    )
    db.add(pr)
    db.commit()
    db.refresh(pr)
    return pr

def update_personal_record(db: Session, record_id: int, record_in):
    pr = db.query(PersonalRecord).filter(PersonalRecord.id == record_id).first()
    if not pr:
        return None
    for field, val in record_in.model_dump(exclude_unset=True).items():
        setattr(pr, field, val)
    db.commit()
    db.refresh(pr)
    return pr

def delete_personal_record(db: Session, record_id: int) -> bool:
    pr = db.query(PersonalRecord).filter(PersonalRecord.id == record_id).first()
    if not pr:
        return False
    db.delete(pr)
    db.commit()
    return True

# Week Planner, Bulk Copy & Calendar Queries
def copy_week(db: Session, req: CopyWeekRequest, viewer: User) -> List[Workout]:
    # Only the viewer's own gym's workouts are copied, and the copies belong to that gym.
    in_gym = Workout.gym_id == viewer.gym_id if viewer.gym_id else Workout.gym_id.is_(None)
    source_workouts = db.query(Workout).filter(
        in_gym,
        Workout.program_name == req.source_program,
        Workout.week_number == req.source_week_number
    ).order_by(Workout.id.asc()).all()

    if not source_workouts:
        # Fallback to all workouts in that program
        source_workouts = db.query(Workout).filter(
            in_gym,
            Workout.program_name == req.source_program
        ).order_by(Workout.id.asc()).all()

    if not source_workouts:
        return []

    target_program = req.target_program or req.source_program
    try:
        base_date = datetime.strptime(req.target_start_date, "%Y-%m-%d")
    except Exception:
        base_date = datetime.utcnow()

    DAY_OFFSETS = {
        "Monday": 0, "Tuesday": 1, "Wednesday": 2, "Thursday": 3,
        "Friday": 4, "Saturday": 5, "Sunday": 6
    }

    created_workouts = []
    repeat_count = max(1, req.repeat_weeks or 1)

    for w_offset in range(repeat_count):
        curr_target_week = (req.target_week_number or 2) + w_offset

        for src_w in source_workouts:
            dow = src_w.day_of_week or "Monday"
            day_add = DAY_OFFSETS.get(dow, 0)
            target_dt = base_date + timedelta(days=(w_offset * 7) + day_add)
            target_iso = target_dt.strftime("%Y-%m-%d")
            target_display = target_dt.strftime("%A - %b. %d, %Y").upper()

            # Clean friendly title
            d_num_match = re.search(r'Day\s*(\d+)', src_w.title, re.IGNORECASE)
            d_prefix = f"Day {d_num_match.group(1)} - " if d_num_match else ""
            new_title = f"{d_prefix}Week {curr_target_week} ({dow} - {target_dt.strftime('%b. %d, %Y')})"

            new_w = Workout(
                title=new_title,
                program_name=target_program,
                week_number=curr_target_week,
                day_of_week=dow,
                calendar_date=target_iso,
                scheduled_date=target_display,
                description=src_w.description,
                gym_id=viewer.gym_id,
                created_by_coach_id=viewer.id,
            )
            db.add(new_w)
            db.flush()

            for src_we in src_w.exercises:
                # Apply weight progression if requested
                new_wt = src_we.target_weight
                if req.weight_progression_lbs and req.weight_progression_lbs != 0:
                    try:
                        wt_val = float(src_we.target_weight)
                        if wt_val > 0:
                            new_wt = str(round(wt_val + (req.weight_progression_lbs * (w_offset + 1))))
                    except Exception:
                        pass

                db.add(_clone_workout_exercise(src_we, new_w.id, target_weight=new_wt))

            new_w.exercise_count = len(src_w.exercises)
            created_workouts.append(new_w)

    db.commit()
    for w in created_workouts:
        db.refresh(w)
    return created_workouts

def reschedule_workout(db: Session, workout_id: int, new_calendar_date: str) -> Optional[Workout]:
    w = db.query(Workout).filter(Workout.id == workout_id).first()
    if not w:
        return None
    try:
        dt = datetime.strptime(new_calendar_date, "%Y-%m-%d")
        w.calendar_date = new_calendar_date
        w.day_of_week = dt.strftime("%A")
        w.scheduled_date = dt.strftime("%A - %b. %d, %Y").upper()
    except Exception:
        w.calendar_date = new_calendar_date
    db.commit()
    db.refresh(w)
    w.exercise_count = len(w.exercises)
    return w

def get_calendar_workouts(db: Session, start_date: str, end_date: str, user_id: Optional[int] = None, gym_id: Optional[int] = None):
    user = db.query(User).filter(User.id == user_id).first() if user_id else None
    has_assignments = db.query(WorkoutAssignment).count() > 0

    if user and user.role == "student" and has_assignments:
        # Student view: strictly show workouts assigned to them or their groups
        u_group_ids = [g.id for g in user.groups]
        who = [_athlete_rows_clause(user)]
        if u_group_ids:
            who.append(WorkoutAssignment.group_id.in_(u_group_ids))
        assign_query = db.query(WorkoutAssignment).filter(
            WorkoutAssignment.scheduled_date >= start_date,
            WorkoutAssignment.scheduled_date <= end_date,
            or_(*who)
        ).order_by(WorkoutAssignment.scheduled_date.asc())
        assignments = assign_query.all()
        moved_off = rescheduled_away_dates(db, user.id)
        assignments = [
            a for a in assignments
            if not (a.group_id and not a.user_id and a.scheduled_date in moved_off)
        ]

        calendar_map = {}
        for a in assignments:
            if not a.workout:
                continue
            d = a.scheduled_date
            if d not in calendar_map:
                calendar_map[d] = []
            if not any(item["id"] == a.workout.id for item in calendar_map[d]):
                session_query = db.query(WorkoutSession).filter(
                    WorkoutSession.workout_id == a.workout.id,
                    WorkoutSession.completed == True,
                    WorkoutSession.user_id == user.id
                )
                calendar_map[d].append({
                    "id": a.workout.id,
                    "title": a.workout.title,
                    "program_name": a.workout.program_name,
                    "exercise_count": len(a.workout.exercises),
                    "is_completed": session_query.first() is not None
                })
        return [{"date": d, "workouts": w_list} for d, w_list in sorted(calendar_map.items())]

    # Coach or unassigned athlete view
    workouts = db.query(Workout).filter(
        Workout.gym_id == gym_id,
        Workout.calendar_date >= start_date,
        Workout.calendar_date <= end_date
    ).order_by(Workout.calendar_date.asc(), Workout.id.asc()).all()

    assign_query = db.query(WorkoutAssignment).filter(
        WorkoutAssignment.scheduled_date >= start_date,
        WorkoutAssignment.scheduled_date <= end_date
    )
    assignments = [a for a in assign_query.all() if a.workout and a.workout.gym_id == gym_id]
    assigned_by_date = {}
    for a in assignments:
        d = a.scheduled_date
        if d not in assigned_by_date:
            assigned_by_date[d] = []
        if a.workout:
            assigned_by_date[d].append(a.workout)

    calendar_map = {}
    for w in workouts:
        d = w.calendar_date
        if not d:
            continue
        if d not in calendar_map:
            calendar_map[d] = []

        session_query = db.query(WorkoutSession).filter(
            WorkoutSession.workout_id == w.id,
            WorkoutSession.completed == True
        )
        if user_id:
            session_query = session_query.filter(WorkoutSession.user_id == user_id)
        is_completed = session_query.first() is not None

        calendar_map[d].append({
            "id": w.id,
            "title": w.title,
            "program_name": w.program_name,
            "exercise_count": len(w.exercises),
            "is_completed": is_completed
        })

    # Merge any assigned workouts that might not have calendar_date matching
    for d, w_list in assigned_by_date.items():
        if d not in calendar_map:
            calendar_map[d] = []
        for w in w_list:
            if not any(item["id"] == w.id for item in calendar_map[d]):
                session_query = db.query(WorkoutSession).filter(
                    WorkoutSession.workout_id == w.id,
                    WorkoutSession.completed == True
                )
                if user_id:
                    session_query = session_query.filter(WorkoutSession.user_id == user_id)
                calendar_map[d].append({
                    "id": w.id,
                    "title": w.title,
                    "program_name": w.program_name,
                    "exercise_count": len(w.exercises),
                    "is_completed": session_query.first() is not None
                })

    return [{"date": d, "workouts": w_list} for d, w_list in sorted(calendar_map.items())]

def get_programs_and_weeks(db: Session, gym_id: Optional[int]):
    rows = db.query(Workout.program_name, Workout.week_number).filter(Workout.gym_id == gym_id).distinct().all()
    programs = {}
    for prog, wk in rows:
        prog_name = prog or "General"
        if prog_name not in programs:
            programs[prog_name] = set()
        programs[prog_name].add(wk or 1)
    
    return [
        {"program": p, "weeks": sorted(list(weeks))}
        for p, weeks in sorted(programs.items())
    ]

# -------------------------------------------------------------
# USER & COACHING CRUD
# -------------------------------------------------------------
def get_users(db: Session, role: Optional[str] = None, viewer: Optional[User] = None):
    return access.visible_users(db, viewer, role=role)

def get_user(db: Session, user_id: int):
    return db.query(User).filter(User.id == user_id).first()

def create_user(db: Session, user_in: UserCreate):
    role = user_in.role or "student"
    user = User(
        name=user_in.name,
        email=user_in.email,
        role=role,
        title=user_in.title or ("Head Coach" if role == "coach" else "Athlete"),
        avatar_color=user_in.avatar_color or "#0ea5e9",
        status_badge=user_in.status_badge or "Active",
        position_tag=user_in.position_tag or "Athlete",
        load_unit="lbs" if str(getattr(user_in, "load_unit", "") or "").lower() == "lbs" else "kg",
        distance_unit=normalize_distance_unit(getattr(user_in, "distance_unit", None)),
    )
    access.apply_role_flags(user, role)
    db.add(user)
    db.commit()
    db.refresh(user)
    return user

def update_user(db: Session, user_id: int, user_in: UserUpdate):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        return None
    for field, val in user_in.model_dump(exclude_unset=True).items():
        if field == "calendar_id" and val is not None:
            calendar = get_calendar(db, val)
            if not calendar or (user.gym_id and calendar.gym_id != user.gym_id):
                raise HTTPException(status_code=400, detail="That calendar is not in this gym.")
        if field == "load_unit":
            val = "lbs" if str(val or "").lower() == "lbs" else "kg"
        if field == "distance_unit":
            val = normalize_distance_unit(val)
        setattr(user, field, val)
    db.commit()
    db.refresh(user)
    return user

def last_admin_block(db: Session, user: User) -> Optional[str]:
    """A gym with people in it must keep an admin."""
    if not user.gym_id or not access.is_admin(user):
        return None
    others = db.query(User).filter(User.gym_id == user.gym_id, User.id != user.id).all()
    if others and not any(access.is_admin(person) for person in others):
        return "You are the only admin of your gym. Make someone else an admin first, then delete your account."
    return None

def delete_supabase_login(uid: Optional[str]) -> None:
    """Remove the Google or emailed-link login that went with a deleted account. The account itself
    is already gone, so a failure here is only logged."""
    if not uid or not settings.SUPABASE_URL or not settings.SUPABASE_SERVICE_ROLE_KEY:
        return
    key = settings.SUPABASE_SERVICE_ROLE_KEY
    try:
        with httpx.Client(timeout=10.0) as client:
            res = client.delete(f"{settings.SUPABASE_URL}/auth/v1/admin/users/{uid}",
                                headers={"apikey": key, "Authorization": f"Bearer {key}"})
        if res.status_code not in (200, 204, 404):
            logger.warning(f"Supabase login was not deleted ({res.status_code})")
    except httpx.HTTPError as exc:
        logger.warning(f"Supabase login was not deleted: {exc}")

def delete_user(db: Session, user_id: int):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        return "missing"
    block = access.coach_removal_block(db, user)
    if block:
        return block
    # The calendar stays: athletes and calendars are separate, so removing a person never removes programming.
    user.calendar_id = None
    health_data.erase(db, user.id, commit=False)
    db.query(LinkedSignIn).filter(LinkedSignIn.user_id == user.id).delete(synchronize_session=False)
    db.delete(user)
    db.commit()
    return "deleted"

# Groups & Rosters
def get_groups(db: Session, viewer: Optional[User] = None):
    groups = access.visible_teams(db, viewer)
    for g in groups:
        g.member_count = len(g.members)
    return groups

def get_group(db: Session, group_id: int):
    g = db.query(Group).filter(Group.id == group_id).first()
    if g:
        g.member_count = len(g.members)
    return g

def create_group(db: Session, group_in: GroupCreate):
    group = Group(
        name=group_in.name,
        description=group_in.description or "",
        color=group_in.color or "#3b82f6",
        coach_id=group_in.coach_id
    )
    db.add(group)
    db.commit()
    db.refresh(group)
    group.member_count = 0
    return group

def update_group(db: Session, group_id: int, group_in: GroupUpdate):
    group = db.query(Group).filter(Group.id == group_id).first()
    if not group:
        return None
    for field, val in group_in.model_dump(exclude_unset=True).items():
        setattr(group, field, val)
    db.commit()
    db.refresh(group)
    group.member_count = len(group.members)
    return group

def delete_group(db: Session, group_id: int):
    group = db.query(Group).filter(Group.id == group_id).first()
    if not group:
        return "missing"
    athletes = db.query(User).filter(User.team_id == group.id).count()
    if athletes or group.members:
        return "This team still has athletes. Remove them or move them to another coach before deleting the team."
    db.delete(group)
    db.commit()
    return "deleted"

def place_athlete_on_team(db: Session, user: User, group: Group, allow_move: bool = False, commit: bool = True) -> User:
    """An athlete belongs to exactly one team, and that team belongs to one coach."""
    if user.gym_id and group.gym_id and user.gym_id != group.gym_id:
        raise ValueError("That athlete is in another gym.")
    if user.team_id and user.team_id != group.id:
        if not allow_move:
            raise ValueError("An athlete belongs to exactly one team.")
        old = db.query(Group).filter(Group.id == user.team_id).first()
        if old and user in old.members:
            old.members.remove(user)
    if group.gym_id and not user.gym_id:
        user.gym_id = group.gym_id
    elif group.gym_id and user.gym_id == group.gym_id:
        user.gym_id = group.gym_id
    user.team_id = group.id
    user.is_athlete = True
    if user.role not in ("student", "athlete", "coach", "admin"):
        user.role = "athlete"
    if user not in group.members:
        group.members.append(user)
    if commit:
        db.commit()
        db.refresh(user)
    return user

def add_user_to_group(db: Session, group_id: int, user_id: int):
    group = db.query(Group).filter(Group.id == group_id).first()
    user = db.query(User).filter(User.id == user_id).first()
    if not group or not user:
        return False
    try:
        place_athlete_on_team(db, user, group, allow_move=False)
    except ValueError:
        return False
    return True

def remove_user_from_group(db: Session, group_id: int, user_id: int):
    group = db.query(Group).filter(Group.id == group_id).first()
    user = db.query(User).filter(User.id == user_id).first()
    if not group or not user:
        return False
    if user in group.members:
        group.members.remove(user)
    if user.team_id == group.id:
        user.team_id = None
        if not user.is_coach and not user.is_admin:
            user.is_athlete = False
    db.commit()
    return True

# Workout Assignments
def _label_assignment(a: WorkoutAssignment) -> WorkoutAssignment:
    a.workout_title = a.workout.title if a.workout else ""
    if a.group:
        a.target_name = f"Team: {a.group.name}"
    elif a.user:
        a.target_name = f"Client: {a.user.name}"
    elif a.calendar:
        a.target_name = f"Calendar: {a.calendar.name}"
    else:
        a.target_name = "All"
    return a

def get_assignments(db: Session, date: Optional[str] = None, user_id: Optional[int] = None, group_id: Optional[int] = None, calendar_id: Optional[int] = None):
    query = db.query(WorkoutAssignment)
    if date:
        query = query.filter(WorkoutAssignment.scheduled_date == date)
    if user_id:
        query = query.filter(WorkoutAssignment.user_id == user_id)
    if group_id:
        query = query.filter(WorkoutAssignment.group_id == group_id)
    if calendar_id:
        query = query.filter(WorkoutAssignment.calendar_id == calendar_id)
    assignments = query.order_by(WorkoutAssignment.scheduled_date.asc(), WorkoutAssignment.id.asc()).all()
    for a in assignments:
        _label_assignment(a)
    return assignments

def _athlete_rows_clause(user: User):
    """Assignment rows that are this athlete's: on the calendar they follow, or pinned to them directly."""
    clauses = [WorkoutAssignment.user_id == user.id]
    if user.calendar_id:
        clauses.append(WorkoutAssignment.calendar_id == user.calendar_id)
    return or_(*clauses)

def rescheduled_away_dates(db: Session, user_id: int) -> set:
    """Dates a client was individually moved off a team assignment."""
    rows = db.query(WorkoutAssignment).filter(
        WorkoutAssignment.user_id == user_id,
        WorkoutAssignment.notes.like("Rescheduled from %")
    ).all()
    dates = set()
    prefix = "Rescheduled from "
    for row in rows:
        note = row.notes or ""
        if note.startswith(prefix):
            dates.add(note[len(prefix):][:10])
    return dates

def assignment_for_student_on_date(db: Session, student: User, date_str: str):
    """Personal assignment wins. Team assignment is skipped if this client was moved off that date."""
    direct = db.query(WorkoutAssignment).filter(
        _athlete_rows_clause(student),
        WorkoutAssignment.scheduled_date == date_str
    ).order_by(desc(WorkoutAssignment.id)).first()
    if direct:
        return direct
    if date_str in rescheduled_away_dates(db, student.id):
        return None
    group_ids = [g.id for g in student.groups]
    if not group_ids:
        return None
    return db.query(WorkoutAssignment).filter(
        WorkoutAssignment.group_id.in_(group_ids),
        WorkoutAssignment.scheduled_date == date_str
    ).order_by(desc(WorkoutAssignment.id)).first()

def _workout_exercise_snapshots(workout: Workout) -> list:
    snaps = []
    for we in sorted(list(workout.exercises or []), key=lambda row: row.order_index or 0):
        snaps.append({
            "exercise_id": we.exercise_id,
            "superset_group": (we.superset_group or "") if (we.chain_instance or "") else (we.superset_group or "A"),
            "order_index": we.order_index or 0,
            "prescription_text": we.prescription_text or "",
            "prescribed_sets": we.prescribed_sets or 0,
            "target_reps": we.target_reps or "",
            "target_weight": we.target_weight or "",
            "rest_seconds": we.rest_seconds or 0,
            "notes": we.notes or "",
            "is_ea": bool(we.is_ea),
            "chain_id": we.chain_id,
            "chain_instance": we.chain_instance or "",
            "chain_name": we.chain_name or "",
            "chain_kind": we.chain_kind or "",
            "chain_order": we.chain_order or 0,
            "chain_coach_open": bool(we.chain_coach_open),
            "chain_athlete_open": bool(we.chain_athlete_open),
        })
    return snaps


def _group_athletes(db: Session, group: Group) -> list:
    found = {}
    for member in list(group.members or []):
        found[member.id] = member
    for user in db.query(User).filter(User.team_id == group.id).all():
        found[user.id] = user
    return list(found.values())


def write_group_day_onto_members(db: Session, group: Optional[Group], source: Optional[Workout], scheduled_date: str, coach_id: Optional[int]):
    """Copy a group day onto every athlete in the group, including athletes who already have that day."""
    if group is None or source is None or not scheduled_date:
        return
    snaps = _workout_exercise_snapshots(source)
    for member in _group_athletes(db, group):
        personal = db.query(WorkoutAssignment).filter(
            WorkoutAssignment.user_id == member.id,
            WorkoutAssignment.scheduled_date == scheduled_date,
        ).order_by(desc(WorkoutAssignment.id)).first()
        clone = Workout(
            title=source.title or "Workout",
            # Keep the copy off the source program so assigning that program again
            # does not treat each athlete's copy as another day to assign.
            program_name=((source.program_name or "wourkout") + " (athlete)")[:255],
            scheduled_date=scheduled_date,
            calendar_date=scheduled_date,
            week_number=source.week_number or 1,
            day_of_week=source.day_of_week or "",
            description=source.description or "",
            created_by_coach_id=coach_id or source.created_by_coach_id,
            gym_id=source.gym_id,
        )
        db.add(clone)
        db.flush()
        for snap in snaps:
            db.add(WorkoutExercise(workout_id=clone.id, **snap))
        if personal:
            personal.workout_id = clone.id
        else:
            db.add(WorkoutAssignment(
                workout_id=clone.id,
                assigned_by_coach_id=coach_id or source.created_by_coach_id,
                user_id=member.id,
                scheduled_date=scheduled_date,
                notes="Saved from group",
            ))
    db.commit()


def sync_group_day_to_members(db: Session, workout: Optional[Workout]):
    if not workout:
        return
    rows = db.query(WorkoutAssignment).filter(
        WorkoutAssignment.workout_id == workout.id,
        WorkoutAssignment.group_id.isnot(None),
    ).all()
    for row in rows:
        group = get_group(db, row.group_id)
        write_group_day_onto_members(db, group, workout, row.scheduled_date, row.assigned_by_coach_id)


def create_assignment(db: Session, assign_in: WorkoutAssignmentCreate):
    calendar_id = assign_in.calendar_id
    if not calendar_id and assign_in.user_id:
        # A day pinned to one athlete lands on the calendar they follow, if they follow one.
        target = get_user(db, assign_in.user_id)
        calendar_id = target.calendar_id if target and get_calendar(db, target.calendar_id) else None
    assign = WorkoutAssignment(
        workout_id=assign_in.workout_id,
        assigned_by_coach_id=assign_in.assigned_by_coach_id,
        group_id=assign_in.group_id,
        user_id=assign_in.user_id,
        calendar_id=calendar_id,
        scheduled_date=assign_in.scheduled_date,
        notes=assign_in.notes or ""
    )
    db.add(assign)
    db.commit()
    db.refresh(assign)
    if assign.group_id:
        group = get_group(db, assign.group_id)
        workout = get_workout(db, assign.workout_id)
        write_group_day_onto_members(db, group, workout, assign.scheduled_date, assign.assigned_by_coach_id)
        db.refresh(assign)
    if assign.calendar_id and recurring.fill_day(db, assign.calendar_id, assign.scheduled_date, get_workout(db, assign.workout_id)):
        db.refresh(assign)
    return _label_assignment(assign)

def assign_program(db: Session, req, gym_id: Optional[int] = None) -> dict:
    """Bulk-apply every dated workout in a program to one client or one team."""
    query = db.query(Workout).filter(
        Workout.program_name == req.program_name,
        or_(Workout.gym_id.is_(None), Workout.gym_id == gym_id),
    )
    if req.week_number:
        query = query.filter(Workout.week_number == req.week_number)
    workouts = query.order_by(Workout.calendar_date.asc(), Workout.id.asc()).all()
    dated = [w for w in workouts if w.calendar_date]
    created = []
    skipped_existing = 0
    note = (req.notes or "").strip() or f"Program: {req.program_name}"
    for workout in dated:
        existing = db.query(WorkoutAssignment).filter(
            WorkoutAssignment.workout_id == workout.id,
            WorkoutAssignment.scheduled_date == workout.calendar_date
        )
        if req.group_id:
            existing = existing.filter(WorkoutAssignment.group_id == req.group_id)
        else:
            existing = existing.filter(WorkoutAssignment.user_id == req.user_id)
        if existing.first():
            skipped_existing += 1
            continue
        created.append(create_assignment(db, WorkoutAssignmentCreate(
            workout_id=workout.id,
            assigned_by_coach_id=req.assigned_by_coach_id,
            group_id=req.group_id,
            user_id=req.user_id,
            scheduled_date=workout.calendar_date,
            notes=note
        )))
    return {
        "created": created,
        "dated_count": len(dated),
        "skipped_existing": skipped_existing
    }

def scrub_visible_brand(db: Session):
    """Rewrite leftover product-name strings in text athletes and trainers can see."""
    changed = False

    def rewrite(value):
        nonlocal changed
        if not value:
            return value
        updated = re.sub(r"teambuildr", "wourkout", value, flags=re.IGNORECASE)
        if updated != value:
            changed = True
        return updated

    # This runs at every start, so it reads only rows that still hold the name, not whole tables.
    def holding(model, *columns):
        return db.query(model).filter(or_(*(column.ilike("%teambuildr%") for column in columns))).all()

    for exercise in holding(Exercise, Exercise.default_notes):
        exercise.default_notes = rewrite(exercise.default_notes)
    for workout in holding(Workout, Workout.description, Workout.title, Workout.program_name):
        workout.description = rewrite(workout.description)
        workout.title = rewrite(workout.title)
        workout.program_name = rewrite(workout.program_name)
    for record in holding(PersonalRecord, PersonalRecord.notes):
        record.notes = rewrite(record.notes)
    for assignment in holding(WorkoutAssignment, WorkoutAssignment.notes):
        assignment.notes = rewrite(assignment.notes)
    if changed:
        db.commit()

def manages_assignment(db: Session, viewer: User, row: WorkoutAssignment) -> bool:
    """Whether this coach or admin programs whoever the row is for."""
    if not viewer.gym_id or not _staff_user(viewer):
        return False
    if row.calendar_id:
        return calendar_visible(db, viewer, get_calendar(db, row.calendar_id))
    if row.user_id:
        return access.can_see_user(db, viewer, get_user(db, row.user_id))
    group = get_group(db, row.group_id) if row.group_id else None
    return bool(group and group.gym_id == viewer.gym_id and (access.is_admin(viewer) or group.coach_id == viewer.id))


def require_managed_workout(db: Session, viewer: User, workout_id: int) -> Workout:
    """The workout, if this coach may change it: a gym admin, whoever wrote it, or a coach who
    programs someone it is scheduled for."""
    workout = db.query(Workout).filter(Workout.id == workout_id).first()
    if not workout:
        raise HTTPException(status_code=404, detail="Workout not found")
    allowed = False
    if viewer.gym_id and _staff_user(viewer) and workout.gym_id in (None, viewer.gym_id):
        mine = workout.gym_id == viewer.gym_id and (access.is_admin(viewer) or workout.created_by_coach_id == viewer.id)
        allowed = mine or any(manages_assignment(db, viewer, row) for row in workout.assignments)
    if not allowed:
        raise HTTPException(status_code=403, detail="You cannot change that workout.")
    return workout


def delete_assignment(db: Session, assignment_id: int):
    assign = db.query(WorkoutAssignment).filter(WorkoutAssignment.id == assignment_id).first()
    if not assign:
        return False
    db.delete(assign)
    db.commit()
    return True

# Coach Compliance Dashboard Report
def get_coach_compliance_report(db: Session, date_str: str, viewer: Optional[User] = None):
    if viewer is None:
        students = db.query(User).filter(User.role == "student").order_by(User.name.asc()).all()
    else:
        if access.is_admin(viewer):
            students = [
                u for u in db.query(User).filter(User.gym_id == viewer.gym_id).order_by(User.name.asc()).all()
                if u.team_id or "athlete" in u.roles
            ]
        else:
            students = access.shared_athletes_for(db, viewer)
    athletes_data = []

    completed_count = 0
    in_progress_count = 0
    not_started_count = 0

    for s in students:
        assignment = assignment_for_student_on_date(db, s, date_str)
        workout = assignment.workout if assignment else None
        if not workout or recurring.questions_only(workout):
            continue

        total_prescribed = sum([we.prescribed_sets for we in workout.exercises])

        session = db.query(WorkoutSession).filter(
            WorkoutSession.workout_id == workout.id,
            WorkoutSession.user_id == s.id
        ).order_by(desc(WorkoutSession.start_time)).first()

        status = "not_started"
        completed_sets = 0
        completed_at = None
        session_id = None

        if session:
            session_id = session.id
            completed_sets = db.query(SetLog).filter(
                SetLog.session_id == session.id,
                SetLog.completed == True
            ).count()

            if session.completed:
                status = "completed"
                completed_at = session.end_time or session.start_time
                completed_count += 1
            elif completed_sets > 0:
                status = "in_progress"
                in_progress_count += 1
            else:
                not_started_count += 1
        else:
            not_started_count += 1

        athletes_data.append({
            "user_id": s.id,
            "user_name": s.name,
            "user_email": s.email,
            "avatar_color": s.avatar_color or "#0ea5e9",
            "status_badge": s.status_badge or "Active",
            "position_tag": s.position_tag or (s.title or "Athlete"),
            "group_names": [g.name for g in s.groups],
            "assigned_workout_id": workout.id,
            "assigned_workout_title": workout.title,
            "status": status,
            "completed_sets": completed_sets,
            "total_prescribed_sets": total_prescribed,
            "completed_at": completed_at,
            "session_id": session_id
        })

    total_athletes = len(athletes_data)
    pct = round((completed_count / total_athletes * 100.0), 1) if total_athletes > 0 else 0.0

    return {
        "date": date_str,
        "total_athletes": total_athletes,
        "completed_count": completed_count,
        "in_progress_count": in_progress_count,
        "not_started_count": not_started_count,
        "compliance_percentage": pct,
        "athletes": athletes_data
    }

def push_assignment_to_tomorrow(db: Session, user_id: int, current_date: str):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        return None
    try:
        curr_dt = datetime.strptime(current_date, "%Y-%m-%d")
        next_dt = curr_dt + timedelta(days=1)
        next_date = next_dt.strftime("%Y-%m-%d")
    except Exception:
        return None

    # Check for direct individual assignment
    assign = db.query(WorkoutAssignment).filter(
        WorkoutAssignment.user_id == user_id,
        WorkoutAssignment.scheduled_date == current_date
    ).first()
    u_group_ids = [g.id for g in user.groups]
    if user.team_id and user.team_id not in u_group_ids:
        u_group_ids.append(user.team_id)
    if assign:
        assign.scheduled_date = next_date
        if u_group_ids:
            group_same_day = db.query(WorkoutAssignment).filter(
                WorkoutAssignment.group_id.in_(u_group_ids),
                WorkoutAssignment.scheduled_date == current_date
            ).first()
            if group_same_day:
                assign.notes = f"Rescheduled from {current_date}"
        db.commit()
        return next_date

    # Check for group assignment
    group_assign = db.query(WorkoutAssignment).filter(
        WorkoutAssignment.group_id.in_(u_group_ids),
        WorkoutAssignment.scheduled_date == current_date
    ).first() if u_group_ids else None

    if group_assign:
        new_assign = WorkoutAssignment(
            workout_id=group_assign.workout_id,
            assigned_by_coach_id=group_assign.assigned_by_coach_id,
            user_id=user_id,
            group_id=None,
            scheduled_date=next_date,
            notes=f"Rescheduled from {current_date}"
        )
        db.add(new_assign)
        db.commit()
        return next_date

    return None

def mark_athlete_workout_completed(db: Session, user_id: int, workout_id: int, date_str: str):
    workout = db.query(Workout).filter(Workout.id == workout_id).first()
    user = db.query(User).filter(User.id == user_id).first()
    if not workout or not user:
        return None

    session = db.query(WorkoutSession).filter(
        WorkoutSession.workout_id == workout_id,
        WorkoutSession.user_id == user_id
    ).first()

    now = datetime.utcnow()
    if not session:
        session = WorkoutSession(
            workout_id=workout_id,
            user_id=user_id,
            start_time=now,
            end_time=now,
            completed=True,
            notes="Marked present & completed by Coach"
        )
        db.add(session)
        db.commit()
        db.refresh(session)
    else:
        session.completed = True
        session.end_time = now
        db.commit()

    for we in workout.exercises:
        num_sets = we.prescribed_sets or 3
        weight_num = 0.0
        if we.target_weight:
            clean_w = re.sub(r'[^0-9.]', '', str(we.target_weight))
            try:
                weight_num = float(clean_w) if clean_w else 0.0
            except ValueError:
                weight_num = 0.0
        reps_num = 10.0
        if we.target_reps:
            clean_r = re.sub(r'[^0-9.]', '', str(we.target_reps))
            try:
                reps_num = float(clean_r) if clean_r else 10.0
            except ValueError:
                reps_num = 10.0

        for s_idx in range(1, num_sets + 1):
            existing_log = db.query(SetLog).filter(
                SetLog.session_id == session.id,
                SetLog.workout_exercise_id == we.id,
                SetLog.set_number == s_idx
            ).first()
            if existing_log:
                existing_log.completed = True
                if not existing_log.weight:
                    existing_log.weight = weight_num
                if not existing_log.reps:
                    existing_log.reps = reps_num
            else:
                new_log = SetLog(
                    session_id=session.id,
                    workout_exercise_id=we.id,
                    set_number=s_idx,
                    weight=weight_num,
                    reps=reps_num,
                    completed=True
                )
                db.add(new_log)
    db.commit()
    return session

def bulk_assign_athletes_to_group(db: Session, group_id: int, user_ids: List[int]):
    group = db.query(Group).filter(Group.id == group_id).first()
    if not group:
        return False
    users = db.query(User).filter(User.id.in_(user_ids)).all()
    if len(users) != len(set(user_ids)):
        return False
    for u in users:
        if u.team_id and u.team_id != group.id:
            return False
        if u.gym_id and group.gym_id and u.gym_id != group.gym_id:
            return False
    for u in users:
        place_athlete_on_team(db, u, group, allow_move=False, commit=False)
    db.commit()
    return True


def _seed_demo_gym(db: Session):
    """One gym, two coaches, and a workout the varsity athlete can open."""
    gym = db.query(Gym).filter(Gym.name == "wourkout").first()
    if not gym:
        gym = Gym(name="wourkout")
        db.add(gym)
        db.flush()

    def by_email(email):
        return db.query(User).filter(User.email == email).first()

    extras = [
        ("Alex Rivera", "alex.rivera@wourkout.app", "alex", "coach", "CoachPassword123!", "Coach", "#f59e0b"),
        ("Maya Lin", "maya.lin@wourkout.app", "maya", "athlete", "AthletePassword123!", "Athlete", "#ec4899"),
    ]
    for name, email, uname, role, pwd, title, color in extras:
        if not by_email(email):
            row = User(
                name=name, email=email, username=uname, role=role, title=title,
                avatar_color=color, is_active=True, password_hash=hash_password(pwd)
            )
            access.apply_role_flags(row, role)
            db.add(row)
    db.flush()

    admin = by_email("admin@wourkout.app")
    coach = by_email("coach@wourkout.app")
    athlete = by_email("athlete@wourkout.app")
    eric = by_email("ericvanzeumeren@gmail.com")
    leah = by_email("leah@example.com")
    alex = by_email("alex.rivera@wourkout.app")
    maya = by_email("maya.lin@wourkout.app")

    def pin(user, admin_flag=False, coach_flag=False, athlete_flag=False):
        if not user:
            return
        user.gym_id = gym.id
        if admin_flag:
            user.is_admin = True
            user.role = "admin"
        if coach_flag:
            user.is_coach = True
            if not user.is_admin:
                user.role = "coach"
        if athlete_flag:
            user.is_athlete = True
            if not user.is_admin and not user.is_coach:
                user.role = "athlete"

    pin(admin, admin_flag=True)
    pin(coach, coach_flag=True)
    pin(athlete, athlete_flag=True)
    pin(eric, athlete_flag=True)
    pin(leah, athlete_flag=True)
    pin(alex, coach_flag=True)
    pin(maya, athlete_flag=True)

    def ensure_team(name, leader):
        team = db.query(Group).filter(Group.name == name).first()
        if not team:
            team = Group(name=name, description="Team", color="#3b82f6", gym_id=gym.id, coach_id=leader.id if leader else None)
            db.add(team)
            db.flush()
        else:
            team.gym_id = gym.id
            if leader:
                team.coach_id = leader.id
        return team

    varsity = ensure_team("Varsity", coach) if coach else None
    speed = ensure_team("Speed", alex) if alex else None
    if varsity:
        for person in (athlete, eric, leah):
            if person:
                place_athlete_on_team(db, person, varsity, allow_move=True, commit=False)
    if speed and maya:
        place_athlete_on_team(db, maya, speed, allow_move=True, commit=False)

    if athlete and coach:
        already = db.query(WorkoutAssignment).filter(
            WorkoutAssignment.user_id == athlete.id,
            WorkoutAssignment.scheduled_date == "2026-10-15"
        ).first()
        if not already:
            exercise = db.query(Exercise).filter(Exercise.name == "Back Squat", Exercise.gym_id.is_(None)).first()
            if not exercise:
                exercise = Exercise(name="Back Squat", category="Strength")
                db.add(exercise)
                db.flush()
            workout = Workout(
                title="Lower Strength",
                program_name="Varsity",
                scheduled_date="2026-10-15",
                calendar_date="2026-10-15",
                week_number=1,
                day_of_week="Thursday",
                description="Assigned to Varsity Athlete",
                created_by_coach_id=coach.id,
                gym_id=gym.id,
            )
            db.add(workout)
            db.flush()
            db.add(WorkoutExercise(
                workout_id=workout.id,
                exercise_id=exercise.id,
                superset_group="A",
                order_index=0,
                prescription_text="3 X 5",
                prescribed_sets=3,
                target_reps="5",
                target_weight="60",
                rest_seconds=90,
            ))
            db.add(WorkoutAssignment(
                workout_id=workout.id,
                assigned_by_coach_id=coach.id,
                user_id=athlete.id,
                scheduled_date="2026-10-15",
                notes="Lower body",
            ))
    db.commit()


_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def _new_join_code(db: Session) -> str:
    for _ in range(8):
        code = "".join(secrets.choice(_CODE_ALPHABET) for _ in range(6))
        if not db.query(JoinCode).filter(JoinCode.code == code).first():
            return code
    return secrets.token_hex(4).upper()


def create_own_gym(db: Session, user: User, name: str) -> User:
    """A signed-in user with no gym founds one and becomes its admin."""
    name = (name or "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="Enter a gym name.")
    if len(name) > 255:
        raise HTTPException(status_code=400, detail="That gym name is too long.")
    if user.gym_id:
        raise HTTPException(status_code=409, detail="You already belong to a gym.")
    gym = Gym(name=name)
    db.add(gym)
    db.flush()
    user.gym_id = gym.id
    user.is_admin = True
    user.is_coach = False
    user.is_athlete = False
    user.team_id = None
    user.role = "admin"
    user.title = "Gym Admin"
    db.commit()
    db.refresh(user)
    return user


def _calendar_code_team(db: Session, user: User, team_id: Optional[int]) -> Group:
    """The group athletes who use a calendar's code join: the one named, or the only one there is."""
    if team_id:
        team = db.query(Group).filter(Group.id == team_id).first()
        if not (access.is_admin(user) and team and team.gym_id == user.gym_id):
            access.assert_leads_team(db, user, team)
        return team
    teams = access.leads_teams(db, user)
    if not teams and access.is_admin(user):
        teams = db.query(Group).filter(Group.gym_id == user.gym_id).all()
    if not teams:
        raise HTTPException(status_code=400, detail="Create a group first. An athlete who uses this code joins a group as well as the calendar.")
    if len(teams) > 1:
        raise HTTPException(status_code=400, detail="Choose the group athletes who use this code will join.")
    return teams[0]


def create_join_code(db: Session, user: User, kind: str, team_id: Optional[int] = None,
                     calendar_id: Optional[int] = None) -> JoinCode:
    access.require_gym(user)
    kind = (kind or "").lower().strip()
    if kind not in access.CODE_KINDS:
        raise HTTPException(status_code=400, detail="Join codes are only a gym code, a team code or a calendar code.")
    team = None
    calendar = None
    if kind == "gym":
        access.require_admin(user)
    elif kind == "calendar":
        if not _staff_user(user):
            raise HTTPException(status_code=403, detail="Only a coach can make a join code.")
        if not calendar_id:
            raise HTTPException(status_code=400, detail="Choose a calendar.")
        calendar = require_calendar(db, user, calendar_id)
        team = _calendar_code_team(db, user, team_id)
    else:
        team = db.query(Group).filter(Group.id == team_id).first() if team_id else None
        access.assert_leads_team(db, user, team)
    row = JoinCode(
        code=_new_join_code(db),
        kind=kind,
        gym_id=user.gym_id,
        team_id=team.id if team else None,
        calendar_id=calendar.id if calendar else None,
        created_by_id=user.id,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


def list_join_codes(db: Session, user: User) -> List[JoinCode]:
    access.require_gym(user)
    query = db.query(JoinCode).filter(JoinCode.gym_id == user.gym_id)
    for_calendars = [row for row in query.filter(JoinCode.kind == "calendar").options(
        joinedload(JoinCode.team), joinedload(JoinCode.calendar)).order_by(JoinCode.id.asc()).all()
        if _staff_user(user) and calendar_visible(db, user, row.calendar)]
    if access.is_admin(user) and not access.is_coach(user):
        query = query.filter(JoinCode.kind == "gym")
    elif access.is_admin(user):
        team_ids = [t.id for t in access.leads_teams(db, user)]
        query = query.filter(or_(JoinCode.kind == "gym", and_(JoinCode.kind == "team", JoinCode.team_id.in_(team_ids or [-1]))))
    elif access.is_coach(user):
        team_ids = [t.id for t in access.leads_teams(db, user)]
        query = query.filter(JoinCode.kind == "team", JoinCode.team_id.in_(team_ids or [-1]))
    else:
        return []
    return query.options(joinedload(JoinCode.team)).order_by(JoinCode.id.asc()).all() + for_calendars


def delete_join_code(db: Session, user: User, code_id: int) -> bool:
    access.require_gym(user)
    row = db.query(JoinCode).filter(JoinCode.id == code_id, JoinCode.gym_id == user.gym_id).first()
    if not row:
        return False
    if row.kind == "gym":
        access.require_admin(user)
    else:
        team = db.query(Group).filter(Group.id == row.team_id).first() if row.team_id else None
        owns = row.kind == "calendar" and _staff_user(user) and (
            row.created_by_id == user.id or (row.calendar and row.calendar.coach_id == user.id))
        if not access.is_admin(user) and not owns:
            access.assert_leads_team(db, user, team)
    db.delete(row)
    db.commit()
    return True


def clone_workout_for_gym(db: Session, workout: Workout, coach: User) -> Workout:
    """Create a gym-scoped copy of a template workout so it belongs to the coach's gym."""
    copy = Workout(
        title=workout.title,
        program_name=workout.program_name or "wourkout",
        scheduled_date=workout.scheduled_date,
        calendar_date=workout.calendar_date,
        week_number=workout.week_number or 1,
        day_of_week=workout.day_of_week or "",
        description=workout.description or "",
        created_by_coach_id=coach.id,
        gym_id=coach.gym_id,
    )
    db.add(copy)
    db.flush()
    for we in sorted(workout.exercises, key=lambda x: x.order_index or 0):
        db.add(_clone_workout_exercise(
            we,
            copy.id,
            superset_group=(we.superset_group or "") if (we.chain_instance or "") else (we.superset_group or "A"),
            order_index=we.order_index or 0,
            prescription_text=we.prescription_text or "",
            prescribed_sets=3 if we.prescribed_sets is None else we.prescribed_sets,
            target_reps=we.target_reps or "5",
            target_weight=we.target_weight or "0",
            rest_seconds=we.rest_seconds or 90,
            notes=we.notes or "",
        ))
    db.commit()
    db.refresh(copy)
    return copy


def gym_workout_summaries(db: Session, user: User) -> List[dict]:
    """Return saved workouts in this gym plus global library templates, with athlete assignment history."""
    gym_workouts = db.query(Workout).options(workout_detail_loads()).filter(
        or_(Workout.gym_id == user.gym_id, Workout.gym_id.is_(None))
    ).order_by(desc(Workout.id)).all()
    w_ids = [w.id for w in gym_workouts]
    assignments = db.query(WorkoutAssignment).filter(
        WorkoutAssignment.workout_id.in_(w_ids or [-1])
    ).all() if w_ids else []

    team_members_by_group = {}
    followers_by_calendar = {}
    if user.gym_id:
        for u in db.query(User).filter(User.gym_id == user.gym_id, User.team_id.isnot(None)).all():
            team_members_by_group.setdefault(u.team_id, set()).add(u.id)
        for u in db.query(User).filter(User.gym_id == user.gym_id, User.calendar_id.isnot(None)).all():
            followers_by_calendar.setdefault(u.calendar_id, set()).add(u.id)

    assigned_by_workout = {}
    latest_date_by_workout = {}
    for a in assignments:
        s = assigned_by_workout.setdefault(a.workout_id, set())
        if a.user_id:
            s.add(a.user_id)
        if a.group_id and a.group_id in team_members_by_group:
            s.update(team_members_by_group[a.group_id])
        if a.calendar_id and a.calendar_id in followers_by_calendar:
            s.update(followers_by_calendar[a.calendar_id])
        if a.scheduled_date:
            prev = latest_date_by_workout.get(a.workout_id, "")
            if a.scheduled_date > prev:
                latest_date_by_workout[a.workout_id] = a.scheduled_date

    results = []
    seen_templates = set()
    for w in gym_workouts:
        is_template = w.gym_id is None
        if is_template:
            sig = (w.title, w.program_name)
            if sig in seen_templates:
                continue
            seen_templates.add(sig)
        ex_names = [we.exercise.name for we in sorted(w.exercises, key=lambda x: x.order_index or 0) if we.exercise]
        summary = ", ".join(ex_names[:3])
        if len(ex_names) > 3:
            summary += f" (+{len(ex_names) - 3} more)"
        results.append({
            "id": w.id,
            "title": w.title,
            "program_name": w.program_name or "",
            "scheduled_date": latest_date_by_workout.get(w.id) or w.scheduled_date or w.calendar_date or "",
            "exercise_count": len(w.exercises),
            "exercise_summary": summary,
            "assigned_athlete_ids": sorted(assigned_by_workout.get(w.id, set())),
            "is_template": is_template,
        })
    return results


def redeem_join_code(db: Session, user: User, raw_code: str) -> User:
    code = re.sub(r"[^A-Za-z0-9]", "", raw_code or "").upper()
    row = db.query(JoinCode).filter(JoinCode.code == code).first()
    if not row or row.kind not in access.CODE_KINDS:
        raise HTTPException(status_code=404, detail="That code does not match a gym, a team or a calendar.")
    if user.gym_id and user.gym_id != row.gym_id:
        raise HTTPException(status_code=403, detail="You already belong to another gym.")
    if row.kind == "gym":
        user.gym_id = row.gym_id
        user.is_coach = True
        user.is_admin = False
        if user.team_id:
            team = db.query(Group).filter(Group.id == user.team_id).first()
            if not team or team.gym_id != row.gym_id:
                user.team_id = None
                user.is_athlete = False
        else:
            user.is_athlete = False
        user.role = "coach"
    else:
        team = db.query(Group).filter(Group.id == row.team_id).first()
        if not team or team.gym_id != row.gym_id:
            raise HTTPException(status_code=404, detail="That code is no longer valid.")
        calendar = None
        if row.kind == "calendar":
            calendar = get_calendar(db, row.calendar_id)
            if not calendar or calendar.gym_id != row.gym_id:
                raise HTTPException(status_code=404, detail="That code is no longer valid.")
            if user.team_id and user.gym_id == row.gym_id:
                # Someone already in a group here stays in it. The code only moves their calendar.
                team = db.query(Group).filter(Group.id == user.team_id).first() or team
        if user.team_id and user.team_id != team.id:
            raise HTTPException(status_code=409, detail="An athlete belongs to exactly one team.")
        already_here = user.gym_id == row.gym_id and (user.is_coach or user.is_admin)
        # Only a calendar's own code puts anyone on a calendar. After a team code, a coach does.
        if calendar:
            user.calendar_id = calendar.id
        elif not user.gym_id:
            user.calendar_id = None
        user.gym_id = row.gym_id
        user.is_admin = False
        if not already_here:
            user.is_coach = False
            user.role = "athlete"
        else:
            user.is_athlete = True
            if user.role not in user.roles:
                user.role = "athlete"
        try:
            place_athlete_on_team(db, user, team, allow_move=False, commit=False)
        except ValueError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
    db.commit()
    db.refresh(user)
    return user


def _temporary_password() -> str:
    # Letters and digits only, so a double tap on a phone copies all of it.
    return "".join(secrets.choice(_CODE_ALPHABET) for _ in range(10))


def add_gym_coach(db: Session, admin: User, name: str, email: str) -> tuple:
    access.require_admin(admin)
    email = email.strip().lower()
    existing = get_user_by_email_or_username(db, email)
    if existing:
        if existing.gym_id and existing.gym_id != admin.gym_id:
            raise HTTPException(status_code=403, detail="That person is already in another gym.")
        existing.gym_id = admin.gym_id
        existing.is_coach = True
        if not existing.is_admin and not existing.is_athlete:
            existing.role = "coach"
        elif existing.role not in ("admin", "coach", "athlete"):
            existing.role = "coach"
        db.commit()
        db.refresh(existing)
        return existing, None
    password = _temporary_password()
    username = email.split("@")[0]
    if db.query(User).filter(User.username == username).first():
        username = f"{username}_{secrets.token_hex(2)}"
    user = User(
        name=name.strip(),
        email=email,
        username=username,
        password_hash=hash_password(password),
        password_is_temporary=True,
        welcome_sent_at=datetime.utcnow(),
        role="coach",
        title="Coach",
        gym_id=admin.gym_id,
        is_coach=True,
        is_active=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user, password


def transfer_coach_work(db: Session, leaving: User, receiving: User) -> None:
    """Move a leaving coach's teams and calendars to another coach in the same gym."""
    if receiving.id == leaving.id or receiving.gym_id != leaving.gym_id or not access.is_coach(receiving):
        raise HTTPException(status_code=400, detail="Choose another coach in this gym to take their athletes and calendars.")
    db.query(Group).filter(Group.coach_id == leaving.id).update({Group.coach_id: receiving.id}, synchronize_session=False)
    db.query(Calendar).filter(Calendar.coach_id == leaving.id).update({Calendar.coach_id: receiving.id}, synchronize_session=False)
    db.flush()


def remove_gym_coach(db: Session, admin: User, user_id: int, transfer_to: Optional[int] = None) -> str:
    access.require_admin(admin)
    user = get_user(db, user_id)
    if not user or user.gym_id != admin.gym_id:
        raise HTTPException(status_code=404, detail="Coach not found in this gym.")
    if user.id == admin.id:
        raise HTTPException(status_code=400, detail="You cannot remove yourself.")
    if "coach" not in user.roles and (user.role or "") != "coach":
        raise HTTPException(status_code=400, detail="That person is not a coach.")
    owns_calendars = db.query(Calendar.id).filter(Calendar.coach_id == user.id).first() is not None
    block = access.coach_removal_block(db, user)
    if block or owns_calendars:
        if not transfer_to:
            raise HTTPException(status_code=409, detail="Choose a coach to take their athletes and calendars, then remove them.")
        receiving = get_user(db, transfer_to)
        if not receiving or receiving.gym_id != admin.gym_id:
            raise HTTPException(status_code=404, detail="That coach is not in this gym.")
        transfer_coach_work(db, user, receiving)
        db.flush()
        block = access.coach_removal_block(db, user)
        if block:
            raise HTTPException(status_code=409, detail=block)
    if user.is_admin or user.is_athlete or user.team_id:
        user.is_coach = False
        if user.role == "coach":
            user.role = "admin" if user.is_admin else "athlete"
        db.commit()
        return "demoted"
    db.delete(user)
    db.commit()
    return "deleted"


def _athlete_start_calendar(db: Session, actor: User, user: User, calendar_id: Optional[int], new_calendar: bool) -> None:
    """Put a newly added athlete on the calendar the coach picked, on a new one, or on none."""
    if new_calendar and get_calendar(db, user.calendar_id):
        # Added twice, say by a second click on Add. The calendar they have is theirs already.
        return
    if new_calendar:
        calendar = Calendar(gym_id=actor.gym_id, coach_id=actor.id, name=(user.name or user.email or "Athlete").strip()[:255])
        db.add(calendar)
        db.flush()
        user.calendar_id = calendar.id
    elif calendar_id:
        user.calendar_id = require_calendar(db, actor, calendar_id).id


def add_gym_athlete(db: Session, actor: User, name: str, email: str, team_id: int,
                    calendar_id: Optional[int] = None, new_calendar: bool = False) -> tuple:
    access.require_gym(actor)
    team = db.query(Group).filter(Group.id == team_id).first()
    if access.is_admin(actor) and team and team.gym_id == actor.gym_id:
        pass
    else:
        access.assert_leads_team(db, actor, team)
    email = email.strip().lower()
    existing = get_user_by_email_or_username(db, email)
    password = None
    if existing:
        if existing.gym_id and existing.gym_id != actor.gym_id:
            raise HTTPException(status_code=403, detail="That person is already in another gym.")
        user = existing
    else:
        password = _temporary_password()
        username = email.split("@")[0]
        if db.query(User).filter(User.username == username).first():
            username = f"{username}_{secrets.token_hex(2)}"
        user = User(
            name=name.strip(),
            email=email,
            username=username,
            password_hash=hash_password(password),
            password_is_temporary=True,
            welcome_sent_at=datetime.utcnow(),
            role="athlete",
            title="Athlete",
            gym_id=actor.gym_id,
            is_athlete=True,
            is_active=True,
        )
        db.add(user)
        db.flush()
    if not user.gym_id:
        user.gym_id = actor.gym_id
    try:
        place_athlete_on_team(db, user, team, allow_move=access.is_admin(actor), commit=False)
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    if not user.is_coach and not user.is_admin:
        user.role = "athlete"
    _athlete_start_calendar(db, actor, user, calendar_id, new_calendar)
    db.commit()
    db.refresh(user)
    return user, password


def bulk_add_gym_athletes(db: Session, actor: User, team_id: int, items: list,
                          calendar_id: Optional[int] = None, new_calendar: bool = False) -> dict:
    """Add a roster. Each newly made athlete starts on the batch's calendar choice: a calendar of
    their own, one shared calendar, or none. People already in the gym keep the calendar they have."""
    access.require_gym(actor)
    team = db.query(Group).filter(Group.id == team_id).first()
    if access.is_admin(actor) and team and team.gym_id == actor.gym_id:
        pass
    else:
        access.assert_leads_team(db, actor, team)
    if calendar_id and not new_calendar:
        require_calendar(db, actor, calendar_id)
    created = []
    for raw in items:
        def _field(key: str) -> str:
            value = raw.get(key) if isinstance(raw, dict) else getattr(raw, key, None)
            return str(value or "").strip()

        name = _field("name")
        email = _field("email").lower()
        if not name and not email:
            continue
        if not name:
            name = email.split("@")[0].replace(".", " ").title()
        if not email:
            slug = re.sub(r"[^a-z0-9]+", ".", name.lower()).strip(".") or "athlete"
            candidate = f"{slug}@gym{actor.gym_id}.wourkout.app"
            suffix = 1
            while get_user_by_email_or_username(db, candidate):
                suffix += 1
                candidate = f"{slug}.{suffix}@gym{actor.gym_id}.wourkout.app"
            email = candidate
        existing = get_user_by_email_or_username(db, email)
        password = None
        if existing:
            if existing.gym_id and existing.gym_id != actor.gym_id:
                continue
            user = existing
            if name:
                user.name = name
        else:
            password = _temporary_password()
            username = email.split("@")[0]
            if db.query(User).filter(User.username == username).first():
                username = f"{username}_{secrets.token_hex(2)}"
            user = User(
                name=name,
                email=email,
                username=username,
                password_hash=hash_password(password),
                password_is_temporary=True,
                welcome_sent_at=datetime.utcnow(),
                role="athlete",
                title="Athlete",
                gym_id=actor.gym_id,
                is_athlete=True,
                is_active=True,
            )
            db.add(user)
            db.flush()
        user.gym_id = actor.gym_id
        place_athlete_on_team(db, user, team, allow_move=True, commit=False)
        if not user.is_coach and not user.is_admin:
            user.role = "athlete"
        if password:
            _athlete_start_calendar(db, actor, user, calendar_id, new_calendar)
        db.commit()
        db.refresh(user)
        created.append({"user": user, "temporary_password": password})
    return {"added_count": len(created), "users": created}


def workout_detail_loads():
    """Load what a WorkoutDetailResponse reads (its exercises and their library rows) in two
    queries for any number of workouts, instead of a few queries per workout."""
    return selectinload(Workout.exercises).joinedload(WorkoutExercise.exercise)


def _assignment_loads():
    return selectinload(WorkoutAssignment.workout).options(workout_detail_loads())


def _in_window(query, start: Optional[str], end: Optional[str]):
    """Assignments scheduled from start to end, both YYYY-MM-DD and both included. Either may be left open."""
    if start:
        query = query.filter(WorkoutAssignment.scheduled_date >= start)
    if end:
        query = query.filter(WorkoutAssignment.scheduled_date <= end)
    return query


def get_calendar_schedule(
    db: Session,
    viewer: Optional[User],
    user_id: Optional[int] = None,
    group_id: Optional[int] = None,
    calendar_id: Optional[int] = None,
    start: Optional[str] = None,
    end: Optional[str] = None,
) -> List[dict]:
    """Return full scheduled workouts (with exercises) for a calendar, a group, or an athlete,
    optionally only the days from start to end."""
    if calendar_id:
        calendar = get_calendar(db, calendar_id)
        if not calendar:
            raise HTTPException(status_code=404, detail="Calendar not found")
        if viewer is not None and not calendar_visible(db, viewer, calendar):
            raise HTTPException(status_code=403, detail="You cannot open that calendar.")
        rows = _in_window(db.query(WorkoutAssignment).filter(
            WorkoutAssignment.calendar_id == calendar.id
        ), start, end).options(_assignment_loads()).order_by(WorkoutAssignment.scheduled_date.asc(), WorkoutAssignment.id.desc()).all()
        by_date = {}
        for a in rows:
            if not a.workout or not a.scheduled_date or a.scheduled_date in by_date:
                continue
            by_date[a.scheduled_date] = {
                "assignment_id": a.id,
                "scheduled_date": a.scheduled_date,
                "user_id": a.user_id,
                "group_id": None,
                "calendar_id": calendar.id,
                "is_group_assignment": False,
                "workout": a.workout,
            }
        return [by_date[d] for d in sorted(by_date.keys())]
    if group_id:
        team = get_group(db, group_id)
        if not team:
            raise HTTPException(status_code=404, detail="Group not found")
        if viewer is not None:
            if viewer.gym_id != team.gym_id:
                raise HTTPException(status_code=403, detail="That group is in another gym.")
        rows = _in_window(db.query(WorkoutAssignment).filter(
            WorkoutAssignment.group_id == group_id
        ), start, end).options(_assignment_loads()).order_by(WorkoutAssignment.scheduled_date.asc(), WorkoutAssignment.id.desc()).all()
        by_date = {}
        for a in rows:
            if not a.workout or not a.scheduled_date:
                continue
            if a.scheduled_date not in by_date:
                by_date[a.scheduled_date] = {
                    "assignment_id": a.id,
                    "scheduled_date": a.scheduled_date,
                    "user_id": None,
                    "group_id": group_id,
                    "is_group_assignment": True,
                    "workout": a.workout,
                }
        return list(by_date.values())

    target_id = user_id or (viewer.id if viewer else None)
    if not target_id:
        return []
    target_user = get_user(db, target_id)
    if not target_user:
        raise HTTPException(status_code=404, detail="User not found")
    if viewer is not None and not access.can_see_user(db, viewer, target_user):
        raise HTTPException(status_code=403, detail="You cannot view that athlete's schedule.")

    direct_rows = _in_window(db.query(WorkoutAssignment).filter(
        _athlete_rows_clause(target_user)
    ), start, end).options(_assignment_loads()).order_by(WorkoutAssignment.scheduled_date.asc(), WorkoutAssignment.id.desc()).all()

    moved_off = rescheduled_away_dates(db, target_user.id)
    group_ids = [g.id for g in target_user.groups]
    if target_user.team_id and target_user.team_id not in group_ids:
        group_ids.append(target_user.team_id)

    group_rows = []
    if group_ids:
        group_rows = _in_window(db.query(WorkoutAssignment).filter(
            WorkoutAssignment.group_id.in_(group_ids)
        ), start, end).options(_assignment_loads()).order_by(WorkoutAssignment.scheduled_date.asc(), WorkoutAssignment.id.desc()).all()

    by_date = {}
    for a in direct_rows:
        if not a.workout or not a.scheduled_date:
            continue
        if a.scheduled_date not in by_date:
            by_date[a.scheduled_date] = {
                "assignment_id": a.id,
                "scheduled_date": a.scheduled_date,
                "user_id": target_user.id,
                "group_id": None,
                "is_group_assignment": False,
                "workout": a.workout,
            }
    for a in group_rows:
        if not a.workout or not a.scheduled_date:
            continue
        if a.scheduled_date in moved_off or a.scheduled_date in by_date:
            continue
        by_date[a.scheduled_date] = {
            "assignment_id": a.id,
            "scheduled_date": a.scheduled_date,
            "user_id": target_user.id,
            "group_id": a.group_id,
            "is_group_assignment": True,
            "workout": a.workout,
        }
    return [by_date[d] for d in sorted(by_date.keys())]


def _log_counts_toward_tonnage(log: SetLog, session: WorkoutSession) -> bool:
    """A done set counts. So does a set log_or_update_set rewrote after the seed.

    The seed stamps logged_at with the session start. A later save bumps logged_at.
    """
    if log.completed:
        return True
    logged_at = log.logged_at
    started = session.start_time
    if logged_at is None or started is None:
        return False
    try:
        return logged_at > started
    except TypeError:
        return str(logged_at) > str(started)


ITEM_KINDS = ("document", "packet", "invoice", "report", "evaluation", "journal")


def _item_payload(row: GymItem) -> dict:
    try:
        body = json.loads(row.body) if row.body else {}
    except (TypeError, ValueError):
        body = row.body or ""
    return {"id": row.id, "kind": row.kind, "user_id": row.user_id, "body": body}


def _staff_user(user: User) -> bool:
    return access.is_admin(user) or access.is_coach(user)


# ---------------------------------------------------------------------------
# Calendars. A named programme of dated workouts. An athlete follows one at a
# time and sees it live. Athletes and calendars are separate things: an athlete
# may follow no calendar, and deleting either one never deletes the other.
# ---------------------------------------------------------------------------
def _athlete_like(user: User) -> bool:
    return bool(user.team_id or "athlete" in user.roles or (user.role or "") in ("athlete", "student"))


def get_calendar(db: Session, calendar_id: Optional[int]) -> Optional[Calendar]:
    if not calendar_id:
        return None
    return db.query(Calendar).filter(Calendar.id == calendar_id).first()


def calendar_athletes(db: Session, calendar_id: int) -> List[User]:
    return db.query(User).filter(User.calendar_id == calendar_id).order_by(User.name.asc()).all()


def personal_calendar_for(db: Session, user: User, exclude_id: Optional[int] = None) -> Calendar:
    """A calendar named after the athlete that nobody else follows: reuse one, or make it. Not committed."""
    name = (user.name or user.email or "Athlete").strip()[:255]
    candidates = db.query(Calendar).filter(Calendar.gym_id == user.gym_id, Calendar.name == name).order_by(Calendar.id.asc()).all()
    for candidate in candidates:
        if candidate.id == exclude_id:
            continue
        others = db.query(User).filter(User.calendar_id == candidate.id, User.id != user.id).count()
        if others == 0:
            return candidate
    coach_id = None
    if user.team_id:
        team = db.query(Group).filter(Group.id == user.team_id).first()
        coach_id = team.coach_id if team else None
    calendar = Calendar(gym_id=user.gym_id, coach_id=coach_id, name=name)
    db.add(calendar)
    db.flush()
    return calendar


def ensure_personal_calendar(db: Session, user: Optional[User], commit: bool = True) -> Optional[Calendar]:
    """The calendar this athlete follows, made on first use."""
    if user is None:
        return None
    existing = get_calendar(db, user.calendar_id)
    if existing:
        return existing
    if not user.gym_id:
        return None
    calendar = personal_calendar_for(db, user)
    user.calendar_id = calendar.id
    if commit:
        db.commit()
    return calendar


def calendar_visible(
    db: Session,
    viewer: User,
    calendar: Optional[Calendar],
    athlete_ids: Optional[set] = None,
    followers: Optional[List[User]] = None,
) -> bool:
    """Admins see every calendar in the gym. A coach sees their own, and any that one of their athletes follows."""
    if not calendar or not viewer or not viewer.gym_id or calendar.gym_id != viewer.gym_id:
        return False
    if access.is_admin(viewer) or calendar.coach_id == viewer.id or viewer.calendar_id == calendar.id:
        return True
    if not access.is_coach(viewer):
        return False
    # Coaches in the gym share calendars unless the owner hid this one.
    if not calendar.hidden_from_coaches:
        return True
    return False


def require_calendar(db: Session, viewer: User, calendar_id: int) -> Calendar:
    calendar = get_calendar(db, calendar_id)
    if not calendar:
        raise HTTPException(status_code=404, detail="Calendar not found")
    if not calendar_visible(db, viewer, calendar):
        raise HTTPException(status_code=403, detail="You cannot open that calendar.")
    return calendar


def calendar_payload(
    db: Session,
    calendar: Calendar,
    athletes: Optional[List[User]] = None,
    days: Optional[int] = None,
    repeats: Optional[List[dict]] = None,
) -> dict:
    """A calendar for the app. list_calendars passes what it already read for all of them."""
    if repeats is None:
        repeats = recurring.for_calendars(db, [calendar.id]).get(calendar.id, [])
    if athletes is None:
        athletes = calendar_athletes(db, calendar.id)
    if days is None:
        days = db.query(WorkoutAssignment.scheduled_date).filter(
            WorkoutAssignment.calendar_id == calendar.id,
            WorkoutAssignment.scheduled_date != "",
            WorkoutAssignment.workout_id.notin_(recurring.questions_only_ids()),
        ).distinct().count()
    return {
        "id": calendar.id,
        "name": calendar.name,
        "coach_id": calendar.coach_id,
        "coach_name": calendar.coach.name if calendar.coach else "",
        "athlete_ids": [u.id for u in athletes],
        "athlete_names": [u.name for u in athletes],
        "athlete_count": len(athletes),
        "programmed_days": days,
        "hidden_from_coaches": bool(calendar.hidden_from_coaches),
        "recurring": repeats,
    }


def list_calendars(db: Session, viewer: User) -> List[dict]:
    access.require_gym(viewer)
    athlete_ids = set(access.athlete_ids_for(db, viewer)) if access.is_coach(viewer) else set()
    rows = db.query(Calendar).options(joinedload(Calendar.coach)).filter(
        Calendar.gym_id == viewer.gym_id
    ).order_by(Calendar.name.asc(), Calendar.id.asc()).all()
    ids = [c.id for c in rows]
    followers = {}
    days = {}
    if ids:
        for person in db.query(User).filter(User.calendar_id.in_(ids)).order_by(User.name.asc()).all():
            followers.setdefault(person.calendar_id, []).append(person)
        days = dict(db.query(
            WorkoutAssignment.calendar_id, func.count(func.distinct(WorkoutAssignment.scheduled_date))
        ).filter(
            WorkoutAssignment.calendar_id.in_(ids),
            WorkoutAssignment.scheduled_date != "",
            WorkoutAssignment.workout_id.notin_(recurring.questions_only_ids()),
        ).group_by(WorkoutAssignment.calendar_id).all())
    repeats = recurring.for_calendars(db, ids)
    listed = []
    for calendar in rows:
        if not calendar_visible(db, viewer, calendar, athlete_ids, followers.get(calendar.id, [])):
            continue
        shown = []
        for person in followers.get(calendar.id, []):
            # A hidden athlete stays off another coach's calendar list. The owner and admins still see them.
            if access.is_admin(viewer) or calendar.coach_id == viewer.id or access.can_see_user(db, viewer, person):
                shown.append(person)
        listed.append(calendar_payload(db, calendar, shown, days.get(calendar.id, 0), repeats.get(calendar.id, [])))
    return listed


def create_calendar(db: Session, viewer: User, name: str) -> Calendar:
    access.require_gym(viewer)
    if not _staff_user(viewer):
        raise HTTPException(status_code=403, detail="Only a coach can create a calendar.")
    clean = (name or "").strip()
    if not clean:
        raise HTTPException(status_code=400, detail="Name the calendar.")
    calendar = Calendar(gym_id=viewer.gym_id, coach_id=viewer.id, name=clean[:255])
    db.add(calendar)
    db.commit()
    db.refresh(calendar)
    return calendar


def _calendar_athlete(db: Session, viewer: User, user_id: int) -> User:
    user = get_user(db, user_id)
    if not user or user.gym_id != viewer.gym_id:
        raise HTTPException(status_code=404, detail="Athlete not found in this gym.")
    if not access.is_admin(viewer) and not access.can_see_user(db, viewer, user):
        raise HTTPException(status_code=403, detail="You cannot see that athlete.")
    return user


def update_calendar(db: Session, viewer: User, calendar_id: int, name: Optional[str] = None, athlete_ids: Optional[List[int]] = None) -> Calendar:
    """Rename, and set exactly who follows the calendar. An athlete taken off it follows no calendar."""
    calendar = require_calendar(db, viewer, calendar_id)
    if not _staff_user(viewer):
        raise HTTPException(status_code=403, detail="Only a coach can change a calendar.")
    if name is not None:
        clean = name.strip()
        if not clean:
            raise HTTPException(status_code=400, detail="Name the calendar.")
        calendar.name = clean[:255]
    if athlete_ids is not None:
        wanted = {int(uid) for uid in athlete_ids}
        current = {u.id: u for u in calendar_athletes(db, calendar.id)}
        for uid in sorted(wanted - set(current)):
            _calendar_athlete(db, viewer, uid).calendar_id = calendar.id
        for uid, user in current.items():
            if uid in wanted:
                continue
            _calendar_athlete(db, viewer, uid)
            user.calendar_id = None
    db.commit()
    db.refresh(calendar)
    return calendar


def set_athlete_hidden(db: Session, viewer: User, athlete_id: int, hidden: bool) -> dict:
    """Hide an athlete from the gym's other coaches, or show them again. Admins always see them."""
    access.require_gym(viewer)
    athlete = get_user(db, athlete_id)
    if not athlete or athlete.gym_id != viewer.gym_id or not athlete.is_athlete:
        raise HTTPException(status_code=404, detail="Athlete not found in this gym.")
    if not access.is_admin(viewer):
        access.assert_own_athlete(db, viewer, athlete)
    athlete.hidden_from_coaches = bool(hidden)
    db.commit()
    return {"id": athlete.id, "hidden_from_coaches": bool(athlete.hidden_from_coaches)}


def set_calendar_hidden(db: Session, viewer: User, calendar_id: int, hidden: bool) -> Calendar:
    """Hide a calendar from the gym's other coaches, or show it again. Admins always see it."""
    calendar = require_calendar(db, viewer, calendar_id)
    if not access.is_admin(viewer) and calendar.coach_id != viewer.id:
        raise HTTPException(status_code=403, detail="Only the coach who owns this calendar, or a gym admin, can hide it.")
    calendar.hidden_from_coaches = bool(hidden)
    db.commit()
    db.refresh(calendar)
    return calendar


def delete_calendar(db: Session, viewer: User, calendar_id: int) -> None:
    calendar = require_calendar(db, viewer, calendar_id)
    if not _staff_user(viewer):
        raise HTTPException(status_code=403, detail="Only a coach can delete a calendar.")
    if not access.is_admin(viewer) and calendar.coach_id != viewer.id:
        raise HTTPException(status_code=403, detail="Only the coach who owns this calendar, or a gym admin, can delete it.")
    # Anyone on it is left with no calendar until a coach gives them one. Their accounts and logs stay.
    for follower in calendar_athletes(db, calendar.id):
        follower.calendar_id = None
    db.query(WeekNote).filter(WeekNote.calendar_id == calendar.id).delete(synchronize_session="fetch")
    db.query(Phase).filter(Phase.calendar_id == calendar.id).delete(synchronize_session="fetch")
    db.query(JoinCode).filter(JoinCode.calendar_id == calendar.id).delete(synchronize_session="fetch")
    db.query(WorkoutAssignment).filter(WorkoutAssignment.calendar_id == calendar.id).delete(synchronize_session="fetch")
    recurring.forget(db, [calendar.id])
    db.delete(calendar)
    db.commit()


def migrate_to_calendars(db: Session, make_calendars: bool = True) -> None:
    """One-time move onto calendars; safe to run again.

    The app passes make_calendars only for a database that has none yet. After that a calendar is
    made when a coach makes one, never because an athlete or a group without one was given a day.

    An athlete with days still pinned to them from before calendars gets a personal
    calendar holding those days. An athlete with nothing left to move keeps no calendar,
    because following no calendar is allowed. A group's own days become a calendar named
    after the group that nobody follows yet: members already hold a copy of each group
    day, and any member missing a day gets one.
    """
    legacy_user_ids = {row.user_id for row in db.query(WorkoutAssignment.user_id).filter(
        WorkoutAssignment.calendar_id.is_(None), WorkoutAssignment.user_id.isnot(None)
    ).all()}
    legacy_user_ids |= {row.user_id for row in db.query(WeekNote.user_id).filter(
        WeekNote.calendar_id.is_(None), WeekNote.user_id.isnot(None)
    ).all()}
    legacy_group_ids = {row.group_id for row in db.query(WorkoutAssignment.group_id).filter(
        WorkoutAssignment.calendar_id.is_(None), WorkoutAssignment.group_id.isnot(None)
    ).all()}
    for gid in legacy_group_ids:
        group = get_group(db, gid)
        if group:
            legacy_user_ids |= {member.id for member in _group_athletes(db, group)}
    if legacy_user_ids and make_calendars:
        athletes = [u for u in db.query(User).filter(
            User.id.in_(legacy_user_ids), User.gym_id.isnot(None), User.calendar_id.is_(None)
        ).all() if _athlete_like(u)]
        for user in athletes:
            ensure_personal_calendar(db, user, commit=False)
        db.flush()

    direct = db.query(WorkoutAssignment).filter(
        WorkoutAssignment.calendar_id.is_(None), WorkoutAssignment.user_id.isnot(None)
    ).all()
    for row in direct:
        if row.user and row.user.calendar_id:
            row.calendar_id = row.user.calendar_id
    for note in db.query(WeekNote).filter(WeekNote.calendar_id.is_(None), WeekNote.user_id.isnot(None)).all():
        owner = get_user(db, note.user_id)
        if owner and owner.calendar_id:
            note.calendar_id = owner.calendar_id

    if not make_calendars:
        db.commit()
        return
    group_rows = db.query(WorkoutAssignment).filter(
        WorkoutAssignment.calendar_id.is_(None), WorkoutAssignment.group_id.isnot(None)
    ).all()
    group_notes = db.query(WeekNote).filter(WeekNote.calendar_id.is_(None), WeekNote.group_id.isnot(None)).all()
    by_group = {}
    for row in group_rows:
        by_group.setdefault(row.group_id, []).append(row)
    for gid in sorted(set(by_group) | {n.group_id for n in group_notes}):
        group = get_group(db, gid)
        if not group:
            continue
        calendar = Calendar(gym_id=group.gym_id, coach_id=group.coach_id, name=group.name)
        db.add(calendar)
        db.flush()
        members = _group_athletes(db, group)
        for row in by_group.get(gid, []):
            for member in members:
                if not member.calendar_id:
                    continue
                has_day = db.query(WorkoutAssignment).filter(
                    WorkoutAssignment.calendar_id == member.calendar_id,
                    WorkoutAssignment.scheduled_date == row.scheduled_date,
                ).first()
                if not has_day:
                    db.add(WorkoutAssignment(
                        workout_id=row.workout_id,
                        assigned_by_coach_id=row.assigned_by_coach_id,
                        user_id=member.id,
                        calendar_id=member.calendar_id,
                        scheduled_date=row.scheduled_date,
                        notes="From group calendar",
                    ))
            row.calendar_id = calendar.id
            row.group_id = None
        for note in group_notes:
            if note.group_id == gid:
                note.calendar_id = calendar.id
                note.group_id = None
    db.commit()


def _week_note_target(db: Session, viewer: User, user_id: Optional[int], group_id: Optional[int], calendar_id: Optional[int] = None) -> Tuple[Optional[int], Optional[int], Optional[int]]:
    """Check a coach may write notes on this calendar. Returns (user_id, group_id, calendar_id)."""
    access.require_gym(viewer)
    if not _staff_user(viewer):
        raise HTTPException(status_code=403, detail="Week notes are for coaches.")
    if sum(1 for value in (user_id, group_id, calendar_id) if value) != 1:
        raise HTTPException(status_code=400, detail="Pick one calendar, one athlete, or one team.")
    if calendar_id:
        return None, None, require_calendar(db, viewer, calendar_id).id
    if group_id:
        team = get_group(db, group_id)
        if not team:
            raise HTTPException(status_code=404, detail="Group not found")
        if team.gym_id != viewer.gym_id:
            raise HTTPException(status_code=403, detail="That group is in another gym.")
        return None, team.id, None
    target = get_user(db, user_id)
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    if not access.can_see_user(db, viewer, target):
        raise HTTPException(status_code=403, detail="You cannot view that athlete's calendar.")
    calendar = get_calendar(db, target.calendar_id)
    return target.id, None, (calendar.id if calendar else None)


def _week_note_query(db: Session, viewer: User, user_id: Optional[int], group_id: Optional[int], calendar_id: Optional[int] = None):
    uid, gid, cid = _week_note_target(db, viewer, user_id, group_id, calendar_id)
    query = db.query(WeekNote).filter(WeekNote.gym_id == viewer.gym_id)
    if cid:
        return query.filter(WeekNote.calendar_id == cid), uid, gid, cid
    if gid:
        return query.filter(WeekNote.group_id == gid, WeekNote.user_id.is_(None)), uid, gid, cid
    return query.filter(WeekNote.user_id == uid, WeekNote.group_id.is_(None)), uid, gid, cid


def list_week_notes(db: Session, viewer: User, user_id: Optional[int] = None, group_id: Optional[int] = None, calendar_id: Optional[int] = None) -> List[dict]:
    query, _, _, _ = _week_note_query(db, viewer, user_id, group_id, calendar_id)
    rows = query.order_by(WeekNote.week_start.asc()).all()
    return [_week_note_payload(r) for r in rows if any(_week_note_payload(r)[key].strip() for key in WEEK_NOTE_BOXES)]


# A week has one notes box, "body". For a short while it also had goals and schedule boxes (a
# phase still does): anything typed into those is shown as part of the notes, so none is lost.
WEEK_NOTE_BOXES = ("goals", "schedule", "body")


def _week_note_text(row: Optional[WeekNote]) -> str:
    if not row:
        return ""
    parts = []
    for label, text in (("Goals", row.goals), ("Schedule", row.schedule)):
        if (text or "").strip():
            parts.append(f"{label}:\n{text.strip()}")
    if (row.body or "").strip() or not parts:
        parts.append(row.body or "")
    return "\n\n".join(parts)


def _week_note_payload(row: WeekNote) -> dict:
    return {"week_start": row.week_start, "goals": "", "schedule": "", "body": _week_note_text(row)}


def save_week_note(
    db: Session,
    viewer: User,
    user_id: Optional[int],
    group_id: Optional[int],
    week_start: str,
    body: Optional[str],
    calendar_id: Optional[int] = None,
    goals: Optional[str] = None,
    schedule: Optional[str] = None,
) -> dict:
    """Save a week's notes. The text sent is the whole of it, so the older goals and schedule
    boxes, already folded into what was shown, are emptied. None keeps what is there."""
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", week_start or ""):
        raise HTTPException(status_code=400, detail="week_start must be YYYY-MM-DD.")
    query, uid, gid, cid = _week_note_query(db, viewer, user_id, group_id, calendar_id)
    row = query.filter(WeekNote.week_start == week_start).first()
    text = body if body is not None else _week_note_text(row)
    # A page opened before the change still sends its goals and schedule boxes: keep that text.
    extra = [f"{label}:\n{value.strip()}" for label, value in (("Goals", goals), ("Schedule", schedule)) if (value or "").strip()]
    if extra:
        text = "\n\n".join(extra + ([text] if (text or "").strip() else []))
    boxes = {"goals": "", "schedule": "", "body": text}
    boxes = {key: value or "" for key, value in boxes.items()}
    if not any(value.strip() for value in boxes.values()):
        if row:
            db.delete(row)
            db.commit()
        return {"week_start": week_start, "goals": "", "schedule": "", "body": ""}
    if not row:
        row = WeekNote(gym_id=viewer.gym_id, user_id=uid, group_id=gid, calendar_id=cid, week_start=week_start)
        db.add(row)
    for key, value in boxes.items():
        setattr(row, key, value)
    row.updated_by = viewer.id
    db.commit()
    return _week_note_payload(row)


PHASE_COLORS = ("#2f6fed", "#c2410c", "#15803d", "#7c3aed", "#b45309", "#0e7490", "#be185d", "#4d7c0f")


def _phase_query(db: Session, viewer: User, user_id: Optional[int], group_id: Optional[int], calendar_id: Optional[int] = None):
    """Phases sit on the same calendar a week note does, and only coaches see them."""
    uid, gid, cid = _week_note_target(db, viewer, user_id, group_id, calendar_id)
    query = db.query(Phase).filter(Phase.gym_id == viewer.gym_id)
    if cid:
        return query.filter(Phase.calendar_id == cid), uid, gid, cid
    if gid:
        return query.filter(Phase.group_id == gid, Phase.user_id.is_(None)), uid, gid, cid
    return query.filter(Phase.user_id == uid, Phase.group_id.is_(None)), uid, gid, cid


def list_phases(db: Session, viewer: User, user_id: Optional[int] = None, group_id: Optional[int] = None, calendar_id: Optional[int] = None) -> List[Phase]:
    query, _, _, _ = _phase_query(db, viewer, user_id, group_id, calendar_id)
    return query.order_by(Phase.start_date.asc(), Phase.id.asc()).all()


def _phase_fields(db: Session, query, body, ignore_id: Optional[int] = None) -> dict:
    name = (body.name or "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="Name the phase.")
    for value in (body.start_date, body.end_date):
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value or ""):
            raise HTTPException(status_code=400, detail="Phase dates must be YYYY-MM-DD.")
        try:
            datetime.strptime(value, "%Y-%m-%d")
        except ValueError:
            raise HTTPException(status_code=400, detail="Phase dates must be real dates.")
    start, end = sorted((body.start_date, body.end_date))
    clash = query.filter(Phase.start_date <= end, Phase.end_date >= start)
    if ignore_id is not None:
        clash = clash.filter(Phase.id != ignore_id)
    other = clash.order_by(Phase.start_date.asc()).first()
    if other:
        raise HTTPException(status_code=409, detail=f"Those days overlap {other.name}. A day sits in one phase at a time.")
    color = (body.color or "").strip()
    if not re.fullmatch(r"#[0-9a-fA-F]{6}", color):
        used = query.count()
        color = PHASE_COLORS[used % len(PHASE_COLORS)]
    return {
        "name": name[:120],
        "goals": getattr(body, "goals", "") or "",
        "schedule": getattr(body, "schedule", "") or "",
        "notes": body.notes or "",
        "color": color.lower(),
        "start_date": start,
        "end_date": end,
    }


def create_phase(db: Session, viewer: User, body) -> Phase:
    query, uid, gid, cid = _phase_query(db, viewer, body.user_id, body.group_id, body.calendar_id)
    fields = _phase_fields(db, query, body)
    row = Phase(gym_id=viewer.gym_id, user_id=uid, group_id=gid, calendar_id=cid, updated_by=viewer.id, **fields)
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


def update_phase(db: Session, viewer: User, phase_id: int, body) -> Phase:
    query, _, _, _ = _phase_query(db, viewer, body.user_id, body.group_id, body.calendar_id)
    row = query.filter(Phase.id == phase_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Phase not found on that calendar.")
    for key, value in _phase_fields(db, query, body, ignore_id=row.id).items():
        setattr(row, key, value)
    row.updated_by = viewer.id
    db.commit()
    db.refresh(row)
    return row


def delete_phase(db: Session, viewer: User, phase_id: int) -> None:
    access.require_gym(viewer)
    if not _staff_user(viewer):
        raise HTTPException(status_code=403, detail="Phases are for coaches.")
    row = db.query(Phase).filter(Phase.id == phase_id, Phase.gym_id == viewer.gym_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Phase not found.")
    # The same check a read makes: a coach who cannot open the calendar cannot clear its phases.
    # A phase on an athlete's own calendar carries both ids; the calendar is the one to check.
    if row.calendar_id:
        _week_note_target(db, viewer, None, None, row.calendar_id)
    else:
        _week_note_target(db, viewer, row.user_id, row.group_id, None)
    db.delete(row)
    db.commit()


QUESTION_TYPES = ("scale", "yes_no", "text")
DEFAULT_QUESTIONS = (
    ("How did you sleep last night?", "scale"),
    ("How is your body feeling today?", "scale"),
    ("How excited are you to train today?", "scale"),
    ("Anything specific we should know?", "text"),
)


def canonical_question_type(value: str) -> str:
    text = re.sub(r"[^a-z0-9]+", "_", (value or "").strip().lower()).strip("_")
    if text in ("scale", "1_10", "1_10_scale", "scale_1_10"):
        return "scale"
    if text in ("yes_no", "yesno", "yes_or_no"):
        return "yes_no"
    if text in ("text", "free_text", "freetext"):
        return "text"
    return ""


SCALE_LOWEST, SCALE_HIGHEST = -1000, 1000
QUESTION_NOTE_MAX = 500


def list_questions(db: Session, viewer: User) -> List[Question]:
    """The questions this gym's coaches have written. No other gym's are ever shown."""
    if not viewer.gym_id:
        return []
    return db.query(Question).filter(Question.gym_id == viewer.gym_id).order_by(Question.id.asc()).all()


def _question_fields(body, row: Optional[Question] = None) -> dict:
    """The question as it will be saved. What the request leaves out keeps the row's value."""
    def given(name, default):
        value = getattr(body, name, None)
        if value is not None:
            return value
        return getattr(row, name) if row is not None else default

    text = " ".join((body.text or "").split())
    kind = canonical_question_type(body.answer_type)
    if not text:
        raise HTTPException(status_code=400, detail="Write the question.")
    if not kind:
        raise HTTPException(status_code=400, detail="An answer is a scale, yes or no, or free text.")
    fields = {
        "text": text[:500],
        "answer_type": kind,
        "note": str(given("note", "")).strip()[:QUESTION_NOTE_MAX],
        "scale_min": 1,
        "scale_max": 10,
        "scale_low": "",
        "scale_high": "",
        # A scale or a yes/no is always answered; a written answer may be optional.
        "required": bool(given("required", True)) if kind == "text" else True,
    }
    if kind == "scale":
        low, high = int(given("scale_min", 1)), int(given("scale_max", 10))
        if low < SCALE_LOWEST or high > SCALE_HIGHEST:
            raise HTTPException(status_code=400, detail=f"A scale stays between {SCALE_LOWEST} and {SCALE_HIGHEST}.")
        if low >= high:
            raise HTTPException(status_code=400, detail="The scale's highest number must be above its lowest.")
        fields.update(
            scale_min=low,
            scale_max=high,
            scale_low=str(given("scale_low", "")).strip()[:60],
            scale_high=str(given("scale_high", "")).strip()[:60],
        )
    return fields


def _require_staff(viewer: User, what: str) -> None:
    if not _staff_user(viewer):
        raise HTTPException(status_code=403, detail=f"Only a coach can {what}.")


def create_question(db: Session, viewer: User, body) -> Question:
    _require_staff(viewer, "write questions")
    access.require_gym(viewer)
    fields = _question_fields(body)
    # Asking for a question the gym already has, answered the same way, gives that one back.
    for same in db.query(Question).filter(
        Question.gym_id == viewer.gym_id, func.lower(Question.text) == fields["text"].lower()
    ).order_by(Question.id.asc()).all():
        if all(getattr(same, key) == value for key, value in fields.items() if key != "text"):
            return same
    row = Question(gym_id=viewer.gym_id, created_by=viewer.id, **fields)
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


def _gym_question(db: Session, viewer: User, question_id: int) -> Question:
    row = db.query(Question).filter(Question.id == question_id, Question.gym_id == viewer.gym_id).first() if viewer.gym_id else None
    if not row:
        raise HTTPException(status_code=404, detail="Question not found.")
    return row


def update_question(db: Session, viewer: User, question_id: int, body) -> Question:
    _require_staff(viewer, "edit questions")
    row = _gym_question(db, viewer, question_id)
    for key, value in _question_fields(body, row).items():
        setattr(row, key, value)
    db.commit()
    db.refresh(row)
    return row


def question_use(db: Session, question_id: int) -> int:
    return db.query(QuestionnaireItem).filter(QuestionnaireItem.question_id == question_id).count()


def delete_question(db: Session, viewer: User, question_id: int) -> None:
    _require_staff(viewer, "delete questions")
    row = _gym_question(db, viewer, question_id)
    used = question_use(db, question_id)
    if used:
        raise HTTPException(
            status_code=409,
            detail=f"That question is in {used} questionnaire{'' if used == 1 else 's'}. Take it out of them first.",
        )
    db.delete(row)
    db.commit()


def _questionnaire_questions(db: Session, viewer: User, question_ids) -> List[int]:
    ids = [int(qid) for qid in (question_ids or [])]
    if not ids:
        raise HTTPException(status_code=400, detail="Add a question to the questionnaire.")
    if len(set(ids)) != len(ids):
        raise HTTPException(status_code=400, detail="A questionnaire asks each question once.")
    found = {row.id for row in db.query(Question.id).filter(Question.id.in_(ids), Question.gym_id == viewer.gym_id).all()}
    if any(qid not in found for qid in ids):
        raise HTTPException(status_code=400, detail="Questionnaires are built from questions you have created.")
    return ids


def _set_questionnaire_items(db: Session, exercise: Exercise, ids: List[int]) -> None:
    db.query(QuestionnaireItem).filter(QuestionnaireItem.exercise_id == exercise.id).delete(synchronize_session="fetch")
    db.flush()
    for index, qid in enumerate(ids):
        db.add(QuestionnaireItem(exercise_id=exercise.id, question_id=qid, order_index=index))


def create_questionnaire(db: Session, viewer: User, body) -> Exercise:
    _require_staff(viewer, "build questionnaires")
    access.require_gym(viewer)
    name = (body.name or "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="Name the questionnaire.")
    if library.find_by_name(db, viewer.gym_id, name):
        raise HTTPException(status_code=400, detail="Something in the library already has that name.")
    ids = _questionnaire_questions(db, viewer, body.question_ids)
    exercise = Exercise(name=name, gym_id=viewer.gym_id, category="Questionnaire", default_sets=1, default_reps="1", completion_only=False, created_by=viewer.id)
    db.add(exercise)
    db.flush()
    _set_questionnaire_items(db, exercise, ids)
    db.commit()
    db.expire(exercise)
    return exercise


def update_questionnaire(db: Session, viewer: User, exercise_id: int, body) -> Exercise:
    _require_staff(viewer, "build questionnaires")
    exercise = db.query(Exercise).filter(Exercise.id == exercise_id, Exercise.gym_id == viewer.gym_id).first() if viewer.gym_id else None
    if not exercise or "question" not in (exercise.category or "").lower():
        raise HTTPException(status_code=404, detail="Questionnaire not found.")
    name = (body.name or "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="Name the questionnaire.")
    if library.find_by_name(db, viewer.gym_id, name, ignore_id=exercise.id):
        raise HTTPException(status_code=400, detail="Something in the library already has that name.")
    if name != exercise.name:
        library.require_identity_edit(viewer, exercise)
    ids = _questionnaire_questions(db, viewer, body.question_ids)
    exercise.name = name
    _set_questionnaire_items(db, exercise, ids)
    db.commit()
    db.expire(exercise)
    return exercise


def _seed_questionnaire_items(db: Session, exercise: Exercise) -> None:
    """Start a questionnaire that has no questions: its old prompt lines if it had any, else the standard four."""
    lines = [" ".join(line.split()) for line in (exercise.default_notes or "").split("\n")]
    wanted = [(line[:500], "text") for line in lines if line] or list(DEFAULT_QUESTIONS)
    seen = set()
    index = 0
    for text, kind in wanted:
        question = db.query(Question).filter(
            Question.text == text, Question.answer_type == kind,
            Question.gym_id == exercise.gym_id if exercise.gym_id else Question.gym_id.is_(None),
        ).first()
        if not question:
            question = Question(text=text, answer_type=kind, gym_id=exercise.gym_id)
            db.add(question)
            db.flush()
        if question.id in seen:
            continue
        seen.add(question.id)
        db.add(QuestionnaireItem(exercise_id=exercise.id, question_id=question.id, order_index=index))
        index += 1
    db.flush()


def backfill_questionnaire_questions(db: Session) -> None:
    """Questionnaires used to be a fixed list of prompts. Give each one real questions; safe to run again."""
    rows = db.query(Exercise).filter(Exercise.category.ilike("%question%")).all()
    changed = False
    for exercise in rows:
        if exercise.question_items:
            continue
        _seed_questionnaire_items(db, exercise)
        changed = True
    if changed:
        db.commit()


def session_for_writer(db: Session, viewer: User, session_id: int) -> WorkoutSession:
    """The session, if the viewer is its athlete or can see that athlete (their coach, a gym admin)."""
    session = db.query(WorkoutSession).filter(WorkoutSession.id == session_id).first()
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    owner = get_user(db, session.user_id) if session.user_id else None
    if not owner or not access.can_see_user(db, viewer, owner):
        raise HTTPException(status_code=403, detail="You cannot change that session.")
    return session


def set_session_duration(db: Session, viewer: User, session_id: int, minutes: Optional[int]) -> WorkoutSession:
    """Minutes the athlete says the workout took. None clears it."""
    session = session_for_writer(db, viewer, session_id)
    if minutes is not None and not 1 <= minutes <= 600:
        raise HTTPException(status_code=400, detail="Duration must be between 1 and 600 minutes.")
    session.duration_minutes = minutes
    db.commit()
    db.refresh(session)
    return session


def personal_bests(db: Session, viewer: User, user_id: Optional[int] = None) -> List[dict]:
    """Heaviest logged set per athlete and exercise. Ties go to the set with more reps."""
    if user_id is not None:
        target = get_user(db, user_id)
        if not target or not access.can_see_user(db, viewer, target):
            raise HTTPException(status_code=403, detail="You cannot see that athlete.")
        people = [target]
    else:
        people = access.visible_users(db, viewer)
    by_id = {p.id: p for p in people}
    if not by_id:
        return []
    rows = (
        db.query(SetLog, WorkoutSession, WorkoutExercise, Exercise, Workout)
        .join(WorkoutSession, SetLog.session_id == WorkoutSession.id)
        .join(WorkoutExercise, SetLog.workout_exercise_id == WorkoutExercise.id)
        .join(Exercise, WorkoutExercise.exercise_id == Exercise.id)
        .join(Workout, WorkoutSession.workout_id == Workout.id)
        .filter(WorkoutSession.user_id.in_(list(by_id)), SetLog.weight > 0)
        .all()
    )
    best = {}
    for log, session, _we, exercise, workout in rows:
        key = (session.user_id, exercise.id)
        reps = log.reps or 0
        current = best.get(key)
        if current and (log.weight, reps) <= (current["weight"], current["reps"]):
            continue
        person = by_id[session.user_id]
        logged = log.logged_at or session.start_time
        best[key] = {
            "user_id": person.id,
            "user_name": person.name or person.email or "",
            "exercise_id": exercise.id,
            "exercise_name": exercise.name,
            "weight": log.weight,
            "reps": reps,
            "date": workout.calendar_date or eastern_date_iso(logged),
            "load_unit": "lbs" if str(person.load_unit or "").lower() == "lbs" else "kg",
        }
    return sorted(best.values(), key=lambda row: (row["user_name"].lower(), row["exercise_name"].lower()))


def list_gym_items(db: Session, user: User, kind: Optional[str] = None) -> List[dict]:
    access.require_gym(user)
    if kind and kind not in ITEM_KINDS:
        raise HTTPException(status_code=400, detail="Unknown item.")
    query = db.query(GymItem).filter(GymItem.gym_id == user.gym_id)
    if kind:
        query = query.filter(GymItem.kind == kind)
    rows = query.order_by(GymItem.id.asc()).all()
    staff = _staff_user(user)
    visible = []
    for row in rows:
        if row.kind == "journal":
            if row.user_id != user.id:
                continue
        elif not staff:
            continue
        visible.append(_item_payload(row))
    return visible


def create_gym_item(db: Session, user: User, kind: str, body) -> dict:
    access.require_gym(user)
    if kind not in ITEM_KINDS:
        raise HTTPException(status_code=400, detail="Unknown item.")
    if kind != "journal" and not _staff_user(user):
        raise HTTPException(status_code=403, detail="Athlete accounts do not have coach tools.")
    row = GymItem(
        gym_id=user.gym_id,
        user_id=user.id if kind == "journal" else None,
        kind=kind,
        body=json.dumps(body if body is not None else {}),
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return _item_payload(row)


def _owned_item(db: Session, user: User, item_id: int) -> GymItem:
    access.require_gym(user)
    row = db.query(GymItem).filter(GymItem.id == item_id, GymItem.gym_id == user.gym_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Item not found.")
    if row.kind == "journal":
        if row.user_id != user.id:
            raise HTTPException(status_code=403, detail="That journal entry belongs to someone else.")
    elif not _staff_user(user):
        raise HTTPException(status_code=403, detail="Athlete accounts do not have coach tools.")
    return row


def update_gym_item(db: Session, user: User, item_id: int, body) -> dict:
    row = _owned_item(db, user, item_id)
    row.body = json.dumps(body if body is not None else {})
    db.commit()
    db.refresh(row)
    return _item_payload(row)


def delete_gym_item(db: Session, user: User, item_id: int) -> None:
    row = _owned_item(db, user, item_id)
    db.delete(row)
    db.commit()


def hidden_exercise_ids(db: Session, user: User) -> List[int]:
    rows = db.query(CoachHiddenExercise).filter(CoachHiddenExercise.user_id == user.id).all()
    return sorted(row.exercise_id for row in rows)


def hidden_chain_ids(db: Session, user: User) -> List[int]:
    rows = db.query(CoachHiddenChain).filter(CoachHiddenChain.user_id == user.id).all()
    return sorted(row.chain_id for row in rows)


def _require_library_coach(user: User) -> None:
    access.require_gym(user)
    if not _staff_user(user):
        raise HTTPException(status_code=403, detail="Athlete accounts do not have coach tools.")


def _hide_exercise_row(db: Session, user: User, exercise_id: int) -> None:
    existing = db.query(CoachHiddenExercise).filter(
        CoachHiddenExercise.user_id == user.id,
        CoachHiddenExercise.exercise_id == exercise_id,
    ).first()
    if not existing:
        db.add(CoachHiddenExercise(user_id=user.id, exercise_id=exercise_id))


def _hide_chain_row(db: Session, user: User, chain_id: int) -> None:
    existing = db.query(CoachHiddenChain).filter(
        CoachHiddenChain.user_id == user.id,
        CoachHiddenChain.chain_id == chain_id,
    ).first()
    if not existing:
        db.add(CoachHiddenChain(user_id=user.id, chain_id=chain_id))


def hide_exercise_for_coach(db: Session, user: User, exercise_id: int) -> dict:
    """Hide an exercise in this coach's library only. Days that already use it keep it."""
    _require_library_coach(user)
    exercise = library.find_visible(db, user, exercise_id)
    if not exercise:
        raise HTTPException(status_code=404, detail="Exercise not found.")
    _hide_exercise_row(db, user, exercise_id)
    db.commit()
    return {"exercise_id": exercise_id}


def unhide_exercise_for_coach(db: Session, user: User, exercise_id: int) -> dict:
    _require_library_coach(user)
    db.query(CoachHiddenExercise).filter(
        CoachHiddenExercise.user_id == user.id,
        CoachHiddenExercise.exercise_id == exercise_id,
    ).delete()
    db.commit()
    return {"exercise_id": exercise_id}


def hide_chain_for_coach(db: Session, user: User, chain_id: int) -> dict:
    """Hide a chain in this coach's library only. Days that already use it keep their block."""
    _require_library_coach(user)
    library.chain_in_gym(user, db.query(ExerciseChain).filter(ExerciseChain.id == chain_id).first())
    _hide_chain_row(db, user, chain_id)
    db.commit()
    return {"chain_id": chain_id}


def unhide_chain_for_coach(db: Session, user: User, chain_id: int) -> dict:
    _require_library_coach(user)
    db.query(CoachHiddenChain).filter(
        CoachHiddenChain.user_id == user.id,
        CoachHiddenChain.chain_id == chain_id,
    ).delete()
    db.commit()
    return {"chain_id": chain_id}


def migrate_hidden_to_coaches(db: Session) -> int:
    """Copy each gym-wide hidden exercise to every coach and admin in that gym, once."""
    rows = db.query(GymHiddenExercise).all()
    if not rows:
        return 0
    staff_by_gym = {}
    moved = 0
    for row in rows:
        if row.gym_id not in staff_by_gym:
            people = db.query(User).filter(User.gym_id == row.gym_id).all()
            staff_by_gym[row.gym_id] = [person for person in people if _staff_user(person)]
        for person in staff_by_gym[row.gym_id]:
            _hide_exercise_row(db, person, row.exercise_id)
            db.flush()
            moved += 1
        db.delete(row)
    db.commit()
    return moved


def _coach_programming(db: Session, coach: User):
    """Assignments in this coach's own programming: calendars they created, calendars their
    athletes follow, and anything assigned straight to those athletes or to teams they lead."""
    athlete_ids = set(access.athlete_ids_for(db, coach))
    if access.is_athlete(coach):
        athlete_ids.add(coach.id)
    calendar_ids = {
        row.id for row in db.query(Calendar.id).filter(Calendar.gym_id == coach.gym_id, Calendar.coach_id == coach.id).all()
    }
    if athlete_ids:
        for row in db.query(User.calendar_id).filter(User.id.in_(athlete_ids), User.calendar_id.isnot(None)).all():
            calendar_ids.add(row.calendar_id)
    team_ids = {team.id for team in access.leads_teams(db, coach)}
    clauses = []
    if calendar_ids:
        clauses.append(WorkoutAssignment.calendar_id.in_(calendar_ids))
    if athlete_ids:
        clauses.append(WorkoutAssignment.user_id.in_(athlete_ids))
    if team_ids:
        clauses.append(WorkoutAssignment.group_id.in_(team_ids))
    if not clauses:
        return [], set()
    assignments = db.query(WorkoutAssignment).join(Workout, Workout.id == WorkoutAssignment.workout_id).filter(
        or_(Workout.gym_id == coach.gym_id, Workout.gym_id.is_(None)),
        or_(*clauses),
    ).all()
    return assignments, athlete_ids


def _programming_rows(db: Session, coach: User, row_filter):
    """Workout exercises matching row_filter inside this coach's programming, with who they reach."""
    assignments, _ = _coach_programming(db, coach)
    by_workout = {}
    for assignment in assignments:
        by_workout.setdefault(assignment.workout_id, []).append(assignment)
    if not by_workout:
        return [], set(), set()
    rows = db.query(WorkoutExercise).filter(
        WorkoutExercise.workout_id.in_(list(by_workout.keys())),
        row_filter,
    ).all()
    workout_ids = {row.workout_id for row in rows}
    reached = set()
    calendar_ids = set()
    group_ids = set()
    for workout_id in workout_ids:
        for assignment in by_workout.get(workout_id, []):
            if assignment.user_id:
                reached.add(assignment.user_id)
            if assignment.calendar_id:
                calendar_ids.add(assignment.calendar_id)
            if assignment.group_id:
                group_ids.add(assignment.group_id)
    if calendar_ids:
        for person in db.query(User.id).filter(User.calendar_id.in_(calendar_ids)).all():
            reached.add(person.id)
    if group_ids:
        for person in db.query(User.id).filter(User.team_id.in_(group_ids)).all():
            reached.add(person.id)
    return rows, workout_ids, reached


def _logged_set_count(db: Session, row_ids: List[int]) -> int:
    if not row_ids:
        return 0
    return db.query(SetLog).filter(
        SetLog.workout_exercise_id.in_(row_ids),
        or_(SetLog.completed == True, SetLog.weight != 0, SetLog.reps != 0),
    ).count()


def workout_exercise_logged_sets(db: Session, row_id: int) -> dict:
    touched = db.query(SetLog).filter(
        SetLog.workout_exercise_id == row_id,
        or_(SetLog.completed == True, SetLog.weight != 0, SetLog.reps != 0),
    ).all()
    session_ids = {log.session_id for log in touched}
    athletes = set()
    if session_ids:
        for session in db.query(WorkoutSession.user_id).filter(WorkoutSession.id.in_(session_ids)).all():
            athletes.add(session.user_id)
    return {"days": 1 if touched else 0, "athletes": len(athletes), "logged_sets": len(touched)}


def _programming_use(db: Session, coach: User, row_filter) -> dict:
    rows, workout_ids, reached = _programming_rows(db, coach, row_filter)
    return {
        "days": len(workout_ids),
        "athletes": len(reached),
        "logged_sets": _logged_set_count(db, [row.id for row in rows]),
    }


def _remove_from_programming(db: Session, coach: User, row_filter) -> dict:
    rows, workout_ids, reached = _programming_rows(db, coach, row_filter)
    result = {
        "days": len(workout_ids),
        "athletes": len(reached),
        "logged_sets": _logged_set_count(db, [row.id for row in rows]),
        "workout_ids": sorted(workout_ids),
    }
    for row in rows:
        db.delete(row)
    db.flush()
    for workout_id in workout_ids:
        left = db.query(WorkoutExercise.id).filter(WorkoutExercise.workout_id == workout_id).count()
        if not left:
            workout = db.query(Workout).filter(Workout.id == workout_id).first()
            if workout:
                workout.title = "Rest"
    return result


def exercise_programming_use(db: Session, coach: User, exercise_id: int) -> dict:
    _require_library_coach(coach)
    return _programming_use(db, coach, WorkoutExercise.exercise_id == exercise_id)


def remove_exercise_from_programming(db: Session, coach: User, exercise_id: int) -> dict:
    """Take an exercise off every day in this coach's programming, past and future, with the
    sets athletes logged on it. PRs stay, and so does the shared exercise: other coaches keep it."""
    _require_library_coach(coach)
    exercise = library.find_visible(db, coach, exercise_id)
    if not exercise:
        raise HTTPException(status_code=404, detail="Exercise not found.")
    result = _remove_from_programming(db, coach, WorkoutExercise.exercise_id == exercise_id)
    if library.is_questionnaire(exercise.category):
        recurring.forget(db, [row["id"] for row in list_calendars(db, coach)], exercise_id)
    _hide_exercise_row(db, coach, exercise_id)
    db.commit()
    return result


def _chain_rows_filter(chain_id: int):
    return and_(WorkoutExercise.chain_id == chain_id, WorkoutExercise.chain_instance != "")


def chain_programming_use(db: Session, coach: User, chain_id: int) -> dict:
    _require_library_coach(coach)
    library.chain_in_gym(coach, db.query(ExerciseChain).filter(ExerciseChain.id == chain_id).first())
    return _programming_use(db, coach, _chain_rows_filter(chain_id))


def remove_chain_from_programming(db: Session, coach: User, chain_id: int) -> dict:
    """Take a chain's blocks off every day in this coach's programming, and hide the chain for them."""
    _require_library_coach(coach)
    library.chain_in_gym(coach, db.query(ExerciseChain).filter(ExerciseChain.id == chain_id).first())
    result = _remove_from_programming(db, coach, _chain_rows_filter(chain_id))
    _hide_chain_row(db, coach, chain_id)
    db.commit()
    return result


def get_gym_activity(db: Session, viewer: User) -> dict:
    """Return real sessions, athlete notes, leaderboard tonnage, and KPIs for the viewer's gym."""
    if not viewer.gym_id:
        return {"sessions": [], "leaderboard": [], "kpis": {"programmed_days": 0, "total_exercises": 0, "total_athletes": 0, "completed_sessions": 0}}

    if access.is_admin(viewer):
        athletes = [u for u in db.query(User).filter(User.gym_id == viewer.gym_id).all() if u.team_id or "athlete" in u.roles]
        team_ids = [t.id for t in db.query(Group).filter(Group.gym_id == viewer.gym_id).all()]
    elif access.is_coach(viewer):
        by_id = {u.id: u for u in access.shared_athletes_for(db, viewer)}
        if access.is_athlete(viewer):
            by_id[viewer.id] = viewer
        athletes = list(by_id.values())
        team_ids = [t.id for t in access.leads_teams(db, viewer)]
    else:
        athletes = [viewer]
        team_ids = [viewer.team_id] if viewer.team_id else []

    athlete_ids = [a.id for a in athletes]
    user_map = {a.id: a for a in athletes}

    sessions = db.query(WorkoutSession).filter(
        WorkoutSession.user_id.in_(athlete_ids or [-1])
    ).order_by(desc(WorkoutSession.start_time), desc(WorkoutSession.id)).limit(50).all()

    session_items = []
    tonnage_by_user = {aid: 0.0 for aid in athlete_ids}
    sets_by_user = {aid: 0 for aid in athlete_ids}
    completed_sessions_by_user = {aid: 0 for aid in athlete_ids}

    for s in sessions:
        u = user_map.get(s.user_id) or get_user(db, s.user_id)
        w = s.workout
        s_tonnage = 0.0
        s_sets = 0
        s_reps = 0
        for log in s.set_logs:
            if _log_counts_toward_tonnage(log, s):
                s_sets += 1
                s_reps += int(log.reps or 0)
                s_tonnage += float(log.weight or 0.0) * float(log.reps or 0.0)
        if s.user_id in tonnage_by_user:
            tonnage_by_user[s.user_id] += s_tonnage
            sets_by_user[s.user_id] += s_sets
            if (s.completed or s_sets > 0) and not recurring.questions_only(w):
                completed_sessions_by_user[s.user_id] += 1
        session_items.append({
            "id": s.id,
            "workout_id": s.workout_id,
            "workout_title": w.title if w else "Workout",
            "user_id": s.user_id,
            "user_name": u.name if u else "Athlete",
            "date": eastern_date_iso(s.start_time),
            "completed": bool(s.completed),
            "athlete_note": s.athlete_note or "",
            "coach_note": s.notes or "",
            "completed_sets": s_sets,
            "total_reps": s_reps,
            "tonnage": round(s_tonnage, 1),
            "duration_minutes": s.duration_minutes,
        })

    pr_counts = {}
    for pr in db.query(PersonalRecord).filter(PersonalRecord.user_id.in_(athlete_ids or [-1])).all():
        pr_counts[pr.user_id] = pr_counts.get(pr.user_id, 0) + 1

    leaderboard = []
    for a in athletes:
        leaderboard.append({
            "user_id": a.id,
            "name": a.name,
            "team_name": a.team_name or "No group",
            "tonnage": round(tonnage_by_user.get(a.id, 0.0), 1),
            "completed_sessions": completed_sessions_by_user.get(a.id, 0),
            "completed_sets": sets_by_user.get(a.id, 0),
            "pr_count": pr_counts.get(a.id, 0),
        })
    leaderboard.sort(key=lambda r: (r["tonnage"], r["completed_sets"], r["pr_count"]), reverse=True)

    assign_clauses = []
    if athlete_ids:
        assign_clauses.append(WorkoutAssignment.user_id.in_(athlete_ids))
        calendar_ids = sorted({a.calendar_id for a in athletes if a.calendar_id})
        if calendar_ids:
            assign_clauses.append(WorkoutAssignment.calendar_id.in_(calendar_ids))
    if team_ids:
        assign_clauses.append(WorkoutAssignment.group_id.in_(team_ids))
    assignments = db.query(WorkoutAssignment).filter(or_(*assign_clauses)).all() if assign_clauses else []
    total_ex = sum(len(a.workout.exercises) for a in assignments if a.workout)

    return {
        "sessions": session_items,
        "leaderboard": leaderboard,
        "kpis": {
            "programmed_days": sum(1 for a in assignments if not recurring.questions_only(a.workout)),
            "total_exercises": total_ex,
            "total_athletes": len(athletes),
            "completed_sessions": sum(completed_sessions_by_user.values()),
        },
    }


def remove_athlete(db: Session, actor: User, user_id: int) -> str:
    access.require_gym(actor)
    athlete = get_user(db, user_id)
    if not athlete or athlete.gym_id != actor.gym_id:
        raise HTTPException(status_code=404, detail="Athlete not found in this gym.")
    if access.is_admin(actor):
        pass
    else:
        access.assert_own_athlete(db, actor, athlete)
    block = access.coach_removal_block(db, athlete)
    if block:
        raise HTTPException(status_code=409, detail=block)
    if athlete.is_admin or athlete.is_coach:
        if athlete.team_id:
            team = db.query(Group).filter(Group.id == athlete.team_id).first()
            if team and athlete in team.members:
                team.members.remove(athlete)
        athlete.team_id = None
        athlete.is_athlete = False
        if athlete.role == "athlete":
            athlete.role = "admin" if athlete.is_admin else "coach"
        db.commit()
        return "demoted"
    athlete.calendar_id = None
    db.delete(athlete)
    db.commit()
    return "deleted"


def move_team(db: Session, admin: User, team_id: int, coach_id: int) -> Group:
    access.require_admin(admin)
    team = get_group(db, team_id)
    coach = get_user(db, coach_id)
    if not team or team.gym_id != admin.gym_id:
        raise HTTPException(status_code=404, detail="Team not found in this gym.")
    if not coach or coach.gym_id != admin.gym_id:
        raise HTTPException(status_code=404, detail="Coach not found in this gym.")
    if "coach" not in coach.roles and "admin" not in coach.roles:
        raise HTTPException(status_code=400, detail="That person is not a coach in this gym.")
    if "coach" not in coach.roles:
        coach.is_coach = True
    team.coach_id = coach.id
    db.commit()
    db.refresh(team)
    team.member_count = len(team.members)
    return team


def latest_athlete_note(db: Session, user_id: int) -> str:
    row = db.query(WorkoutSession).filter(
        WorkoutSession.user_id == user_id,
        WorkoutSession.athlete_note.isnot(None),
        WorkoutSession.athlete_note != "",
    ).order_by(desc(WorkoutSession.id)).first()
    return row.athlete_note if row else ""

def person_payloads(db: Session, people: List[User]) -> List[dict]:
    """People for the app, in a fixed handful of queries however many there are."""
    if not people:
        return []
    ids = [p.id for p in people]
    led = {}
    for team in db.query(Group).filter(Group.coach_id.in_(ids)).order_by(Group.name.asc()).all():
        led.setdefault(team.coach_id, []).append(team.name)
    team_ids = {p.team_id for p in people if p.team_id}
    team_names = dict(db.query(Group.id, Group.name).filter(Group.id.in_(team_ids)).all()) if team_ids else {}
    calendar_ids = {p.calendar_id for p in people if p.calendar_id}
    calendar_names = dict(db.query(Calendar.id, Calendar.name).filter(Calendar.id.in_(calendar_ids)).all()) if calendar_ids else {}
    # Each person's most recent note: the newest session that has one.
    newest = db.query(func.max(WorkoutSession.id)).filter(
        WorkoutSession.user_id.in_(ids),
        WorkoutSession.athlete_note.isnot(None),
        WorkoutSession.athlete_note != "",
    ).group_by(WorkoutSession.user_id)
    notes = dict(db.query(WorkoutSession.user_id, WorkoutSession.athlete_note).filter(WorkoutSession.id.in_(newest)).all())
    sharing = health_data.sharing_ids(db, ids)
    return [{
        "id": user.id,
        "name": user.name,
        "email": user.email,
        "roles": list(user.roles),
        "shares_health": user.id in sharing,
        "team_id": user.team_id,
        "team_name": team_names.get(user.team_id),
        "load_unit": "lbs" if str(getattr(user, "load_unit", "") or "").lower() == "lbs" else "kg",
        "distance_unit": normalize_distance_unit(getattr(user, "distance_unit", None)),
        "led_teams": led.get(user.id, []),
        "latest_note": notes.get(user.id, ""),
        "calendar_id": user.calendar_id,
        "calendar_name": calendar_names.get(user.calendar_id),
        "link_sign_in": bool(getattr(user, "link_sign_in", False)),
        "reminder_time": getattr(user, "reminder_time", "") or "",
        "hidden_from_coaches": bool(getattr(user, "hidden_from_coaches", False)),
    } for user in people]


def person_payload(db: Session, user: User) -> dict:
    return person_payloads(db, [user])[0]


# A logo is a small image kept as a data: URL. The page shrinks it before sending, so anything
# near this size is not one of ours.
LOGO_MAX_CHARS = 300_000
LOGO_TYPES = ("data:image/png;base64,", "data:image/jpeg;base64,", "data:image/webp;base64,")


def gym_brand(db: Session, user: User) -> dict:
    if not user.gym_id:
        return {"gym_name": "", "logo": ""}
    row = db.query(Gym.name, Gym.logo).filter(Gym.id == user.gym_id).first()
    return {"gym_name": (row[0] if row else "") or "", "logo": (row[1] if row else "") or ""}


def set_gym_logo(db: Session, user: User, logo: str) -> dict:
    logo = (logo or "").strip()
    if logo:
        kind = next((t for t in LOGO_TYPES if logo.startswith(t)), None)
        if not kind:
            raise HTTPException(status_code=400, detail="The logo has to be a PNG, JPEG or WebP image.")
        if len(logo) > LOGO_MAX_CHARS:
            raise HTTPException(status_code=400, detail="That image is too large for a logo.")
        try:
            base64.b64decode(logo[len(kind):], validate=True)
        except (binascii.Error, ValueError):
            raise HTTPException(status_code=400, detail="That image could not be read.")
    gym = db.query(Gym).filter(Gym.id == user.gym_id).first()
    if not gym:
        raise HTTPException(status_code=404, detail="Gym not found.")
    gym.logo = logo
    db.commit()
    return {"gym_name": gym.name or "", "logo": logo}


def gym_context(db: Session, user: User) -> dict:
    access.require_gym(user)
    gym = db.query(Gym).filter(Gym.id == user.gym_id).first()
    if access.is_admin(user):
        people = db.query(User).filter(User.gym_id == user.gym_id).order_by(User.name.asc()).all()
        coaches = [p for p in people if "coach" in p.roles]
        athletes = [p for p in people if p.team_id or "athlete" in p.roles]
        teams = db.query(Group).filter(Group.gym_id == user.gym_id).order_by(Group.name.asc()).all()
    elif access.is_coach(user):
        coaches = [user]
        by_id = {p.id: p for p in access.shared_athletes_for(db, user)}
        unassigned = db.query(User).filter(
            User.gym_id == user.gym_id,
            User.team_id.is_(None),
            or_(User.is_athlete.is_(True), User.role.in_(("athlete", "student"))),
        ).all()
        for person in unassigned:
            if person.id in access.athlete_ids_for(db, user) or not person.hidden_from_coaches:
                by_id[person.id] = person
        if access.is_athlete(user):
            by_id[user.id] = user
        athletes = sorted(by_id.values(), key=lambda person: (person.name or "").lower())
        teams = db.query(Group).filter(Group.gym_id == user.gym_id).order_by(Group.name.asc()).all()
    else:
        raise HTTPException(status_code=403, detail="Athlete accounts do not have coach tools.")
    codes = list_join_codes(db, user)
    team_ids = [t.id for t in teams]
    team_sizes = dict(db.query(User.team_id, func.count(User.id)).filter(
        User.team_id.in_(team_ids)
    ).group_by(User.team_id).all()) if team_ids else {}
    return {
        "gym_id": gym.id,
        "gym_name": gym.name,
        "coaches": person_payloads(db, coaches),
        "athletes": person_payloads(db, [p for p in athletes if p.id != user.id or "athlete" in p.roles]),
        "teams": [{
            "id": t.id,
            "name": t.name,
            "coach_id": t.coach_id,
            "coach_name": t.coach.name if t.coach else "",
            "athlete_count": team_sizes.get(t.id, 0),
        } for t in teams],
        "codes": [{
            "id": c.id,
            "code": c.code,
            "kind": c.kind,
            "gym_id": c.gym_id,
            "team_id": c.team_id,
            "team_name": c.team.name if c.team else None,
            "calendar_id": c.calendar_id,
            "calendar_name": c.calendar_name,
        } for c in codes],
        "workouts": gym_workout_summaries(db, user),
        "items": list_gym_items(db, user),
        "hidden_exercise_ids": hidden_exercise_ids(db, user),
        "hidden_chain_ids": hidden_chain_ids(db, user),
        "calendars": list_calendars(db, user),
    }


def assign_workout_to_athlete(db: Session, coach: User, athlete_id: int, title: str, scheduled_date: str, exercise_name: str, sets: int, reps: str, weight: str, notes: str):
    athlete = get_user(db, athlete_id)
    if not access.is_admin(coach) and not access.can_see_user(db, coach, athlete):
        raise HTTPException(status_code=403, detail="You cannot program that athlete.")
    exercise = library.find_by_name(db, coach.gym_id, exercise_name)
    if not exercise:
        exercise = Exercise(name=exercise_name, category="Strength", gym_id=library.gym_for_new(db, coach, "Strength", exercise_name))
        db.add(exercise)
        db.flush()
    workout = Workout(
        title=title.strip() or "Workout",
        program_name="wourkout",
        scheduled_date=scheduled_date,
        calendar_date=scheduled_date,
        week_number=1,
        day_of_week="",
        description=notes or "",
        created_by_coach_id=coach.id,
        gym_id=coach.gym_id,
    )
    db.add(workout)
    db.flush()
    db.add(WorkoutExercise(
        workout_id=workout.id,
        exercise_id=exercise.id,
        superset_group="A",
        order_index=0,
        prescription_text=f"{sets or 3} X {reps or '5'}",
        prescribed_sets=sets or 3,
        target_reps=reps or "5",
        target_weight=weight or "0",
        rest_seconds=90,
    ))
    assignment = WorkoutAssignment(
        workout_id=workout.id,
        assigned_by_coach_id=coach.id,
        user_id=athlete.id,
        scheduled_date=scheduled_date,
        notes=notes or "",
    )
    db.add(assignment)
    db.commit()
    db.refresh(assignment)
    assignment.workout_title = workout.title
    assignment.target_name = f"Client: {athlete.name}"
    return assignment


def _sets_to_finish(exercise_row) -> int:
    """How many done sets finish this exercise; 0 when there is nothing to log (a note)."""
    category = ((exercise_row.exercise.category if exercise_row.exercise else "") or "").strip().lower()
    if category in ("note", "notes"):
        return 0
    notes = exercise_row.notes or ""
    flags = ""
    fewest = 0
    for line in notes.splitlines():
        if line.startswith("Flags:"):
            flags = line[len("Flags:"):]
        elif line.startswith("SetsMin:"):
            # A range of sets ("3-5"): the row holds the most, this line the fewest that finish it.
            try:
                fewest = int(line[len("SetsMin:"):].strip())
            except ValueError:
                fewest = 0
    # A circuit, a questionnaire, and a read-and-tick block are each logged as one tick.
    if "circuit" in category or "question" in category or "textOnly" in flags.split(","):
        return 1
    most = max(1, exercise_row.prescribed_sets or 1)
    return fewest if 0 < fewest < most else most


def workout_progress(workout, session) -> dict:
    """Exercises finished out of exercises to do, from the sets the athlete ticked done."""
    done_sets = {}
    for log in (session.set_logs if session else []):
        if log.completed:
            done_sets.setdefault(log.workout_exercise_id, set()).add(log.set_number)
    total = 0
    done = 0
    for row in (workout.exercises if workout else []):
        need = _sets_to_finish(row)
        if not need:
            continue
        total += 1
        if len(done_sets.get(row.id, ())) >= need:
            done += 1
    return {"items_total": total, "items_done": done, "started": bool(done_sets)}


def athlete_progress(db: Session, viewer: User, user_id: int, start: str, end: str) -> List[dict]:
    """How far along an athlete is on each scheduled day from start to end, one row per day.

    For the dots in Workout Entry. An athlete reads their own; a coach, their athletes'.
    """
    person = db.query(User).filter(User.id == user_id).first()
    if viewer.id != user_id:
        access.require_staff_of(db, viewer, person, "That athlete is not on a team you lead.")
    days = {}
    for row in schedule_for_athlete(db, person, start=start, end=end, with_workouts=True):
        if not row["exercise_count"]:
            continue
        day = days.setdefault(row["scheduled_date"], {
            "date": row["scheduled_date"], "items_total": 0, "items_done": 0, "started": False, "questions_only": True,
        })
        day["items_total"] += row["items_total"]
        day["items_done"] += row["items_done"]
        day["started"] = day["started"] or row["started"]
        # A day with only a questionnaire is never a missed workout.
        day["questions_only"] = day["questions_only"] and recurring.questions_only(row["workout"])
    return [days[date] for date in sorted(days)]


def schedule_for_athlete(
    db: Session,
    user: User,
    start: Optional[str] = None,
    end: Optional[str] = None,
    workout_id: Optional[int] = None,
    with_workouts: bool = False,
) -> List[dict]:
    """The athlete's scheduled days, optionally only from start to end (YYYY-MM-DD) or only one
    workout. with_workouts adds each day's full workout, so the app needs no request per day.

    Everything is read in a fixed handful of queries, however many days there are.
    """
    if "athlete" not in user.roles and (user.role or "") not in ("athlete", "student"):
        raise HTTPException(status_code=403, detail="Only an athlete can open their schedule.")
    loads = (
        _assignment_loads(),
        joinedload(WorkoutAssignment.coach),
        joinedload(WorkoutAssignment.group).joinedload(Group.coach),
    )

    def scoped(query):
        query = _in_window(query, start, end)
        if workout_id is not None:
            query = query.filter(WorkoutAssignment.workout_id == workout_id)
        return query.options(*loads)

    direct = scoped(db.query(WorkoutAssignment).filter(_athlete_rows_clause(user))).all()
    team_rows = []
    if user.team_id:
        team_rows = scoped(db.query(WorkoutAssignment).filter(WorkoutAssignment.group_id == user.team_id)).all()

    assignments = []
    seen = set()
    for assignment in direct + team_rows:
        key = (assignment.workout_id, assignment.scheduled_date, assignment.user_id or 0, assignment.group_id or 0)
        if key in seen:
            continue
        seen.add(key)
        assignments.append(assignment)

    # The athlete's latest session on each workout, with its set logs.
    latest = {}
    workout_ids = sorted({a.workout_id for a in assignments})
    if workout_ids:
        sessions = db.query(WorkoutSession).filter(
            WorkoutSession.user_id == user.id,
            WorkoutSession.workout_id.in_(workout_ids),
        ).options(selectinload(WorkoutSession.set_logs)).order_by(desc(WorkoutSession.id)).all()
        for session in sessions:
            latest.setdefault(session.workout_id, session)

    rows = []
    for assignment in assignments:
        workout = assignment.workout
        session = latest.get(assignment.workout_id)
        coach = assignment.coach
        if not coach and assignment.group and assignment.group.coach:
            coach = assignment.group.coach
        row = {
            "assignment_id": assignment.id,
            "workout_id": assignment.workout_id,
            "title": workout.title if workout else "",
            "scheduled_date": assignment.scheduled_date,
            "coach_name": coach.name if coach else "",
            "athlete_note": (session.athlete_note or "") if session else "",
            "exercise_count": len(workout.exercises) if workout else 0,
            **workout_progress(workout, session),
        }
        if with_workouts:
            row["workout"] = workout
        rows.append(row)
    rows.sort(key=lambda r: (r["scheduled_date"], r["assignment_id"]))
    return rows


def athlete_note_session(db: Session, user: User, workout_id: int) -> WorkoutSession:
    """The athlete's session on one of their workouts, started if they have none yet."""
    if "athlete" not in user.roles and (user.role or "") not in ("athlete", "student"):
        raise HTTPException(status_code=403, detail="Only an athlete can write a note on their workout.")
    clauses = [_athlete_rows_clause(user)]
    if user.team_id:
        clauses.append(WorkoutAssignment.group_id == user.team_id)
    allowed = db.query(WorkoutAssignment).filter(
        WorkoutAssignment.workout_id == workout_id,
        or_(*clauses)
    ).first()
    if not allowed:
        raise HTTPException(status_code=403, detail="That workout is not on your schedule.")
    session = db.query(WorkoutSession).filter(
        WorkoutSession.workout_id == workout_id,
        WorkoutSession.user_id == user.id
    ).order_by(desc(WorkoutSession.id)).first()
    if not session:
        session = WorkoutSession(workout_id=workout_id, user_id=user.id, athlete_note="")
        db.add(session)
        db.flush()
    return session


def write_athlete_note(db: Session, user: User, workout_id: int, note: str) -> WorkoutSession:
    session = athlete_note_session(db, user, workout_id)
    session.athlete_note = note.strip()
    db.commit()
    db.refresh(session)
    return session


def athlete_can_read_workout(db: Session, user: User, workout_id: int) -> bool:
    if user.gym_id:
        workout = db.query(Workout).filter(Workout.id == workout_id).first()
        if workout and workout.gym_id and workout.gym_id != user.gym_id:
            return False
    clauses = [_athlete_rows_clause(user)]
    if user.team_id:
        clauses.append(WorkoutAssignment.group_id == user.team_id)
    hit = db.query(WorkoutAssignment).filter(
        WorkoutAssignment.workout_id == workout_id,
        or_(*clauses)
    ).first()
    return hit is not None


def scope_assignments(db: Session, viewer: Optional[User], rows: List[WorkoutAssignment]) -> List[WorkoutAssignment]:
    if viewer is None:
        return rows
    if not viewer.gym_id:
        return [row for row in rows if row.user_id == viewer.id]
    own_athlete = "athlete" in viewer.roles
    staff = "coach" in viewer.roles or "admin" in viewer.roles
    if own_athlete and not staff:
        return [
            row for row in rows
            if row.user_id == viewer.id
            or (viewer.team_id and row.group_id == viewer.team_id)
            or (viewer.calendar_id and row.calendar_id == viewer.calendar_id)
        ]
    ids = set(access.shared_athlete_ids_for(db, viewer) if not access.is_admin(viewer) else access.athlete_ids_for(db, viewer))
    team_ids = {t.id for t in access.leads_teams(db, viewer)}
    if own_athlete:
        ids.add(viewer.id)
    calendar_ids = {c["id"] for c in list_calendars(db, viewer)} if viewer.gym_id else set()
    scoped = []
    for row in rows:
        if row.user_id and row.user_id in ids:
            scoped.append(row)
        elif row.group_id and row.group_id in team_ids:
            scoped.append(row)
        elif row.calendar_id and row.calendar_id in calendar_ids:
            scoped.append(row)
        elif own_athlete and viewer.team_id and row.group_id == viewer.team_id:
            scoped.append(row)
    return scoped


