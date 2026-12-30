import hashlib
import hmac
import html
import os
import logging
import re
from contextlib import asynccontextmanager
from datetime import datetime
from typing import List, Optional
from pydantic import BaseModel
from fastapi import FastAPI, Depends, HTTPException, Query, Request, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, PlainTextResponse, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from sqlalchemy import func, inspect, text

from app.config import settings
from app.database import Base, engine, get_db, SessionLocal
from app.models import Calendar, Workout, Exercise
from app import access
from app import library
from app.schemas import (
    ExerciseResponse, ExerciseCreate, ExerciseUpdate,
    WorkoutResponse, WorkoutDetailResponse, WorkoutCreate, WorkoutUpdate,
    WorkoutSessionResponse, WorkoutSessionDetailResponse,
    SetLogResponse, SetLogBase,
    PersonalRecordResponse, PersonalRecordCreate, PersonalRecordUpdate,
    CopyWeekRequest, RescheduleWorkoutRequest, CalendarDayResponse,
    AddWorkoutToDayRequest, SaveProgramTemplateRequest,
    UserResponse, UserCreate, UserUpdate, ContactConsent, DeleteAccount, HealthSharing, HealthUpload,
    GroupResponse, GroupCreate, GroupUpdate,
    WorkoutAssignmentResponse, WorkoutAssignmentCreate, ProgramAssignmentCreate,
    CoachComplianceReport,
    AuthConfigResponse, UserRegister, UserLogin, Token,
    PasswordResetRequest, PasswordResetConfirm, PasswordChange, ProfileUpdate, SupabaseAuthSync, LinkSignInRequest,
    ViewSwitch, GymCreate, JoinCodeCreate, JoinCodeRedeem, JoinCodeResponse,
    GymContext, GymMemberCreate, GymMemberCreated, MoveTeamRequest, ExerciseImportRequest, ExerciseImportResponse, LoginInviteRequest, LoginInviteResponse,
    GymSavedItem, GymItemCreate, GymItemUpdate, HideExerciseRequest, HideChainRequest,
    ProgrammingUse, ProgrammingRemoved,
    CoachAssignRequest, AthleteNoteRequest, ScheduleItem,
    BulkAthleteUploadRequest, BulkAthleteUploadResponse, CalendarScheduleEntry,
    ChainResponse, ChainWrite, ChainEditRequest, ChainEditResponse, ChainFoldRequest,
    WeekNoteEntry, WeekNoteWrite, PersonalBest, SessionDurationWrite,
    PhaseWrite, PhaseResponse, QuestionWrite, QuestionResponse, QuestionnaireWrite,
    CalendarCreate, CalendarUpdate, CalendarResponse,
)
from app import crud
from app import journal
from app import notify
from app import questionnaires
from app import recurring
from app import links
from app import programs
from app import handouts
from app import quick_add
from app import teambuildr
from app import health_data
from app import invoices
from app.schemas import InvoiceSettingsWrite, InvoicePlanWrite, InvoiceSendWrite, InvoiceStatusWrite
from app.schemas import HandoutDescription, HandoutDescriptions, HandoutDescriptionWrite, HandoutDraft, GymFeatures, GymFeaturesWrite, QuickAddAsk, QuickAddAnswer, DayProgress
from app.schemas import GymBrand, GymBrandWrite, AthleteReminderUpdate, LinkSignIn, ProgramLinkRequest, ProgramLinkResponse, SavedProgramWrite, SavedProgramUpdate, SavedProgramResponse
from app.schemas import RecurringWrite, RecurringResponse
from app.schemas import ExerciseNoteWrite, SessionMessageWrite, NotificationsRead, NotificationSettingsWrite, QuestionFlagWrite, QuestionnaireNotifyWrite

logger = logging.getLogger(__name__)

# A date in a query string, YYYY-MM-DD. Schedules are stored and compared in this form.
DATE_PATTERN = r"^\d{4}-\d{2}-\d{2}$"

def ensure_schema_migrations():
    """Add columns create_all will not add onto tables that already exist.

    Postgres rejects an integer default on a boolean column, and it rejects
    COALESCE of a boolean with an integer. Either statement aborts the
    transaction and rolls back every earlier ALTER,
    so the next login SELECT asks for role columns that were never created.
    Each statement commits on its own, and boolean defaults use FALSE/TRUE.
    """
    try:
        inspector = inspect(engine)
        tables = inspector.get_table_names()
    except Exception as exc:
        logger.warning(f"Schema migration notice: {exc}")
        return

    statements = []
    if "users" in tables:
        cols = {c["name"] for c in inspector.get_columns("users")}
        additions = (
            ("password_hash", "VARCHAR(255)"),
            ("supabase_uid", "VARCHAR(128)"),
            ("username", "VARCHAR(100)"),
            ("is_active", "BOOLEAN DEFAULT TRUE"),
            ("is_admin", "BOOLEAN DEFAULT FALSE"),
            ("is_coach", "BOOLEAN DEFAULT FALSE"),
            ("is_athlete", "BOOLEAN DEFAULT FALSE"),
            ("gym_id", "INTEGER"),
            ("team_id", "INTEGER"),
            ("load_unit", "VARCHAR(8) DEFAULT 'kg'"),
            ("distance_unit", "VARCHAR(16) DEFAULT 'm'"),
            ("calendar_id", "INTEGER"),
            ("password_is_temporary", "BOOLEAN DEFAULT FALSE"),
            ("reset_hash", "VARCHAR(255)"),
            ("reset_sent_at", "TIMESTAMP"),
            ("reset_count", "INTEGER DEFAULT 0 NOT NULL"),
            ("welcome_sent_at", "TIMESTAMP"),
            # A patient who opens their workouts from an emailed link, and the last day a
            # workout reminder went to them.
            ("link_sign_in", "BOOLEAN DEFAULT FALSE"),
            ("reminded_on", "VARCHAR(32) DEFAULT ''"),
            # An athlete's own reminder time: '' follows their coach's, 'HH:MM', or 'off'.
            ("reminder_time", "VARCHAR(5) DEFAULT ''"),
            ("hidden_from_coaches", "BOOLEAN DEFAULT FALSE"),
            ("contact_consent_at", "TIMESTAMP"),
            ("contact_declined_at", "TIMESTAMP"),
        )
        for name, ddl in additions:
            if name not in cols:
                statements.append(f"ALTER TABLE users ADD COLUMN {name} {ddl}")
        statements.extend((
            "UPDATE users SET is_admin = COALESCE(is_admin, FALSE)",
            "UPDATE users SET is_coach = COALESCE(is_coach, FALSE)",
            "UPDATE users SET is_athlete = COALESCE(is_athlete, FALSE)",
            "UPDATE users SET password_is_temporary = COALESCE(password_is_temporary, FALSE)",
            "UPDATE users SET link_sign_in = COALESCE(link_sign_in, FALSE)",
            "UPDATE users SET reminded_on = COALESCE(reminded_on, '')",
            "UPDATE users SET reminder_time = COALESCE(reminder_time, '')",
            "UPDATE users SET hidden_from_coaches = COALESCE(hidden_from_coaches, FALSE)",
            "UPDATE users SET is_admin = TRUE WHERE LOWER(COALESCE(role, '')) = 'admin' AND is_admin = FALSE",
            "UPDATE users SET is_coach = TRUE WHERE LOWER(COALESCE(role, '')) = 'coach' AND is_coach = FALSE",
            "UPDATE users SET is_athlete = TRUE WHERE LOWER(COALESCE(role, '')) IN ('athlete', 'student') AND is_athlete = FALSE",
            "UPDATE users SET load_unit = 'kg' WHERE load_unit IS NULL OR load_unit = ''",
            "UPDATE users SET distance_unit = 'm' WHERE distance_unit IS NULL OR distance_unit = ''",
        ))
        # Older databases stored only the date. A slot is "YYYY-MM-DD HH:MM".
        if not str(engine.url).startswith("sqlite"):
            statements.append("ALTER TABLE users ALTER COLUMN reminded_on TYPE VARCHAR(32)")

    if "join_codes" in tables and "calendar_id" not in {c["name"] for c in inspector.get_columns("join_codes")}:
        statements.append("ALTER TABLE join_codes ADD COLUMN calendar_id INTEGER REFERENCES calendars(id) ON DELETE CASCADE")
        statements.append("CREATE INDEX IF NOT EXISTS ix_join_codes_calendar_id ON join_codes (calendar_id)")

    if "gyms" in tables:
        gym_cols = {c["name"] for c in inspector.get_columns("gyms")}
        for name, ddl in (
            ("handouts_enabled", "BOOLEAN DEFAULT FALSE"),
            ("ai_drafts_on", "VARCHAR(10) DEFAULT ''"),
            ("ai_drafts_count", "INTEGER DEFAULT 0"),
            ("quick_add_enabled", "BOOLEAN DEFAULT FALSE"),
            ("ai_adds_on", "VARCHAR(10) DEFAULT ''"),
            ("ai_adds_count", "INTEGER DEFAULT 0"),
            ("logo", "TEXT DEFAULT ''"),
            ("billing", "TEXT DEFAULT ''"),
            ("invoice_seq", "INTEGER DEFAULT 0"),
        ):
            if name not in gym_cols:
                statements.append(f"ALTER TABLE gyms ADD COLUMN {name} {ddl}")
        statements.extend((
            "UPDATE gyms SET handouts_enabled = COALESCE(handouts_enabled, FALSE)",
            "UPDATE gyms SET ai_drafts_on = COALESCE(ai_drafts_on, '')",
            "UPDATE gyms SET ai_drafts_count = COALESCE(ai_drafts_count, 0)",
            "UPDATE gyms SET quick_add_enabled = COALESCE(quick_add_enabled, FALSE)",
            "UPDATE gyms SET ai_adds_on = COALESCE(ai_adds_on, '')",
            "UPDATE gyms SET ai_adds_count = COALESCE(ai_adds_count, 0)",
            "UPDATE gyms SET logo = COALESCE(logo, '')",
            "UPDATE gyms SET billing = COALESCE(billing, '')",
            "UPDATE gyms SET invoice_seq = COALESCE(invoice_seq, 0)",
        ))

    if "exercise_descriptions" in tables:
        dcols = {c["name"] for c in inspector.get_columns("exercise_descriptions")}
        for name in ("image_mid_url", "image_end_url"):
            if name not in dcols:
                statements.append(f"ALTER TABLE exercise_descriptions ADD COLUMN {name} VARCHAR(500) DEFAULT ''")
            statements.append(f"UPDATE exercise_descriptions SET {name} = COALESCE({name}, '')")

    if "groups" in tables:
        gcols = {c["name"] for c in inspector.get_columns("groups")}
        if "gym_id" not in gcols:
            statements.append("ALTER TABLE groups ADD COLUMN gym_id INTEGER")
        if not str(engine.url).startswith("sqlite"):
            statements.append("DROP INDEX IF EXISTS ix_groups_name")
            statements.append("CREATE INDEX IF NOT EXISTS ix_groups_name ON groups (name)")

    if "calendars" in tables:
        cal_cols = {c["name"] for c in inspector.get_columns("calendars")}
        if "hidden_from_coaches" not in cal_cols:
            statements.append("ALTER TABLE calendars ADD COLUMN hidden_from_coaches BOOLEAN DEFAULT FALSE")
        statements.append("UPDATE calendars SET hidden_from_coaches = COALESCE(hidden_from_coaches, FALSE)")

    if "workouts" in tables:
        wcols = {c["name"] for c in inspector.get_columns("workouts")}
        if "gym_id" not in wcols:
            statements.append("ALTER TABLE workouts ADD COLUMN gym_id INTEGER")

    if "workout_assignments" in tables:
        acols = {c["name"] for c in inspector.get_columns("workout_assignments")}
        if "calendar_id" not in acols:
            statements.append("ALTER TABLE workout_assignments ADD COLUMN calendar_id INTEGER")

    if "week_notes" in tables:
        ncols = {c["name"] for c in inspector.get_columns("week_notes")}
        if "calendar_id" not in ncols:
            statements.append("ALTER TABLE week_notes ADD COLUMN calendar_id INTEGER")
        for name in ("goals", "schedule"):
            if name not in ncols:
                statements.append(f"ALTER TABLE week_notes ADD COLUMN {name} TEXT DEFAULT ''")

    if "phases" in tables:
        pcols = {c["name"] for c in inspector.get_columns("phases")}
        for name in ("goals", "schedule"):
            if name not in pcols:
                statements.append(f"ALTER TABLE phases ADD COLUMN {name} TEXT DEFAULT ''")

    if "session_messages" in tables:
        mcols = {c["name"] for c in inspector.get_columns("session_messages")}
        if "workout_exercise_id" not in mcols:
            statements.append("ALTER TABLE session_messages ADD COLUMN workout_exercise_id INTEGER")
        if "from_athlete" not in mcols:
            statements.append("ALTER TABLE session_messages ADD COLUMN from_athlete BOOLEAN")

    if "workout_sessions" in tables:
        scols = {c["name"] for c in inspector.get_columns("workout_sessions")}
        if "athlete_note" not in scols:
            statements.append("ALTER TABLE workout_sessions ADD COLUMN athlete_note TEXT DEFAULT ''")
        if "duration_minutes" not in scols:
            statements.append("ALTER TABLE workout_sessions ADD COLUMN duration_minutes INTEGER")

    if "set_logs" in tables:
        lcols = {c["name"] for c in inspector.get_columns("set_logs")}
        if "rest_seconds" not in lcols:
            statements.append("ALTER TABLE set_logs ADD COLUMN rest_seconds INTEGER DEFAULT 0")
        if "details" not in lcols:
            statements.append("ALTER TABLE set_logs ADD COLUMN details TEXT DEFAULT ''")

    if "exercises" in tables:
        ecols = {c["name"] for c in inspector.get_columns("exercises")}
        exercise_additions = (
            ("default_sets", "INTEGER DEFAULT 1"),
            ("default_reps", "VARCHAR(50) DEFAULT '1'"),
            ("default_load", "VARCHAR(50) DEFAULT ''"),
            ("default_rest", "VARCHAR(50) DEFAULT ''"),
            ("default_tempo", "VARCHAR(50) DEFAULT ''"),
            ("default_velocity", "VARCHAR(50) DEFAULT ''"),
            ("default_power", "VARCHAR(50) DEFAULT ''"),
            ("default_pct", "VARCHAR(50) DEFAULT ''"),
            ("default_rest_rep", "VARCHAR(50) DEFAULT ''"),
            ("default_distance", "VARCHAR(50) DEFAULT ''"),
            ("default_time", "VARCHAR(50) DEFAULT ''"),
            ("intensity_kind", "VARCHAR(20) DEFAULT ''"),
            ("intensity_value", "VARCHAR(20) DEFAULT ''"),
            ("default_stations", "TEXT DEFAULT ''"),
            ("completion_only", "BOOLEAN DEFAULT FALSE"),
            # Who added it.
            ("created_by", "INTEGER REFERENCES users(id) ON DELETE SET NULL"),
            # The one gym that has it. Empty means the shared list.
            ("gym_id", "INTEGER REFERENCES gyms(id) ON DELETE CASCADE"),
            # The shared exercise a gym's own version stands in for.
            ("replaces_id", "INTEGER REFERENCES exercises(id) ON DELETE SET NULL"),
        )
        added_sets = "default_sets" not in ecols
        for name, ddl in exercise_additions:
            if name not in ecols:
                statements.append(f"ALTER TABLE exercises ADD COLUMN {name} {ddl}")
        if added_sets:
            statements.append(
                "UPDATE exercises SET default_sets = 1, default_reps = '1' "
                "WHERE LOWER(COALESCE(category, '')) LIKE '%circuit%' "
                "OR LOWER(COALESCE(category, '')) LIKE '%question%'"
            )

        # A name used to be unique across every gym. It is now unique in the shared list and
        # within each gym. The new indexes go in before the old one comes out.
        statements.append("CREATE UNIQUE INDEX IF NOT EXISTS uq_exercises_shared_name ON exercises (name) WHERE gym_id IS NULL")
        statements.append("CREATE UNIQUE INDEX IF NOT EXISTS uq_exercises_gym_name ON exercises (gym_id, name)")
        statements.append("CREATE INDEX IF NOT EXISTS ix_exercises_gym_id ON exercises (gym_id)")
        statements.append("CREATE INDEX IF NOT EXISTS ix_exercises_replaces_id ON exercises (replaces_id)")
        constraints = {c["name"] for c in inspector.get_unique_constraints("exercises") if c["column_names"] == ["name"] and c["name"]}
        for name in constraints:
            statements.append(f'ALTER TABLE exercises DROP CONSTRAINT IF EXISTS "{name}"')
        for index in inspector.get_indexes("exercises"):
            if index["unique"] and index["column_names"] == ["name"] and index["name"] not in constraints | {"uq_exercises_shared_name"}:
                statements.append(f'DROP INDEX IF EXISTS "{index["name"]}"')
                statements.append("CREATE INDEX IF NOT EXISTS ix_exercises_name ON exercises (name)")

    if "questions" in tables:
        qcols = {c["name"] for c in inspector.get_columns("questions")}
        for name, ddl in (
            ("gym_id", "INTEGER REFERENCES gyms(id) ON DELETE CASCADE"),
            ("note", "TEXT DEFAULT '' NOT NULL"),
            ("scale_min", "INTEGER DEFAULT 1 NOT NULL"),
            ("scale_max", "INTEGER DEFAULT 10 NOT NULL"),
            ("scale_low", "VARCHAR(60) DEFAULT '' NOT NULL"),
            ("scale_high", "VARCHAR(60) DEFAULT '' NOT NULL"),
            ("required", "BOOLEAN DEFAULT TRUE NOT NULL"),
        ):
            if name not in qcols:
                statements.append(f"ALTER TABLE questions ADD COLUMN {name} {ddl}")
        statements.append("CREATE INDEX IF NOT EXISTS ix_questions_gym_id ON questions (gym_id)")

    if "workout_exercises" in tables:
        wecols = {c["name"] for c in inspector.get_columns("workout_exercises")}
        chain_columns = (
            ("chain_id", "INTEGER"),
            ("chain_instance", "VARCHAR(64) DEFAULT ''"),
            ("chain_name", "VARCHAR(255) DEFAULT ''"),
            ("chain_kind", "VARCHAR(32) DEFAULT ''"),
            ("chain_order", "INTEGER DEFAULT 0"),
            ("recurring_id", "INTEGER"),
        )
        for name, ddl in chain_columns:
            if name not in wecols:
                statements.append(f"ALTER TABLE workout_exercises ADD COLUMN {name} {ddl}")
        statements.append("CREATE INDEX IF NOT EXISTS ix_workout_exercises_recurring_id ON workout_exercises (recurring_id)")
        fold_columns = (
            ("chain_coach_open", "BOOLEAN DEFAULT FALSE"),
            ("chain_athlete_open", "BOOLEAN DEFAULT FALSE"),
        )
        for name, ddl in fold_columns:
            if name not in wecols:
                statements.append(f"ALTER TABLE workout_exercises ADD COLUMN {name} {ddl}")

    if "exercise_chains" in tables:
        ccols = {c["name"] for c in inspector.get_columns("exercise_chains")}
        # Chains belong to a gym. Older chains are given one at startup (library.assign_chains_to_gyms).
        for name, ddl in (
            ("gym_id", "INTEGER REFERENCES gyms(id) ON DELETE CASCADE"),
            ("created_by", "INTEGER REFERENCES users(id) ON DELETE SET NULL"),
        ):
            if name not in ccols:
                statements.append(f"ALTER TABLE exercise_chains ADD COLUMN {name} {ddl}")

    if "exercise_chain_members" in tables:
        mcols = {c["name"] for c in inspector.get_columns("exercise_chain_members")}
        member_columns = (
            ("sets", "INTEGER"),
            ("reps", "VARCHAR(50)"),
            ("notes", "TEXT"),
            ("time", "VARCHAR(50)"),
            ("distance", "VARCHAR(50)"),
            ("per_side", "BOOLEAN DEFAULT FALSE"),
        )
        for name, ddl in member_columns:
            if name not in mcols:
                statements.append(f"ALTER TABLE exercise_chain_members ADD COLUMN {name} {ddl}")

    if "personal_records" in tables:
        cols = {c["name"] for c in inspector.get_columns("personal_records")}
        if "user_id" not in cols:
            statements.append(
                "ALTER TABLE personal_records ADD COLUMN user_id INTEGER REFERENCES users(id) ON DELETE CASCADE"
            )

    # Postgres does not index a foreign key on its own, and create_all adds no index to a table
    # that already exists. Without these, every set save and schedule read scans the whole
    # table. Names match what index=True gives a new database, so both end up the same.
    for table, column in INDEXED_COLUMNS:
        if table in tables:
            statements.append(f"CREATE INDEX IF NOT EXISTS ix_{table}_{column} ON {table} ({column})")

    for statement in statements:
        try:
            with engine.begin() as conn:
                conn.execute(text(statement))
        except Exception as exc:
            logger.warning(f"Schema migration notice: {exc}")

INDEXED_COLUMNS = (
    ("set_logs", "session_id"),
    ("set_logs", "workout_exercise_id"),
    ("workout_sessions", "workout_id"),
    ("workout_sessions", "user_id"),
    ("workout_exercises", "workout_id"),
    ("workout_exercises", "exercise_id"),
    ("workout_assignments", "workout_id"),
    ("workout_assignments", "user_id"),
    ("workout_assignments", "group_id"),
    ("personal_records", "exercise_id"),
    ("groups", "coach_id"),
)

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup: create tables, apply migrations, seed data & default accounts
    try:
        Base.metadata.create_all(bind=engine)
        ensure_schema_migrations()
        db = SessionLocal()
        try:
            crud.seed_database_if_empty(db)
            if not settings.SUPABASE_URL:
                crud.seed_default_users(db)
            crud.scrub_visible_brand(db)
            crud.migrate_to_calendars(db, make_calendars=db.query(Calendar.id).first() is None)
            crud.migrate_hidden_to_coaches(db)
            library.assign_chains_to_gyms(db)
            crud.backfill_questionnaire_questions(db)
            questionnaires.assign_to_gyms(db)
        finally:
            db.close()
    except Exception as exc:
        logger.error(f"Error during startup database initialization: {exc}")
    yield

security = HTTPBearer(auto_error=False)

# Everything else under the API needs a signed-in user. The page shell and
# /static stay public because they are the sign-in screen; all data comes
# from the API.
PUBLIC_ROUTES = {
    ("GET", "/"),
    ("HEAD", "/"),
    ("GET", "/health"),
    # A phone fetches these without a token when the site is added to the home screen.
    ("GET", "/manifest.webmanifest"),
    ("GET", "/apple-touch-icon.png"),
    ("GET", "/apple-touch-icon-precomposed.png"),
    ("GET", "/favicon.ico"),
    ("GET", "/apple-touch-icon-{size}.png"),
    ("GET", "/favicon.png"),
    ("GET", "/robots.txt"),
    ("GET", "/privacy"),
    ("GET", "/api/auth/config"),
    ("POST", "/api/auth/register"),
    ("POST", "/api/auth/login"),
    ("POST", "/api/auth/sync-supabase"),
    # Takes a password and a login Supabase vouches for, like the sign-ins above.
    ("POST", "/api/auth/link-supabase"),
    ("POST", "/api/auth/reset-password-request"),
    ("POST", "/api/auth/reset-password"),
    # A patient's emailed link is their sign-in, and asking for a new one needs no session.
    ("POST", "/api/auth/link"),
    ("POST", "/api/auth/link/renew"),
    # Reached from a reminder email, signed out. Each checks the key in its own address.
    ("GET", "/reminders/stop"),
    ("POST", "/reminders/stop"),
    # The scheduler has no user. It carries CRON_SECRET in a header instead.
    ("POST", "/api/cron/reminders"),
    # The iPhone app sends in the background with its own upload key, checked by the route.
    ("POST", "/api/health-data/upload"),
}

async def require_sign_in(
    request: Request,
    cred: Optional[HTTPAuthorizationCredentials] = Depends(security),
    db: Session = Depends(get_db),
) -> None:
    route = request.scope.get("route")
    if (request.method, getattr(route, "path", "")) in PUBLIC_ROUTES:
        return
    if not await get_current_user(request, cred, db):
        raise HTTPException(status_code=401, detail="Authentication required")

app = FastAPI(
    title=settings.PROJECT_NAME,
    description="wourkout coach calendar, workout entry, and team tools",
    version="1.0.0",
    lifespan=lifespan,
    dependencies=[Depends(require_sign_in)],
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)

async def get_current_user(
    request: Request,
    cred: Optional[HTTPAuthorizationCredentials] = Depends(security),
    db: Session = Depends(get_db)
) -> Optional[crud.User]:
    # Resolved once per request: the sign-in gate and the route share it.
    if hasattr(request.state, "auth_user"):
        return request.state.auth_user
    request.state.auth_user = await _resolve_user(cred, db, request)
    return request.state.auth_user

async def _resolve_user(cred: Optional[HTTPAuthorizationCredentials], db: Session, request: Optional[Request] = None) -> Optional[crud.User]:
    if not cred or not cred.credentials:
        return None
    token = cred.credentials

    # 1. Try local JWT token
    payload = crud.decode_access_token(token)
    if payload:
        user_id = int(payload.get("sub", 0))
        user = crud.get_user(db, user_id)
        if "link" in payload:
            # A session opened from an emailed link lasts only while that link does.
            link = links.session_link(db, payload, user)
            if not link:
                return None
            if request is not None:
                request.state.link_session = link
            return user
        if user and user.is_active:
            return user

    # 2. Try Supabase token
    if settings.SUPABASE_URL:
        supa_user = await crud.verify_supabase_token(token)
        if supa_user:
            uid = supa_user.get("id")
            email = supa_user.get("email")
            user = crud.get_user_by_supabase_uid(db, uid) or crud.get_user_by_email_or_username(db, email)
            if not user and email:
                name = (
                    supa_user.get("user_metadata", {}).get("full_name") or
                    supa_user.get("user_metadata", {}).get("name") or
                    email.split("@")[0]
                )
                user = crud.create_auth_user(db, UserRegister(
                    name=name, email=email, password="", supabase_uid=uid, role="athlete"
                ))
            elif user and not user.supabase_uid:
                user.supabase_uid = uid
                db.commit()
            return user
    return None

def require_auth(current_user: Optional[crud.User] = Depends(get_current_user)) -> crud.User:
    if not current_user:
        raise HTTPException(status_code=401, detail="Authentication required")
    return current_user

def require_role(allowed_roles: List[str]):
    def role_checker(current_user: crud.User = Depends(require_auth)):
        held = set(current_user.roles or [])
        if current_user.role == "student":
            held.add("athlete")
        if not held.intersection(allowed_roles):
            raise HTTPException(
                status_code=403,
                detail="Access denied: this account lacks the required role."
            )
        return current_user
    return role_checker

def _staff(user: crud.User) -> bool:
    roles = set(user.roles or [])
    return "coach" in roles or "admin" in roles

def _link_session(request: Request):
    """The emailed link this request's session came from, or None for an ordinary sign-in."""
    return getattr(request.state, "link_session", None)

# Enable CORS for multi-device access over Tailnet
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Health endpoint for Cloud Run container probes
@app.get("/health")
def health_check():
    return {"status": "healthy", "service": "workout-replica"}

# Exercise Endpoints
# One shared list of exercises. Each coach sees its defaults through their gym's and their own.
@app.get("/api/exercises", response_model=List[ExerciseResponse])
def list_exercises(
    category: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: crud.User = Depends(require_auth),
):
    return library.resolve_for(db, current_user, crud.get_exercises(db, category=category, search=search, gym_id=current_user.gym_id))

@app.post("/api/exercises", response_model=ExerciseResponse, status_code=status.HTTP_201_CREATED)
def create_exercise(exercise_in: ExerciseCreate, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    library.require_library_coach(current_user)
    if library.find_by_name(db, current_user.gym_id, exercise_in.name):
        raise HTTPException(status_code=400, detail="Exercise with this name already exists")
    return library.resolve_one(db, current_user, crud.create_exercise(db, exercise_in, current_user))

@app.post("/api/import/teambuildr")
async def read_teambuildr_pdf(request: Request, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    """Read a TeamBuildr printable workout PDF (sent as the raw request body) into days and items,
    with library matches for each exercise name. Nothing is saved: the coach reviews it first."""
    if not _staff(current_user):
        raise HTTPException(status_code=403, detail="Athlete accounts do not have coach tools.")
    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > teambuildr.MAX_PDF_BYTES:
        raise HTTPException(status_code=413, detail="That PDF is larger than 10 MB.")
    data = await request.body()
    try:
        parsed = teambuildr.parse_pdf(data)
    except teambuildr.TeamBuildrError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    hidden = set(crud.hidden_exercise_ids(db, current_user))
    known = [
        {"id": row.id, "name": row.name, "category": row.category or ""}
        for row in crud.get_exercises(db, limit=None, gym_id=current_user.gym_id) if row.id not in hidden
    ]
    parsed["matches"] = teambuildr.match_names(teambuildr.imported_names(parsed), known)
    return parsed

@app.post("/api/exercises/bulk", response_model=ExerciseImportResponse)
def import_exercises(body: ExerciseImportRequest, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return crud.bulk_import_exercises(db, current_user, body.rows, body.on_existing)

@app.put("/api/exercises/{exercise_id}", response_model=ExerciseResponse)
def update_exercise(exercise_id: int, exercise_in: ExerciseUpdate, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    updated = crud.update_exercise(db, current_user, exercise_id, exercise_in)
    if not updated:
        raise HTTPException(status_code=404, detail="Exercise not found")
    return updated

def _library_exercise(db: Session, user: crud.User, exercise_id: int) -> Exercise:
    exercise = library.find_visible(db, user, exercise_id)
    if not exercise:
        raise HTTPException(status_code=404, detail="Exercise not found")
    return exercise

@app.get("/api/exercises/{exercise_id}/layers")
def exercise_layers(exercise_id: int, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    """The layers of defaults this person may change: their own, their gym's (admins), the shared list's (app owner)."""
    return library.layers_payload(db, current_user, _library_exercise(db, current_user, exercise_id))

@app.post("/api/exercises/{exercise_id}/apply-gym-defaults")
def apply_gym_defaults(exercise_id: int, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    """A gym admin clears every coach's own values for this exercise, so the whole gym follows the gym's defaults."""
    count = library.apply_gym_to_coaches(db, current_user, _library_exercise(db, current_user, exercise_id))
    db.commit()
    return {"coaches": count}

# The exercise catalog is shared by every gym, so nobody deletes from it. A coach hides an
# exercise in their own library, or strips it from their own programming.
@app.get("/api/exercises/{exercise_id}/programming", response_model=ProgrammingUse)
def exercise_programming(
    exercise_id: int,
    db: Session = Depends(get_db),
    current_user: crud.User = Depends(require_auth),
):
    return crud.exercise_programming_use(db, current_user, exercise_id)

@app.post("/api/exercises/{exercise_id}/remove-from-programming", response_model=ProgrammingRemoved)
def remove_exercise_from_programming(
    exercise_id: int,
    db: Session = Depends(get_db),
    current_user: crud.User = Depends(require_auth),
):
    return crud.remove_exercise_from_programming(db, current_user, exercise_id)

@app.get("/api/workout-exercises/{row_id}/logged-sets", response_model=ProgrammingUse)
def workout_exercise_logged_sets(
    row_id: int,
    db: Session = Depends(get_db),
    current_user: crud.User = Depends(require_auth),
):
    """Sets athletes have logged on one exercise of one day. Swapping the exercise clears them."""
    row = db.query(crud.WorkoutExercise).filter(crud.WorkoutExercise.id == row_id).first()
    workout = crud.get_workout(db, row.workout_id) if row else None
    if not row or not workout:
        raise HTTPException(status_code=404, detail="Exercise not found on that day")
    if not _staff(current_user) or not current_user.gym_id or workout.gym_id != current_user.gym_id:
        raise HTTPException(status_code=403, detail="That workout is not visible to you.")
    return crud.workout_exercise_logged_sets(db, row_id)

# Questions are written once and strung into questionnaires, the way exercises go into chains.
@app.get("/api/questions", response_model=List[QuestionResponse])
def list_questions(db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return crud.list_questions(db, current_user)

@app.post("/api/questions", response_model=QuestionResponse, status_code=status.HTTP_201_CREATED)
def create_question(body: QuestionWrite, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return crud.create_question(db, current_user, body)

@app.put("/api/questions/{question_id}", response_model=QuestionResponse)
def update_question(question_id: int, body: QuestionWrite, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return crud.update_question(db, current_user, question_id, body)

@app.delete("/api/questions/{question_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_question(question_id: int, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    crud.delete_question(db, current_user, question_id)

@app.post("/api/questionnaires", response_model=ExerciseResponse, status_code=status.HTTP_201_CREATED)
def create_questionnaire(body: QuestionnaireWrite, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return crud.create_questionnaire(db, current_user, body)

@app.put("/api/questionnaires/{exercise_id}", response_model=ExerciseResponse)
def update_questionnaire(exercise_id: int, body: QuestionnaireWrite, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return crud.update_questionnaire(db, current_user, exercise_id, body)

@app.get("/api/chains", response_model=List[ChainResponse])
def list_chains(db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return crud.list_chains(db, current_user)

@app.post("/api/chains", response_model=ChainResponse, status_code=status.HTTP_201_CREATED)
def create_chain(chain_in: ChainWrite, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return crud.create_chain(db, current_user, chain_in)

@app.get("/api/chains/{chain_id}/programming", response_model=ProgrammingUse)
def chain_programming(
    chain_id: int,
    db: Session = Depends(get_db),
    current_user: crud.User = Depends(require_auth),
):
    return crud.chain_programming_use(db, current_user, chain_id)

@app.post("/api/chains/{chain_id}/remove-from-programming", response_model=ProgrammingRemoved)
def remove_chain_from_programming(
    chain_id: int,
    db: Session = Depends(get_db),
    current_user: crud.User = Depends(require_auth),
):
    return crud.remove_chain_from_programming(db, current_user, chain_id)

@app.post("/api/chains/{chain_id}/edit", response_model=ChainEditResponse)
def edit_chain(chain_id: int, req: ChainEditRequest, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return crud.edit_chain(db, current_user, chain_id, req)

@app.post("/api/workouts/{workout_id}/chain-fold", response_model=WorkoutDetailResponse)
def set_chain_fold(
    workout_id: int,
    req: ChainFoldRequest,
    db: Session = Depends(get_db),
    viewer: Optional[crud.User] = Depends(get_current_user),
):
    workout = crud.get_workout(db, workout_id)
    if not workout:
        raise HTTPException(status_code=404, detail="Workout not found")
    if viewer is not None and not _workout_visible(db, viewer, workout):
        raise HTTPException(status_code=403, detail="That workout is not visible to you.")
    audience = (req.audience or "").strip().lower()
    if viewer is not None and not _staff(viewer):
        audience = "athlete"
    if audience not in ("coach", "athlete"):
        raise HTTPException(status_code=400, detail="Choose the coach or the athlete view")
    updated = crud.set_chain_fold(db, workout_id, req.chain_instance, audience, bool(req.expanded))
    if not updated:
        raise HTTPException(status_code=404, detail="That chain is not on this day")
    return updated

# Workout Endpoints
def _workout_visible(db: Session, viewer: Optional[crud.User], workout) -> bool:
    if viewer is None:
        return True
    if not viewer.gym_id or workout.gym_id != viewer.gym_id:
        return False
    if not _staff(viewer):
        return crud.athlete_can_read_workout(db, viewer, workout.id)
    if workout.created_by_coach_id == viewer.id:
        return True
    if access.is_athlete(viewer) and crud.athlete_can_read_workout(db, viewer, workout.id):
        return True
    ids = (access.shared_athlete_ids_for(db, viewer) if not access.is_admin(viewer) else access.athlete_ids_for(db, viewer)) or [-1]
    return db.query(crud.WorkoutAssignment).filter(
        crud.WorkoutAssignment.workout_id == workout.id,
        crud.WorkoutAssignment.user_id.in_(ids),
    ).first() is not None

@app.get("/api/workouts", response_model=List[WorkoutResponse])
def list_workouts(
    program: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    viewer: Optional[crud.User] = Depends(get_current_user),
):
    rows = crud.get_workouts(db, program=program)
    if viewer is None:
        return rows
    return [w for w in rows if _workout_visible(db, viewer, w)]

@app.get("/api/workouts/{workout_id}", response_model=WorkoutDetailResponse)
def get_workout(
    workout_id: int,
    db: Session = Depends(get_db),
    viewer: Optional[crud.User] = Depends(get_current_user),
):
    w = crud.get_workout(db, workout_id)
    if not w:
        raise HTTPException(status_code=404, detail="Workout not found")
    if viewer is not None and not _workout_visible(db, viewer, w):
        raise HTTPException(status_code=403, detail="That workout is not visible to you.")
    return w

@app.post("/api/workouts", response_model=WorkoutDetailResponse, status_code=status.HTTP_201_CREATED)
def create_workout(
    workout_in: WorkoutCreate,
    db: Session = Depends(get_db),
    viewer: Optional[crud.User] = Depends(get_current_user),
):
    if viewer is not None and not _staff(viewer):
        raise HTTPException(status_code=403, detail="Athlete accounts do not have coach tools.")
    if viewer is not None and viewer.gym_id:
        library.check_placeable(db, viewer, workout_in.exercises)
    workout = crud.create_workout(db, workout_in)
    if viewer is not None and viewer.gym_id:
        workout.gym_id = viewer.gym_id
        workout.created_by_coach_id = viewer.id
        db.commit()
        db.refresh(workout)
    return workout

@app.put("/api/workouts/{workout_id}", response_model=WorkoutDetailResponse)
def update_workout(workout_id: int, workout_in: WorkoutUpdate, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    workout = crud.require_managed_workout(db, current_user, workout_id)
    if workout_in.exercises:
        library.check_placeable(db, current_user, workout_in.exercises, workout)
    w = crud.update_workout(db, workout_id, workout_in)
    if not w:
        raise HTTPException(status_code=404, detail="Workout not found")
    return w

@app.delete("/api/workouts/{workout_id}")
def delete_workout(workout_id: int, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    crud.require_managed_workout(db, current_user, workout_id)
    success = crud.delete_workout(db, workout_id)
    if not success:
        raise HTTPException(status_code=404, detail="Workout not found")
    return {"message": "Workout deleted"}

# Calendar & Week Planner Endpoints
@app.post("/api/weeks/copy", response_model=List[WorkoutResponse], status_code=status.HTTP_201_CREATED)
def copy_week(
    req: CopyWeekRequest,
    db: Session = Depends(get_db),
    current_user: crud.User = Depends(require_auth),
):
    if not _staff(current_user):
        raise HTTPException(status_code=403, detail="Athlete accounts do not have coach tools.")
    new_workouts = crud.copy_week(db, req, current_user)
    if not new_workouts:
        raise HTTPException(status_code=400, detail="Could not copy week. Ensure source program and week exist.")
    return new_workouts

@app.post("/api/workouts/{workout_id}/reschedule", response_model=WorkoutResponse)
def reschedule_workout(workout_id: int, req: RescheduleWorkoutRequest, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    crud.require_managed_workout(db, current_user, workout_id)
    updated = crud.reschedule_workout(db, workout_id, req.calendar_date)
    if not updated:
        raise HTTPException(status_code=404, detail="Workout not found")
    return updated

@app.get("/api/calendar", response_model=List[CalendarDayResponse])
def get_calendar(
    start_date: str = Query(..., description="Start date in YYYY-MM-DD"),
    end_date: str = Query(..., description="End date in YYYY-MM-DD"),
    user_id: Optional[int] = Query(None, description="Optional user ID"),
    db: Session = Depends(get_db),
    current_user: crud.User = Depends(require_auth),
):
    if not _staff(current_user):
        user_id = user_id or current_user.id
    if user_id:
        access.require_seen(db, current_user, crud.get_user(db, user_id), "You cannot view that athlete's schedule.")
    return crud.get_calendar_workouts(db, start_date=start_date, end_date=end_date, user_id=user_id, gym_id=current_user.gym_id)

@app.get("/api/programs")
def get_programs(db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return crud.get_programs_and_weeks(db, current_user.gym_id)

@app.post("/api/weeks/add-workout", response_model=WorkoutResponse, status_code=status.HTTP_201_CREATED)
def add_workout_to_day(
    req: AddWorkoutToDayRequest,
    db: Session = Depends(get_db),
    current_user: crud.User = Depends(require_auth),
):
    if not _staff(current_user):
        raise HTTPException(status_code=403, detail="Athlete accounts do not have coach tools.")
    source = crud.get_workout(db, req.workout_id)
    if source and not _workout_visible(db, current_user, source):
        raise HTTPException(status_code=403, detail="That workout is not visible to you.")
    w = crud.add_workout_to_day(db, req, current_user)
    if not w:
        raise HTTPException(status_code=404, detail="Source workout not found")
    return w

@app.post("/api/weeks/save-as-program", response_model=List[WorkoutResponse], status_code=status.HTTP_201_CREATED)
def save_program_template(
    req: SaveProgramTemplateRequest,
    db: Session = Depends(get_db),
    current_user: crud.User = Depends(require_auth),
):
    if not _staff(current_user):
        raise HTTPException(status_code=403, detail="Athlete accounts do not have coach tools.")
    created = crud.save_program_template(db, req, current_user)
    if not created:
        raise HTTPException(status_code=400, detail="No workouts found in source program to save as template")
    return created

# Saved programs: a run of days kept to put on a calendar again.
@app.get("/api/saved-programs", response_model=List[SavedProgramResponse])
def list_saved_programs(db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return programs.list_programs(db, current_user)

@app.post("/api/saved-programs", response_model=SavedProgramResponse, status_code=status.HTTP_201_CREATED)
def create_saved_program(body: SavedProgramWrite, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return programs.create_program(db, current_user, body.title, body.notes or "", body.day_count or 0, body.days)

@app.get("/api/saved-programs/{program_id}", response_model=SavedProgramResponse)
def get_saved_program(program_id: int, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return programs.get_program(db, current_user, program_id)

@app.put("/api/saved-programs/{program_id}", response_model=SavedProgramResponse)
def update_saved_program(program_id: int, body: SavedProgramUpdate, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return programs.update_program(db, current_user, program_id, body.title, body.notes)

@app.delete("/api/saved-programs/{program_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_saved_program(program_id: int, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    programs.delete_program(db, current_user, program_id)

# Workout Session & Logging Endpoints
@app.get("/api/sessions/active/{workout_id}", response_model=Optional[WorkoutSessionDetailResponse])
def get_active_session(
    workout_id: int,
    user_id: Optional[int] = Query(None),
    peek: bool = Query(False, description="Only look: answer null, and start nothing, when there is no session"),
    db: Session = Depends(get_db),
    viewer: Optional[crud.User] = Depends(get_current_user),
):
    if viewer is not None and not _staff(viewer):
        if user_id and user_id != viewer.id:
            raise HTTPException(status_code=403, detail="You can only open your own workout.")
        if not crud.athlete_can_read_workout(db, viewer, workout_id):
            raise HTTPException(status_code=403, detail="That workout is not on your schedule.")
        user_id = viewer.id
    elif viewer is not None and user_id and user_id != viewer.id and not access.can_see_user(db, viewer, crud.get_user(db, user_id)):
        raise HTTPException(status_code=403, detail="You cannot open that athlete's workout.")
    if viewer is not None and _staff(viewer):
        workout = crud.get_workout(db, workout_id)
        if workout and workout.gym_id and workout.gym_id != viewer.gym_id:
            raise HTTPException(status_code=403, detail="That workout belongs to another gym.")
    if peek:
        return crud.latest_session(db, workout_id, user_id) if user_id else None
    session = crud.get_or_create_active_session(db, workout_id, user_id=user_id)
    if not session:
        raise HTTPException(status_code=404, detail="Workout not found")
    return session

@app.get("/api/sessions/{session_id}", response_model=WorkoutSessionDetailResponse)
def get_session(session_id: int, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return crud.session_for_writer(db, current_user, session_id)

@app.post("/api/sessions/{session_id}/sets", response_model=SetLogResponse)
def log_set(
    session_id: int,
    workout_exercise_id: int = Query(...),
    set_number: int = Query(...),
    weight: float = Query(0.0),
    reps: float = Query(0.0),
    completed: bool = Query(False),
    rest_seconds: Optional[int] = Query(None),
    details: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: crud.User = Depends(require_auth),
):
    session = crud.session_for_writer(db, current_user, session_id)
    in_workout = db.query(crud.WorkoutExercise).filter(
        crud.WorkoutExercise.id == workout_exercise_id,
        crud.WorkoutExercise.workout_id == session.workout_id,
    ).first()
    if not in_workout:
        raise HTTPException(status_code=400, detail="That exercise is not in this session's workout.")
    saved = crud.log_or_update_set(
        db=db,
        session_id=session_id,
        workout_exercise_id=workout_exercise_id,
        set_number=set_number,
        weight=weight,
        reps=reps,
        completed=completed,
        rest_seconds=rest_seconds,
        details=details,
    )
    # Only the athlete's own entries tell their coach anything: a coach logging for them does not.
    if session.user_id == current_user.id:
        category = ((in_workout.exercise.category if in_workout.exercise else "") or "").lower()
        if category.startswith("question"):
            if completed:
                notify.questionnaire_done(db, current_user, session, in_workout, details)
        elif weight > 0:
            notify.pr_check(db, current_user, session, in_workout)
        db.refresh(saved)
    return saved


@app.put("/api/sessions/{session_id}/exercise-notes")
def save_exercise_note(
    session_id: int,
    body: ExerciseNoteWrite,
    db: Session = Depends(get_db),
    current_user: crud.User = Depends(require_auth),
):
    """The athlete's journal note on one exercise that day. Empty text clears it.

    It is kept with the exercise's history. Their coach can read it but is not told about it:
    what the coach should hear about goes in the exercise's Feedback thread.
    """
    note = journal.save_exercise_note(db, current_user, session_id, body.workout_exercise_id, body.body)
    return {"workout_exercise_id": note["workout_exercise_id"], "body": note["body"]}


@app.post("/api/sessions/{session_id}/messages")
def post_session_message(
    session_id: int,
    body: SessionMessageWrite,
    db: Session = Depends(get_db),
    current_user: crud.User = Depends(require_auth),
):
    """Write in a thread: the athlete's note to their coach on a workout, their feedback on one
    exercise (workout_exercise_id), or the coach's reply to either."""
    session, message, row = journal.reply(db, current_user, session_id, body.body, body.workout_exercise_id)
    owner = crud.get_user(db, session.user_id) if session.user_id else None
    if message and owner:
        where = (row.exercise.name if row and row.exercise else "") or (session.workout.title if session.workout else "")
        data = {"session_id": session.id, "workout_id": session.workout_id}
        if row:
            data["workout_exercise_id"] = row.id
        if message.from_athlete:
            notify.athlete_wrote(db, owner, message.body, where, f"msg:{message.id}", data, feedback=bool(row))
        else:
            notify.coach_replied(db, current_user, owner, message.body, where, message.id, data)
    return journal.thread_payload(db, session, current_user, row)


@app.get("/api/sessions/{session_id}/messages")
def get_session_messages(
    session_id: int,
    workout_exercise_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    current_user: crud.User = Depends(require_auth),
):
    """One thread: the workout's, or one exercise's Feedback."""
    return journal.read_thread(db, current_user, session_id, workout_exercise_id)


@app.get("/api/exercise-history")
def exercise_history(
    exercise_id: int = Query(...),
    user_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    current_user: crud.User = Depends(require_auth),
):
    """Every day an athlete logged one exercise, with the sets and the note from that day."""
    return journal.exercise_history(db, current_user, exercise_id, user_id=user_id)


@app.get("/api/notes/feed")
def notes_feed(
    mine: bool = Query(False),
    calendar_id: Optional[int] = Query(None),
    user_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    current_user: crud.User = Depends(require_auth),
):
    """Exercise notes, workout threads, and journal entries: an athlete's own, or a coach's athletes'."""
    return journal.feed(db, current_user, mine=mine, calendar_id=calendar_id, user_id=user_id)


@app.get("/api/notifications")
def list_notifications(db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return notify.listing(db, current_user)


@app.get("/api/notifications/unread")
def unread_notifications(db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return {"unread": notify.unread_count(db, current_user)}


@app.post("/api/notifications/read")
def read_notifications(body: NotificationsRead, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return notify.mark_read(db, current_user, ids=body.ids, everything=body.all)


@app.get("/api/notifications/settings")
def get_notification_settings(db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return notify.settings_payload(db, current_user)


@app.put("/api/notifications/settings")
def save_notification_settings(
    body: NotificationSettingsWrite,
    db: Session = Depends(get_db),
    current_user: crud.User = Depends(require_auth),
):
    notify.save_prefs(db, current_user, body.prefs)
    return notify.settings_payload(db, current_user)


@app.put("/api/notifications/questions/{question_id}/flag")
def save_question_flag(
    question_id: int,
    body: QuestionFlagWrite,
    db: Session = Depends(get_db),
    current_user: crud.User = Depends(require_auth),
):
    """This coach's red flag on one question, set where the question is edited."""
    notify.set_question_flag(db, current_user, question_id, body.op, body.value)
    return notify.settings_payload(db, current_user)


@app.put("/api/notifications/questionnaires/{exercise_id}")
def save_questionnaire_notify(
    exercise_id: int,
    body: QuestionnaireNotifyWrite,
    db: Session = Depends(get_db),
    current_user: crud.User = Depends(require_auth),
):
    """What one questionnaire tells this coach, set where the questionnaire is edited."""
    notify.set_questionnaire_mode(db, current_user, exercise_id, body.mode)
    return notify.settings_payload(db, current_user)

@app.put("/api/sessions/{session_id}/duration", response_model=WorkoutSessionResponse)
def set_session_duration(
    session_id: int,
    body: SessionDurationWrite,
    db: Session = Depends(get_db),
    current_user: crud.User = Depends(require_auth),
):
    return crud.set_session_duration(db, current_user, session_id, body.minutes)

@app.post("/api/sessions/{session_id}/complete", response_model=WorkoutSessionResponse)
def finish_session(
    session_id: int,
    notes: Optional[str] = Query(""),
    db: Session = Depends(get_db),
    current_user: crud.User = Depends(require_auth),
):
    crud.session_for_writer(db, current_user, session_id)
    session = crud.complete_session(db, session_id, notes=notes)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    return session

@app.get("/api/sessions", response_model=List[WorkoutSessionResponse])
def list_sessions(db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return crud.get_recent_sessions(db, current_user)

# Personal Records Endpoints
@app.get("/api/records", response_model=List[PersonalRecordResponse])
def list_records(
    user_id: Optional[int] = Query(None, description="Filter by athlete user_id"),
    include_global: bool = Query(True, description="Include team-wide/unassigned records"),
    db: Session = Depends(get_db),
    viewer: Optional[crud.User] = Depends(get_current_user),
):
    if viewer is not None and user_id:
        access.require_seen(db, viewer, crud.get_user(db, user_id), "You cannot view that person's records.")
    return crud.get_personal_records(db, user_id=user_id, include_global=include_global, viewer=viewer)

@app.post("/api/records", response_model=PersonalRecordResponse, status_code=status.HTTP_201_CREATED)
def create_record(
    record_in: PersonalRecordCreate,
    db: Session = Depends(get_db),
    viewer: Optional[crud.User] = Depends(get_current_user),
):
    if viewer is not None and record_in.user_id is None:
        record_in.user_id = viewer.id
    if viewer is not None:
        access.require_seen(db, viewer, crud.get_user(db, record_in.user_id), "You cannot add a record for that person.")
    return crud.add_personal_record(db, record_in)

def _require_record(db: Session, viewer: crud.User, record_id: int) -> None:
    """The person whose record it is, or someone who looks after them, may change it."""
    record = db.query(crud.PersonalRecord).filter(crud.PersonalRecord.id == record_id).first()
    if not record:
        raise HTTPException(status_code=404, detail="Record not found")
    owner = crud.get_user(db, record.user_id) if record.user_id else None
    access.require_seen(db, viewer, owner, "You cannot change that record.")

@app.put("/api/records/{record_id}", response_model=PersonalRecordResponse)
def update_record(record_id: int, record_in: PersonalRecordUpdate, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    _require_record(db, current_user, record_id)
    record = crud.update_personal_record(db, record_id, record_in)
    if not record:
        raise HTTPException(status_code=404, detail="Record not found")
    return record

@app.delete("/api/records/{record_id}")
def delete_record(record_id: int, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    _require_record(db, current_user, record_id)
    success = crud.delete_personal_record(db, record_id)
    if not success:
        raise HTTPException(status_code=404, detail="Record not found")
    return {"message": "Record deleted"}

# -------------------------------------------------------------
# Authentication Endpoints
# -------------------------------------------------------------
@app.get("/api/auth/config", response_model=AuthConfigResponse)
def get_auth_config():
    return {
        "supabase_url": settings.SUPABASE_URL,
        "supabase_anon_key": settings.SUPABASE_ANON_KEY,
        "allow_google_oauth": bool(settings.SUPABASE_URL and settings.SUPABASE_ANON_KEY),
        "allow_email_password": True
    }

@app.post("/api/auth/register", response_model=Token, status_code=status.HTTP_201_CREATED)
def register_user(user_in: UserRegister, db: Session = Depends(get_db)):
    existing = crud.get_user_by_email_or_username(db, user_in.email)
    if existing:
        raise HTTPException(status_code=400, detail="An account with this email already exists.")
    if user_in.username:
        if crud.get_user_by_email_or_username(db, user_in.username):
            raise HTTPException(status_code=400, detail="This username is already taken.")
    user = crud.create_auth_user(db, user_in)
    access_token = crud.create_session_token(user)
    return {"access_token": access_token, "token_type": "bearer", "user": user}

@app.post("/api/auth/login", response_model=Token)
def login_user(login_in: UserLogin, db: Session = Depends(get_db)):
    identity = login_in.identifier
    if not identity:
        raise HTTPException(status_code=400, detail="Username or email is required.")
    user = crud.sign_in(db, identity, login_in.password)
    if not user:
        raise HTTPException(status_code=401, detail="Invalid username/email or password.")
    if not user.is_active:
        raise HTTPException(status_code=403, detail="Account is disabled.")
    access_token = crud.create_session_token(user)
    return {"access_token": access_token, "token_type": "bearer", "user": user}

@app.get("/api/auth/me", response_model=UserResponse)
def get_my_profile(current_user: crud.User = Depends(require_auth)):
    return current_user

@app.post("/api/auth/contact-consent", response_model=UserResponse)
def save_contact_consent(body: ContactConsent, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    """Record whether this person agrees we may contact them. The time is kept for CASL."""
    now = datetime.utcnow()
    if body.allowed:
        current_user.contact_consent_at = now
        current_user.contact_declined_at = None
    else:
        current_user.contact_declined_at = now
        current_user.contact_consent_at = None
    db.commit()
    db.refresh(current_user)
    return current_user

@app.put("/api/auth/me", response_model=UserResponse)
def update_my_profile(body: ProfileUpdate, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    """A person's own name and units. Their email, role and team are not theirs to change here."""
    if body.name is not None:
        name = body.name.strip()
        if not name:
            raise HTTPException(status_code=400, detail="A name is required.")
        current_user.name = name[:255]
    if body.load_unit is not None:
        current_user.load_unit = "lbs" if body.load_unit.strip().lower() == "lbs" else "kg"
    if body.distance_unit is not None:
        current_user.distance_unit = crud.normalize_distance_unit(body.distance_unit)
    db.commit()
    db.refresh(current_user)
    return current_user

@app.post("/api/auth/refresh", response_model=Token)
def refresh_session(request: Request, current_user: crud.User = Depends(require_auth)):
    """A fresh token for a signed-in user, so a session lasts from the last visit, not the first."""
    link = _link_session(request)
    if link:
        # A session from an emailed link is never stretched past the link's own end.
        return {"access_token": links.session_token(current_user, link), "token_type": "bearer", "user": current_user}
    return {"access_token": crud.create_session_token(current_user), "token_type": "bearer", "user": current_user}

@app.post("/api/auth/link", response_model=Token)
def sign_in_with_link(body: LinkSignIn, db: Session = Depends(get_db)):
    """Open a patient's workouts from the link in their email. No password."""
    return links.redeem(db, body.token)

@app.post("/api/auth/link/renew")
def renew_link(body: LinkSignIn, db: Session = Depends(get_db)):
    """Email a new link to whoever a link (working or run out) belongs to."""
    return links.renew(db, body.token, body.redirect_to)

@app.post("/api/auth/view", response_model=UserResponse)
def switch_view(req: ViewSwitch, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    access.set_active_role(current_user, req.role)
    db.commit()
    db.refresh(current_user)
    return current_user

@app.post("/api/auth/sync-supabase", response_model=Token)
async def sync_supabase_user(req: SupabaseAuthSync, db: Session = Depends(get_db)):
    # Who is signing in comes only from Supabase. Nothing the caller sends names an account.
    supa_user = await crud.verify_supabase_token(req.access_token)
    if not supa_user:
        raise HTTPException(status_code=401, detail="Could not verify Supabase credentials.")

    uid = supa_user.get("id")
    email = supa_user.get("email")
    user = crud.get_user_by_supabase_uid(db, uid) or crud.get_user_by_email_or_username(db, email)
    if not user and req.ask_first:
        # The app offers to connect this login to the account they have, or to make a new one.
        raise HTTPException(status_code=409, detail=f"No wourkout account uses {email or 'that sign-in'}.")
    if not user:
        name = (
            supa_user.get("user_metadata", {}).get("full_name") or
            supa_user.get("user_metadata", {}).get("name") or
            req.name or
            email.split("@")[0]
        )
        role = req.role if req.role in ["coach", "athlete", "admin"] else "athlete"
        user = crud.create_auth_user(db, UserRegister(
            name=name, email=email, password="", supabase_uid=uid, role=role
        ))
    else:
        if not user.supabase_uid:
            user.supabase_uid = uid
            db.commit()

    access_token = crud.create_session_token(user)
    return {"access_token": access_token, "token_type": "bearer", "user": user}

@app.post("/api/auth/link-supabase", response_model=Token)
async def link_supabase_user(req: LinkSignInRequest, db: Session = Depends(get_db)):
    """Connect a Google or Apple login to the account its owner already has. It takes both: the
    login, as Supabase vouches for it, and the account's own password."""
    supa_user = await crud.verify_supabase_token(req.access_token)
    if not supa_user or not supa_user.get("id"):
        raise HTTPException(status_code=410, detail="That took too long. Sign in with Google again.")
    user = crud.sign_in(db, req.identifier, req.password)
    if not user:
        raise HTTPException(status_code=400, detail="Invalid username/email or password.")
    if not user.is_active:
        raise HTTPException(status_code=403, detail="Account is disabled.")
    crud.link_supabase_login(db, user, supa_user["id"])
    return {"access_token": crud.create_session_token(user), "token_type": "bearer", "user": user}

@app.post("/api/auth/reset-password-request")
def reset_password_request(req: PasswordResetRequest, db: Session = Depends(get_db)):
    """Email a temporary password. The answer never says what it is, or whether there is an account."""
    if not notify.email_ready() and not (settings.SUPABASE_URL and settings.SUPABASE_SERVICE_ROLE_KEY):
        return {"message": "Email is not set up here, so nothing was sent. Ask your coach for a new password."}
    email = (req.email or "").strip().lower()
    user = crud.get_user_by_email_or_username(db, email) if "@" in email else None
    if user and user.email.lower() == email and user.is_active and not crud.is_placeholder_email(email):
        if _send_reset(db, user)["status"] == "failed":
            raise HTTPException(status_code=502, detail="The email could not be sent. Try again in a few minutes.")
    return {"message": f"If {email} has an account, a temporary password is on its way. It can take a few minutes. Check your spam folder too."}

@app.post("/api/auth/reset-password")
async def reset_password(req: PasswordResetConfirm, db: Session = Depends(get_db)):
    if not req.new_password or len(req.new_password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters.")
    # Check if token is local access token or supabase
    payload = crud.decode_access_token(req.token)
    if payload and "link" in payload:
        # An emailed link opens workouts. It never sets a password.
        raise HTTPException(status_code=400, detail="Invalid or expired reset token.")
    if payload:
        user_id = int(payload.get("sub", 0))
        user = crud.get_user(db, user_id)
        if user:
            crud.set_own_password(db, user, req.new_password)
            return {"message": "Password updated successfully."}

    if settings.SUPABASE_URL:
        supa_user = await crud.verify_supabase_token(req.token)
        if supa_user:
            uid = supa_user.get("id")
            email = supa_user.get("email")
            user = crud.get_user_by_supabase_uid(db, uid) or crud.get_user_by_email_or_username(db, email)
            if user:
                crud.set_own_password(db, user, req.new_password)
                return {"message": "Password updated successfully."}

    raise HTTPException(status_code=400, detail="Invalid or expired reset token.")

@app.post("/api/auth/change-password")
def change_password(req: PasswordChange, request: Request, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    """A signed-in person swaps their password, such as the temporary one from their welcome email."""
    if _link_session(request):
        raise HTTPException(status_code=403, detail="Sign in with your email and password to change your password.")
    if not req.new_password or len(req.new_password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters.")
    # Someone who has only ever signed in with Google has no password to give.
    if current_user.password_hash and not crud.password_matches(req.current_password or "", current_user.password_hash, current_user.password_is_temporary):
        raise HTTPException(status_code=400, detail="The current password is not right.")
    crud.set_own_password(db, current_user, req.new_password)
    return {"message": "Password changed."}

# -------------------------------------------------------------
# User & Team/Group Endpoints
# -------------------------------------------------------------
@app.get("/api/users", response_model=List[UserResponse])
def list_users(
    role: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    viewer: Optional[crud.User] = Depends(get_current_user),
):
    return crud.get_users(db, role=role, viewer=viewer)

@app.get("/api/users/{user_id}", response_model=UserResponse)
def get_user(
    user_id: int,
    db: Session = Depends(get_db),
    viewer: Optional[crud.User] = Depends(get_current_user),
):
    user = crud.get_user(db, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    if viewer is not None and not access.can_see_user(db, viewer, user):
        raise HTTPException(status_code=403, detail="You cannot view that person.")
    return user

@app.post("/api/users", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
def create_user(user_in: UserCreate, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    if not _staff(current_user):
        raise HTTPException(status_code=403, detail="Athlete accounts do not have coach tools.")
    if user_in.role == "admin":
        raise HTTPException(status_code=403, detail="Only creating a gym makes an admin.")
    return crud.create_user(db, user_in)

@app.put("/api/users/{user_id}", response_model=UserResponse)
def update_user(user_id: int, user_in: UserUpdate, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    target = crud.get_user(db, user_id)
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    access.check_user_changes(db, current_user, target, user_in.model_dump(exclude_unset=True))
    return crud.update_user(db, user_id, user_in)

@app.post("/api/auth/delete-account")
def delete_my_account(body: DeleteAccount, request: Request, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    """A person removes their own account and everything they logged."""
    if _link_session(request):
        raise HTTPException(status_code=403, detail="Sign in with your email and password to delete your account.")
    if body.confirm.strip().upper() != "DELETE":
        raise HTTPException(status_code=400, detail="Type DELETE to confirm.")
    block = crud.last_admin_block(db, current_user)
    if block:
        raise HTTPException(status_code=409, detail=block)
    logins = crud.supabase_logins(db, current_user)
    result = crud.delete_user(db, current_user.id)
    if result != "deleted":
        raise HTTPException(status_code=409, detail=result)
    for uid in logins:
        crud.delete_supabase_login(uid)
    return {"message": "Account deleted"}

# -------------------------------------------------------------
# Apple Health, from the iPhone app
# -------------------------------------------------------------
def _health_owner(request: Request, current_user: crud.User = Depends(require_auth)) -> crud.User:
    # An emailed link opens workouts and can be forwarded, so it never reaches health data.
    if _link_session(request):
        raise HTTPException(status_code=403, detail="Sign in with your email and password to use Apple Health.")
    return current_user

@app.get("/api/health-data/me")
def my_health_data(db: Session = Depends(get_db), me: crud.User = Depends(_health_owner)):
    return health_data.summary(db, me.id)

@app.post("/api/health-data/connect")
def connect_health_data(body: HealthSharing, db: Session = Depends(get_db), me: crud.User = Depends(_health_owner)):
    return {"token": health_data.connect(db, me, body.shared)}

@app.put("/api/health-data/sharing")
def share_health_data(body: HealthSharing, db: Session = Depends(get_db), me: crud.User = Depends(_health_owner)):
    health_data.set_shared(db, me, body.shared)
    return health_data.summary(db, me.id)

@app.delete("/api/health-data/me")
def erase_health_data(db: Session = Depends(get_db), me: crud.User = Depends(_health_owner)):
    health_data.erase(db, me.id)
    return {"message": "Disconnected"}

@app.get("/api/health-data/users/{user_id}")
def athlete_health_data(user_id: int, db: Session = Depends(get_db), viewer: crud.User = Depends(_health_owner)):
    """What a coach or admin sees: only the kinds this athlete picked."""
    target = access.require_staff_of(db, viewer, crud.get_user(db, user_id), "You cannot see that person.")
    return health_data.summary(db, target.id, only_shared=True)

@app.post("/api/health-data/upload")
def upload_health_data(body: HealthUpload, cred: Optional[HTTPAuthorizationCredentials] = Depends(security), db: Session = Depends(get_db)):
    health_data.receive(db, cred.credentials if cred else "", body)
    return {"message": "Saved"}

@app.delete("/api/users/{user_id}")
def delete_user(
    user_id: int,
    db: Session = Depends(get_db),
    viewer: crud.User = Depends(require_auth),
):
    target = crud.get_user(db, user_id)
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    if not access.can_see_user(db, viewer, target) or viewer.id == target.id:
        if viewer.id == target.id:
            raise HTTPException(status_code=400, detail="You cannot remove yourself.")
        raise HTTPException(status_code=403, detail="You cannot remove that person.")
    if not access.is_admin(viewer):
        access.assert_own_athlete(db, viewer, target)
    result = crud.delete_user(db, user_id)
    if result == "missing":
        raise HTTPException(status_code=404, detail="User not found")
    if result != "deleted":
        raise HTTPException(status_code=409, detail=result)
    return {"message": "User deleted"}

# -------------------------------------------------------------
# Training Groups / Rosters Endpoints
# -------------------------------------------------------------
@app.get("/api/groups", response_model=List[GroupResponse])
def list_groups(
    db: Session = Depends(get_db),
    viewer: Optional[crud.User] = Depends(get_current_user),
):
    return crud.get_groups(db, viewer=viewer)

@app.get("/api/groups/{group_id}", response_model=GroupResponse)
def get_group(group_id: int, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return access.require_team(current_user, crud.get_group(db, group_id))

@app.post("/api/groups", response_model=GroupResponse, status_code=status.HTTP_201_CREATED)
def create_group(
    group_in: GroupCreate,
    db: Session = Depends(get_db),
    viewer: Optional[crud.User] = Depends(get_current_user),
):
    name = (group_in.name or "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="Enter a group name.")
    group_in.name = name
    if viewer is not None:
        if not _staff(viewer):
            raise HTTPException(status_code=403, detail="Athlete accounts do not have coach tools.")
        access.require_gym(viewer)
        group_in.coach_id = viewer.id
        existing = db.query(crud.Group).filter(
            crud.Group.name.ilike(name),
            crud.Group.gym_id == viewer.gym_id,
        ).first()
        if not existing:
            existing = db.query(crud.Group).filter(
                crud.Group.name.ilike(name),
                crud.Group.gym_id.is_(None),
            ).first()
        if existing:
            if existing.gym_id is None or existing.coach_id is None or existing.coach_id == viewer.id:
                existing.gym_id = viewer.gym_id
                existing.coach_id = viewer.id
                if access.is_admin(viewer):
                    viewer.is_coach = True
                db.commit()
                db.refresh(existing)
                existing.member_count = len(existing.members)
                return existing
            raise HTTPException(status_code=400, detail="A group with that name already exists in this gym.")
    group = crud.create_group(db, group_in)
    if viewer is not None:
        group.gym_id = viewer.gym_id
        group.coach_id = viewer.id
        if access.is_admin(viewer):
            viewer.is_coach = True
        db.commit()
        db.refresh(group)
        group.member_count = 0
    return group

@app.put("/api/groups/{group_id}", response_model=GroupResponse)
def update_group(group_id: int, group_in: GroupUpdate, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    team = access.require_team(current_user, crud.get_group(db, group_id))
    if group_in.coach_id is not None and group_in.coach_id != team.coach_id:
        access.require_admin(current_user)
        coach = crud.get_user(db, group_in.coach_id)
        if not access.same_gym(current_user, coach) or not access.is_coach(coach):
            raise HTTPException(status_code=400, detail="Choose a coach in your gym.")
    group = crud.update_group(db, group_id, group_in)
    if not group:
        raise HTTPException(status_code=404, detail="Group not found")
    return group

@app.delete("/api/groups/{group_id}")
def delete_group(
    group_id: int,
    db: Session = Depends(get_db),
    viewer: Optional[crud.User] = Depends(get_current_user),
):
    group = crud.get_group(db, group_id)
    if not group:
        raise HTTPException(status_code=404, detail="Group not found")
    if viewer is not None:
        if access.is_admin(viewer):
            if group.gym_id != viewer.gym_id:
                raise HTTPException(status_code=403, detail="That team is in another gym.")
        else:
            access.assert_leads_team(db, viewer, group)
    result = crud.delete_group(db, group_id)
    if result == "missing":
        raise HTTPException(status_code=404, detail="Group not found")
    if result != "deleted":
        raise HTTPException(status_code=409, detail=result)
    return {"message": "Group deleted"}

class BatchGroupMembersRequest(BaseModel):
    user_ids: List[int]

def _same_gym_people(db: Session, viewer: crud.User, user_ids: List[int]) -> None:
    for user_id in user_ids:
        person = crud.get_user(db, user_id)
        if person and not access.same_gym(viewer, person):
            raise HTTPException(status_code=403, detail="That person is not in your gym.")

@app.post("/api/groups/{group_id}/members/batch")
def add_batch_members(group_id: int, req: BatchGroupMembersRequest, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    access.require_team(current_user, crud.get_group(db, group_id))
    _same_gym_people(db, current_user, req.user_ids)
    success = crud.bulk_assign_athletes_to_group(db, group_id, req.user_ids)
    if not success:
        raise HTTPException(status_code=400, detail="Group not found")
    return {"message": f"Assigned {len(req.user_ids)} athletes to group"}

@app.post("/api/groups/{group_id}/members/{user_id}")
def add_group_member(
    group_id: int,
    user_id: int,
    db: Session = Depends(get_db),
    viewer: Optional[crud.User] = Depends(get_current_user),
):
    if viewer is not None:
        team = crud.get_group(db, group_id)
        if access.is_admin(viewer) and team and team.gym_id == viewer.gym_id:
            pass
        else:
            access.assert_leads_team(db, viewer, team)
        _same_gym_people(db, viewer, [user_id])
    success = crud.add_user_to_group(db, group_id, user_id)
    if not success:
        raise HTTPException(status_code=400, detail="An athlete belongs to exactly one team.")
    return {"message": "Member added"}

@app.delete("/api/groups/{group_id}/members/{user_id}")
def remove_group_member(
    group_id: int,
    user_id: int,
    db: Session = Depends(get_db),
    viewer: Optional[crud.User] = Depends(get_current_user),
):
    if viewer is not None:
        team = crud.get_group(db, group_id)
        if access.is_admin(viewer) and team and team.gym_id == viewer.gym_id:
            pass
        else:
            access.assert_leads_team(db, viewer, team)
    success = crud.remove_user_from_group(db, group_id, user_id)
    if not success:
        raise HTTPException(status_code=400, detail="Could not remove member from group")
    return {"message": "Member removed"}

# -------------------------------------------------------------
# Workout Assignments Endpoints
# -------------------------------------------------------------
def _guard_assignment_target(db: Session, viewer: Optional[crud.User], user_id: Optional[int], group_id: Optional[int], calendar_id: Optional[int] = None):
    if viewer is None:
        return
    if not _staff(viewer):
        raise HTTPException(status_code=403, detail="Athlete accounts do not have coach tools.")
    if user_id:
        athlete = crud.get_user(db, user_id)
        if access.is_admin(viewer):
            if not athlete or athlete.gym_id != viewer.gym_id:
                raise HTTPException(status_code=403, detail="That athlete is not in this gym.")
        elif not access.can_see_user(db, viewer, athlete):
            raise HTTPException(status_code=403, detail="You cannot program that athlete.")
    if group_id:
        access.assert_leads_team(db, viewer, crud.get_group(db, group_id))
    if calendar_id:
        crud.require_calendar(db, viewer, calendar_id)

def _one_target(*ids) -> None:
    if sum(1 for value in ids if value) != 1:
        raise HTTPException(status_code=400, detail="Choose one calendar, one client, or one team")

@app.get("/api/assignments", response_model=List[WorkoutAssignmentResponse])
def list_assignments(
    date: Optional[str] = Query(None),
    user_id: Optional[int] = Query(None),
    group_id: Optional[int] = Query(None),
    calendar_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    viewer: Optional[crud.User] = Depends(get_current_user),
):
    if viewer is not None and not _staff(viewer):
        if user_id and user_id != viewer.id:
            raise HTTPException(status_code=403, detail="You can only view your own workouts.")
        user_id = viewer.id
        group_id = None
        calendar_id = None
    rows = crud.get_assignments(db, date=date, user_id=user_id, group_id=group_id, calendar_id=calendar_id)
    return crud.scope_assignments(db, viewer, rows)

@app.post("/api/assignments", response_model=WorkoutAssignmentResponse, status_code=status.HTTP_201_CREATED)
def create_assignment(
    assign_in: WorkoutAssignmentCreate,
    db: Session = Depends(get_db),
    viewer: Optional[crud.User] = Depends(get_current_user),
):
    _one_target(assign_in.group_id, assign_in.user_id, assign_in.calendar_id)
    _guard_assignment_target(db, viewer, assign_in.user_id, assign_in.group_id, assign_in.calendar_id)
    workout = crud.get_workout(db, assign_in.workout_id)
    if not workout:
        raise HTTPException(status_code=404, detail="Workout not found")
    if viewer is not None:
        assign_in.assigned_by_coach_id = viewer.id
        if viewer.gym_id and workout.gym_id != viewer.gym_id:
            if workout.gym_id is None:
                cloned = crud.clone_workout_for_gym(db, workout, viewer)
                assign_in.workout_id = cloned.id
            else:
                raise HTTPException(status_code=403, detail="That workout belongs to another gym.")
    return crud.create_assignment(db, assign_in)

@app.post("/api/assignments/program", response_model=List[WorkoutAssignmentResponse], status_code=status.HTTP_201_CREATED)
def assign_program(
    req: ProgramAssignmentCreate,
    db: Session = Depends(get_db),
    viewer: Optional[crud.User] = Depends(get_current_user),
):
    if bool(req.group_id) == bool(req.user_id):
        raise HTTPException(status_code=400, detail="Choose either one client or one team")
    _guard_assignment_target(db, viewer, req.user_id, req.group_id)
    if viewer is not None:
        req.assigned_by_coach_id = viewer.id
    result = crud.assign_program(db, req, gym_id=viewer.gym_id if viewer else None)
    if result["dated_count"] == 0:
        raise HTTPException(
            status_code=400,
            detail="That program has no calendar dates yet. Set a date on each workout, or assign a single workout."
        )
    if not result["created"]:
        raise HTTPException(status_code=400, detail="That program is already assigned to this client or team.")
    return result["created"]

@app.delete("/api/assignments/{assignment_id}")
def delete_assignment(assignment_id: int, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    row = db.query(crud.WorkoutAssignment).filter(crud.WorkoutAssignment.id == assignment_id).first()
    if row and not crud.manages_assignment(db, current_user, row):
        raise HTTPException(status_code=403, detail="You cannot change that schedule.")
    success = crud.delete_assignment(db, assignment_id)
    if not success:
        raise HTTPException(status_code=404, detail="Assignment not found")
    return {"message": "Assignment deleted"}

# -------------------------------------------------------------
# Coach Compliance & Overview Endpoints
# -------------------------------------------------------------
@app.get("/api/coach/compliance", response_model=CoachComplianceReport)
def get_coach_compliance(
    date: str = Query(..., description="YYYY-MM-DD"),
    db: Session = Depends(get_db),
    viewer: Optional[crud.User] = Depends(get_current_user),
):
    if viewer is not None and not _staff(viewer):
        raise HTTPException(status_code=403, detail="Athlete accounts do not have coach tools.")
    return crud.get_coach_compliance_report(db, date, viewer=viewer)

class PushToTomorrowRequest(BaseModel):
    user_id: int
    current_date: str

class MarkPresentRequest(BaseModel):
    user_id: int
    workout_id: int
    date: str

@app.post("/api/coach/remediate/push-to-tomorrow")
def push_to_tomorrow(req: PushToTomorrowRequest, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    access.require_staff_of(db, current_user, crud.get_user(db, req.user_id), "That athlete is not on a team you lead.")
    new_date = crud.push_assignment_to_tomorrow(db, req.user_id, req.current_date)
    if not new_date:
        raise HTTPException(status_code=400, detail="Could not reschedule workout")
    return {"message": "Pushed to tomorrow", "new_date": new_date}

@app.post("/api/coach/remediate/mark-present")
def mark_present(req: MarkPresentRequest, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    athlete = access.require_staff_of(db, current_user, crud.get_user(db, req.user_id), "That athlete is not on a team you lead.")
    if not crud.athlete_can_read_workout(db, athlete, req.workout_id):
        raise HTTPException(status_code=403, detail="That workout is not on their schedule.")
    session = crud.mark_athlete_workout_completed(db, req.user_id, req.workout_id, req.date)
    if not session:
        raise HTTPException(status_code=400, detail="Could not mark session complete")
    return {"message": "Marked present and completed", "session_id": session.id}


# -------------------------------------------------------------
# Gym, join codes, schedule
# -------------------------------------------------------------
@app.get("/api/gym/brand", response_model=GymBrand)
def gym_brand(db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    """The signed-in person's gym name and logo: coaches and athletes alike."""
    return crud.gym_brand(db, current_user)

@app.put("/api/gym/brand", response_model=GymBrand)
def set_gym_brand(body: GymBrandWrite, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    """A gym admin sets the gym's logo, or clears it with an empty one."""
    access.require_admin(current_user)
    return crud.set_gym_logo(db, current_user, body.logo)

@app.get("/api/gym/context", response_model=GymContext)
def get_gym_context(db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return {**crud.gym_context(db, current_user), **handouts.context_flags(db, current_user)}

# -------------------------------------------------------------
# Printed handouts: each gym's exercise descriptions, and AI drafts of them
# -------------------------------------------------------------
@app.post("/api/build/quick-add", response_model=QuickAddAnswer)
def quick_add_exercises(body: QuickAddAsk, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    """What a coach said or typed, as a change plan for a day. Nothing is saved."""
    return quick_add.understand(db, current_user, body)

@app.get("/api/handouts/descriptions", response_model=HandoutDescriptions)
def handout_descriptions(db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return handouts.list_descriptions(db, current_user)

@app.put("/api/handouts/descriptions/{exercise_id}", response_model=HandoutDescription)
def save_handout_description(exercise_id: int, body: HandoutDescriptionWrite, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    """A coach saves the text that prints. Saving is the approval."""
    return handouts.save_description(
        db, current_user, exercise_id, body.text, body.image_url, body.discard_draft,
        image_mid_url=body.image_mid_url, image_end_url=body.image_end_url,
    )

@app.post("/api/handouts/descriptions/{exercise_id}/draft", response_model=HandoutDraft)
def draft_handout_description(exercise_id: int, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    """An AI draft, kept beside the gym's text until a coach reads and saves it."""
    return handouts.draft_description(db, current_user, exercise_id)

@app.get("/api/admin/gym-features", response_model=List[GymFeatures])
def gym_features(db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return handouts.list_gym_features(db, current_user)

@app.put("/api/admin/gym-features/{gym_id}", response_model=GymFeatures)
def set_gym_features(gym_id: int, body: GymFeaturesWrite, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return handouts.set_gym_features(db, current_user, gym_id, body.handouts_enabled, body.quick_add_enabled)

@app.get("/api/gym/items", response_model=List[GymSavedItem])
def list_gym_items(
    kind: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: crud.User = Depends(require_auth),
):
    return crud.list_gym_items(db, current_user, kind=kind)

@app.post("/api/gym/items", response_model=GymSavedItem, status_code=status.HTTP_201_CREATED)
def create_gym_item(
    body: GymItemCreate,
    db: Session = Depends(get_db),
    current_user: crud.User = Depends(require_auth),
):
    item = crud.create_gym_item(db, current_user, body.kind, body.body)
    # An athlete's journal entry is for their coach to read, so it is a note like any other.
    entry = item["body"] if isinstance(item.get("body"), dict) else {}
    if item["kind"] == "journal" and journal.entry_shared(entry, current_user):
        text = "\n".join(part for part in (str(entry.get("title") or ""), str(entry.get("body") or "")) if part.strip())
        notify.athlete_wrote(db, current_user, text, "", f"journal:{item['id']}", {"item_id": item["id"]}, journal=True)
    return item

@app.put("/api/gym/items/{item_id}", response_model=GymSavedItem)
def update_gym_item(
    item_id: int,
    body: GymItemUpdate,
    db: Session = Depends(get_db),
    current_user: crud.User = Depends(require_auth),
):
    return crud.update_gym_item(db, current_user, item_id, body.body)

@app.delete("/api/gym/items/{item_id}")
def delete_gym_item(
    item_id: int,
    db: Session = Depends(get_db),
    current_user: crud.User = Depends(require_auth),
):
    crud.delete_gym_item(db, current_user, item_id)
    return {"message": "Removed"}

@app.post("/api/gym/hidden-exercises", status_code=status.HTTP_201_CREATED)
def hide_exercise(
    body: HideExerciseRequest,
    db: Session = Depends(get_db),
    current_user: crud.User = Depends(require_auth),
):
    return crud.hide_exercise_for_coach(db, current_user, body.exercise_id)

@app.delete("/api/gym/hidden-exercises/{exercise_id}")
def unhide_exercise(
    exercise_id: int,
    db: Session = Depends(get_db),
    current_user: crud.User = Depends(require_auth),
):
    return crud.unhide_exercise_for_coach(db, current_user, exercise_id)

@app.post("/api/gym/hidden-chains", status_code=status.HTTP_201_CREATED)
def hide_chain(
    body: HideChainRequest,
    db: Session = Depends(get_db),
    current_user: crud.User = Depends(require_auth),
):
    return crud.hide_chain_for_coach(db, current_user, body.chain_id)

@app.delete("/api/gym/hidden-chains/{chain_id}")
def unhide_chain(
    chain_id: int,
    db: Session = Depends(get_db),
    current_user: crud.User = Depends(require_auth),
):
    return crud.unhide_chain_for_coach(db, current_user, chain_id)

def _add_once(db: Session, add):
    """Run add(). Two requests at the same moment can both find the address free; the one that
    loses runs again and finds the account the other made."""
    try:
        return add()
    except IntegrityError:
        db.rollback()
        return add()

def _send_welcome(db: Session, user: crud.User, password: str, redirect_to: Optional[str], coach: crud.User) -> dict:
    """Email a new athlete how to sign in: their email address and a temporary password.

    wourkout's own email (Resend) is used when it is set up. Otherwise Supabase sends its invite,
    with the password handed to its template. Returns send_login_invite's {"status", "message"}.
    """
    sent = _welcome_email(user, password, redirect_to, coach)
    if sent["status"] not in ("sent", "reset_sent"):
        crud.welcome_not_sent(db, user)
    return sent

def _welcome_email(user: crud.User, password: str, redirect_to: Optional[str], coach: crud.User) -> dict:
    if notify.email_ready() and not crud.is_placeholder_email(user.email):
        link = settings.APP_URL or crud._invite_redirect(redirect_to) or ""
        if notify.send_welcome_email(user, password, link, coach):
            return {"status": "sent", "message": f"Welcome email with a temporary password sent to {user.email}."}
        return {"status": "failed", "message": f"The welcome email to {user.email} could not be sent. Give them the temporary password yourself, or use Send invite to try again."}
    return crud.send_login_invite(user.email, user.name, redirect_to, temp_password=password)

def _send_reset(db: Session, user: crud.User, redirect_to: Optional[str] = None) -> dict:
    """Email a temporary password to someone who has a password of their own, which keeps working."""
    if not notify.email_ready():
        return crud.send_login_invite(user.email, user.name, redirect_to)
    password = crud.start_password_reset(db, user)
    if not password:
        return {"status": "waiting", "message": f"A temporary password was sent to {user.email} not long ago. Ask them to check their spam folder, or try again later."}
    if not notify.send_reset_email(user, password, settings.APP_URL or crud._invite_redirect(redirect_to) or ""):
        crud.cancel_password_reset(db, user)
        return {"status": "failed", "message": f"The email to {user.email} could not be sent. Try again in a few minutes."}
    return {"status": "sent", "message": f"A temporary password was emailed to {user.email}. It works for {crud.RESET_HOURS} hours, and the password they chose still works too."}

def _tell_existing_coach(user: crud.User, was_coach: bool, redirect_to: Optional[str], admin: crud.User) -> dict:
    """Someone who already had an account was added as a coach: no new password, so say what happened."""
    name = (user.name or user.email or "This person").strip()
    if was_coach:
        return {"status": "already_coach", "message": f"{name} is already a coach here, so nothing changed and no email was sent."}
    had = f"{name} already had an account, so it now has the coach role as well. They sign in with the password they already use."
    link = settings.APP_URL or crud._invite_redirect(redirect_to) or ""
    if notify.send_coach_role_email(user, link, admin):
        return {"status": "sent", "message": f"{had} An email telling them was sent to {user.email}."}
    return {"status": "not_sent", "message": f"{had} No email could be sent, so please let them know."}

@app.post("/api/gym/coaches", response_model=GymMemberCreated, status_code=status.HTTP_201_CREATED)
def add_coach(body: GymMemberCreate, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    before = crud.get_user_by_email_or_username(db, body.email.strip().lower())
    was_coach = bool(before and ("coach" in before.roles or before.role == "coach"))
    user, password = _add_once(db, lambda: crud.add_gym_coach(db, current_user, body.name, body.email))
    if password:
        invite = _send_welcome(db, user, password, body.redirect_to, current_user)
    else:
        invite = _tell_existing_coach(user, was_coach, body.redirect_to, current_user)
    return {
        "user": user,
        "temporary_password": password,
        "invite_status": invite and invite["status"],
        "invite_message": invite and invite["message"],
    }

@app.delete("/api/gym/coaches/{user_id}")
def remove_coach(user_id: int, transfer_to: Optional[int] = Query(None), db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    result = crud.remove_gym_coach(db, current_user, user_id, transfer_to)
    return {"message": "Coach removed" if result == "deleted" else "Coach role removed"}

@app.post("/api/gym/athletes", response_model=GymMemberCreated, status_code=status.HTTP_201_CREATED)
def add_athlete(body: GymMemberCreate, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    if not body.team_id:
        raise HTTPException(status_code=400, detail="An athlete belongs to exactly one team.")
    user, password = _add_once(db, lambda: crud.add_gym_athlete(
        db, current_user, body.name, body.email, body.team_id,
        calendar_id=body.calendar_id, new_calendar=body.new_calendar,
    ))
    if not password and crud.just_welcomed(user):
        return {
            "user": user, "temporary_password": None, "invite_status": "just_added",
            "invite_message": f"{user.name} was added a moment ago and their email has already gone to {user.email}. Nothing was sent again.",
        }
    if body.link_only and links.athlete_only(user):
        # A patient: no password to hand over, only a link that opens their workouts.
        sent = links.send_program_link(db, current_user, user, body.redirect_to)
        if sent["status"] != "sent":
            crud.welcome_not_sent(db, user)
        db.refresh(user)
        return {"user": user, "temporary_password": None, "invite_status": sent["status"], "invite_message": sent["message"], "invite_link": sent["link"]}
    # Only a brand-new account needs onboarding; someone already in the system can sign in already.
    invite = _send_welcome(db, user, password, body.redirect_to, current_user) if password else None
    return {
        "user": user,
        "temporary_password": password,
        "invite_status": invite and invite["status"],
        "invite_message": invite and invite["message"],
    }

def _own_athlete_in_gym(db: Session, current_user: crud.User, user_id: int) -> crud.User:
    access.require_gym(current_user)
    athlete = crud.get_user(db, user_id)
    if not athlete or athlete.gym_id != current_user.gym_id:
        raise HTTPException(status_code=404, detail="Athlete not found in this gym.")
    if not access.is_admin(current_user):
        access.assert_own_athlete(db, current_user, athlete)
    return athlete

@app.post("/api/gym/athletes/{user_id}/program-link", response_model=ProgramLinkResponse)
def send_program_link(user_id: int, body: ProgramLinkRequest, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    """Email an athlete a link that opens their workouts with no password, good for 72 hours."""
    athlete = _own_athlete_in_gym(db, current_user, user_id)
    return links.send_program_link(db, current_user, athlete, body.redirect_to, body.note or "")

@app.delete("/api/gym/athletes/{user_id}/program-link")
def turn_off_program_links(user_id: int, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    """Every link this athlete holds stops working now, and reminders stop carrying new ones."""
    athlete = _own_athlete_in_gym(db, current_user, user_id)
    count = links.revoke_all(db, athlete)
    athlete.link_sign_in = False
    db.commit()
    return {"message": "Links turned off.", "revoked": count}

@app.put("/api/gym/athletes/{user_id}/sharing")
def set_athlete_sharing(user_id: int, body: UserUpdate, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return crud.set_athlete_hidden(db, current_user, user_id, bool(body.hidden_from_coaches))

@app.put("/api/gym/athletes/{user_id}/reminder")
def set_athlete_reminder(user_id: int, body: AthleteReminderUpdate, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    """When this athlete's workout reminder goes out: their coach's time, one of their own, or never."""
    athlete = _own_athlete_in_gym(db, current_user, user_id)
    return links.set_reminder_time(db, current_user, athlete, body.time, body.tz)

@app.post("/api/gym/athletes/{user_id}/invite", response_model=LoginInviteResponse)
def invite_athlete(user_id: int, body: LoginInviteRequest, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    access.require_gym(current_user)
    athlete = crud.get_user(db, user_id)
    if not athlete or athlete.gym_id != current_user.gym_id:
        raise HTTPException(status_code=404, detail="Athlete not found in this gym.")
    if not access.is_admin(current_user):
        access.assert_own_athlete(db, current_user, athlete)
    # Someone still on the password they were given gets a new one, since the old one is not
    # kept anywhere to send again. Someone who chose their own is emailed a temporary one,
    # which the coach is not shown.
    if athlete.password_is_temporary and not crud.is_placeholder_email(athlete.email):
        password = crud.issue_temporary_password(db, athlete)
        if not password:
            return {"status": "waiting", "message": f"An email with a temporary password went to {athlete.email} less than a minute ago, so another was not sent. Ask them to check their spam folder."}
        return {**_send_welcome(db, athlete, password, body.redirect_to, current_user), "temporary_password": password}
    if crud.is_placeholder_email(athlete.email):
        return {"status": "no_email", "message": "No invite sent: this athlete has no real email address."}
    return _send_reset(db, athlete, body.redirect_to)

@app.post("/api/gym/athletes/bulk", response_model=BulkAthleteUploadResponse, status_code=status.HTTP_201_CREATED)
def add_athletes_bulk(
    body: BulkAthleteUploadRequest,
    db: Session = Depends(get_db),
    current_user: crud.User = Depends(require_auth),
):
    result = crud.bulk_add_gym_athletes(
        db, current_user, body.team_id, body.athletes,
        calendar_id=body.calendar_id, new_calendar=body.new_calendar,
    )
    for row in result["users"]:
        user = row["user"]
        if row.get("temporary_password") and not crud.is_placeholder_email(user.email):
            invite = _send_welcome(db, user, row["temporary_password"], body.redirect_to, current_user)
            row["invite_status"], row["invite_message"] = invite["status"], invite["message"]
    return result

@app.get("/api/calendar/schedule", response_model=List[CalendarScheduleEntry])
def get_calendar_schedule(
    user_id: Optional[int] = Query(None),
    group_id: Optional[int] = Query(None),
    calendar_id: Optional[int] = Query(None),
    start: Optional[str] = Query(None, pattern=DATE_PATTERN, description="First day, YYYY-MM-DD"),
    end: Optional[str] = Query(None, pattern=DATE_PATTERN, description="Last day, YYYY-MM-DD"),
    db: Session = Depends(get_db),
    viewer: Optional[crud.User] = Depends(get_current_user),
):
    return crud.get_calendar_schedule(
        db, viewer, user_id=user_id, group_id=group_id, calendar_id=calendar_id, start=start, end=end,
    )

@app.get("/api/calendar/week-notes", response_model=List[WeekNoteEntry])
def list_week_notes(
    user_id: Optional[int] = Query(None),
    group_id: Optional[int] = Query(None),
    calendar_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    current_user: crud.User = Depends(require_auth),
):
    return crud.list_week_notes(db, current_user, user_id=user_id, group_id=group_id, calendar_id=calendar_id)

@app.put("/api/calendar/week-notes", response_model=WeekNoteEntry)
def save_week_note(
    body: WeekNoteWrite,
    db: Session = Depends(get_db),
    current_user: crud.User = Depends(require_auth),
):
    return crud.save_week_note(
        db, current_user, body.user_id, body.group_id, body.week_start, body.body,
        calendar_id=body.calendar_id, goals=body.goals, schedule=body.schedule,
    )

# Phases: a named run of days on one calendar, such as a four-week strength phase.
@app.get("/api/calendar/phases", response_model=List[PhaseResponse])
def list_phases(
    user_id: Optional[int] = Query(None),
    group_id: Optional[int] = Query(None),
    calendar_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    current_user: crud.User = Depends(require_auth),
):
    return crud.list_phases(db, current_user, user_id=user_id, group_id=group_id, calendar_id=calendar_id)

@app.post("/api/calendar/phases", response_model=PhaseResponse, status_code=status.HTTP_201_CREATED)
def create_phase(body: PhaseWrite, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return crud.create_phase(db, current_user, body)

@app.put("/api/calendar/phases/{phase_id}", response_model=PhaseResponse)
def update_phase(phase_id: int, body: PhaseWrite, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return crud.update_phase(db, current_user, phase_id, body)

@app.delete("/api/calendar/phases/{phase_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_phase(phase_id: int, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    crud.delete_phase(db, current_user, phase_id)

# -------------------------------------------------------------
# Calendars: a named programme an athlete follows
# -------------------------------------------------------------
@app.get("/api/calendars", response_model=List[CalendarResponse])
def list_calendars(db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return crud.list_calendars(db, current_user)

@app.post("/api/calendars", response_model=CalendarResponse, status_code=status.HTTP_201_CREATED)
def create_calendar(body: CalendarCreate, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    calendar = crud.create_calendar(db, current_user, body.name)
    return crud.calendar_payload(db, calendar)

@app.put("/api/calendars/{calendar_id}/sharing", response_model=CalendarResponse)
def set_calendar_sharing(calendar_id: int, body: CalendarUpdate, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    calendar = crud.set_calendar_hidden(db, current_user, calendar_id, bool(body.hidden_from_coaches))
    return crud.calendar_payload(db, calendar)

@app.put("/api/calendars/{calendar_id}", response_model=CalendarResponse)
def update_calendar(
    calendar_id: int,
    body: CalendarUpdate,
    db: Session = Depends(get_db),
    current_user: crud.User = Depends(require_auth),
):
    calendar = crud.update_calendar(db, current_user, calendar_id, name=body.name, athlete_ids=body.athlete_ids)
    return crud.calendar_payload(db, calendar)

@app.delete("/api/calendars/{calendar_id}")
def delete_calendar(calendar_id: int, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    crud.delete_calendar(db, current_user, calendar_id)
    return {"message": "Calendar deleted"}

def _coach_calendar(db: Session, viewer: crud.User, calendar_id: int):
    if not _staff(viewer):
        raise HTTPException(status_code=403, detail="Athlete accounts do not have coach tools.")
    return crud.require_calendar(db, viewer, calendar_id)

def _recurring_rule(db: Session, viewer: crud.User, rule_id: int):
    rule = db.query(recurring.RecurringQuestionnaire).filter(recurring.RecurringQuestionnaire.id == rule_id).first()
    if not rule:
        raise HTTPException(status_code=404, detail="That recurring questionnaire is already gone.")
    _coach_calendar(db, viewer, rule.calendar_id)
    return rule

# A questionnaire that repeats on a calendar until an end date.
@app.post("/api/calendars/{calendar_id}/recurring", response_model=RecurringResponse, status_code=status.HTTP_201_CREATED)
def create_recurring(calendar_id: int, body: RecurringWrite, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return recurring.create(db, current_user, _coach_calendar(db, current_user, calendar_id), body)

@app.put("/api/recurring/{rule_id}", response_model=RecurringResponse)
def update_recurring(rule_id: int, body: RecurringWrite, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return recurring.change(db, current_user, _recurring_rule(db, current_user, rule_id), body)

@app.delete("/api/recurring/{rule_id}")
def stop_recurring(rule_id: int, today: Optional[str] = Query(None), db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return {"days": recurring.stop(db, _recurring_rule(db, current_user, rule_id), today)}

@app.get("/api/personal-bests", response_model=List[PersonalBest])
def list_personal_bests(
    user_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    current_user: crud.User = Depends(require_auth),
):
    return crud.personal_bests(db, current_user, user_id=user_id)

@app.get("/api/gym/activity")
def get_gym_activity(
    db: Session = Depends(get_db),
    current_user: crud.User = Depends(require_auth),
):
    return crud.get_gym_activity(db, current_user)

@app.delete("/api/gym/athletes/{user_id}")
def remove_athlete(user_id: int, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    crud.remove_athlete(db, current_user, user_id)
    return {"message": "Athlete removed"}

@app.post("/api/gym/teams/{team_id}/move", response_model=GroupResponse)
def move_team(team_id: int, body: MoveTeamRequest, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return crud.move_team(db, current_user, team_id, body.coach_id)

@app.post("/api/gyms", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
def create_gym(body: GymCreate, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return crud.create_own_gym(db, current_user, body.name)

@app.post("/api/join-codes", response_model=JoinCodeResponse, status_code=status.HTTP_201_CREATED)
def create_join_code(body: JoinCodeCreate, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return crud.create_join_code(db, current_user, body.kind, body.team_id, body.calendar_id)

@app.get("/api/join-codes", response_model=List[JoinCodeResponse])
def get_join_codes(db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return crud.list_join_codes(db, current_user)

@app.delete("/api/join-codes/{code_id}")
def delete_join_code(code_id: int, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    success = crud.delete_join_code(db, current_user, code_id)
    if not success:
        raise HTTPException(status_code=404, detail="Join code not found")
    return {"message": "Join code deleted"}

@app.post("/api/join-codes/redeem", response_model=UserResponse)
def redeem_join_code(body: JoinCodeRedeem, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return crud.redeem_join_code(db, current_user, body.code)

@app.get("/api/my/schedule", response_model=List[ScheduleItem])
def my_schedule(
    start: Optional[str] = Query(None, pattern=DATE_PATTERN, description="First day, YYYY-MM-DD"),
    end: Optional[str] = Query(None, pattern=DATE_PATTERN, description="Last day, YYYY-MM-DD"),
    workouts: bool = Query(False, description="Include each day's full workout"),
    db: Session = Depends(get_db),
    current_user: crud.User = Depends(require_auth),
):
    return crud.schedule_for_athlete(db, current_user, start=start, end=end, with_workouts=workouts)

@app.get("/api/athletes/{user_id}/progress", response_model=List[DayProgress])
def athlete_progress(
    user_id: int,
    start: str = Query(..., pattern=DATE_PATTERN, description="First day, YYYY-MM-DD"),
    end: str = Query(..., pattern=DATE_PATTERN, description="Last day, YYYY-MM-DD"),
    db: Session = Depends(get_db),
    current_user: crud.User = Depends(require_auth),
):
    return crud.athlete_progress(db, current_user, user_id, start, end)

@app.post("/api/my/note", response_model=ScheduleItem)
def my_note(body: AthleteNoteRequest, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    session, message = journal.athlete_message(db, current_user, body.workout_id, body.note)
    if message:
        notify.athlete_wrote(
            db, current_user, message.body, session.workout.title if session.workout else "", f"msg:{message.id}",
            {"session_id": session.id, "workout_id": session.workout_id},
        )
    rows = crud.schedule_for_athlete(db, current_user, workout_id=session.workout_id)
    match = next((row for row in rows if row["workout_id"] == session.workout_id), None)
    if not match:
        raise HTTPException(status_code=404, detail="Workout not found on your schedule.")
    return match

@app.post("/api/coach/assign", response_model=WorkoutAssignmentResponse, status_code=status.HTTP_201_CREATED)
def coach_assign(body: CoachAssignRequest, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    if not _staff(current_user):
        raise HTTPException(status_code=403, detail="Athlete accounts do not have coach tools.")
    return crud.assign_workout_to_athlete(
        db, current_user, body.athlete_id, body.title, body.scheduled_date,
        body.exercise_name or "Back Squat", body.sets or 3, body.reps or "5",
        body.weight or "60", body.notes or "",
    )


# -------------------------------------------------------------
# Workout reminders
# -------------------------------------------------------------
@app.post("/api/cron/reminders")
def send_workout_reminders(request: Request, db: Session = Depends(get_db)):
    """Called by a scheduler every few minutes. Sends today's reminder to whoever is due one."""
    secret = settings.CRON_SECRET
    if not secret:
        raise HTTPException(status_code=404, detail="Not found")
    if not hmac.compare_digest(request.headers.get("x-cron-key", ""), secret):
        raise HTTPException(status_code=403, detail="Forbidden")
    result = links.run_reminders(db)
    # The same call sends the invoices that are on a schedule, so there is one scheduler to run.
    try:
        result["invoices"] = invoices.run_due(db)
    except Exception as exc:
        db.rollback()
        logger.warning(f"Scheduled invoices failed: {exc}")
    return result

# -------------------------------------------------------------
# Invoices: the gym's billing details, schedules, and what was sent
# -------------------------------------------------------------
def _pdf_response(filename: str, content: bytes) -> Response:
    return Response(content=content, media_type="application/pdf", headers={
        "Content-Disposition": f'inline; filename="{filename}"', "Cache-Control": "no-store",
    })

@app.get("/api/invoices")
def invoices_overview(db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return invoices.overview(db, current_user)

@app.put("/api/invoices/settings")
def save_invoice_settings(body: InvoiceSettingsWrite, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    """A gym admin sets what is printed at the top of the gym's invoices."""
    return invoices.save_settings(db, current_user, body.model_dump())

@app.post("/api/invoices/plans", status_code=status.HTTP_201_CREATED)
def create_invoice_plan(body: InvoicePlanWrite, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return invoices.create_plan(db, current_user, body.model_dump())

@app.put("/api/invoices/plans/{plan_id}")
def update_invoice_plan(plan_id: int, body: InvoicePlanWrite, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return invoices.update_plan(db, current_user, plan_id, body.model_dump(exclude_unset=True))

@app.delete("/api/invoices/plans/{plan_id}")
def delete_invoice_plan(plan_id: int, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return invoices.delete_plan(db, current_user, plan_id)

@app.get("/api/invoices/plans/{plan_id}/preview.pdf")
def preview_invoice_plan(plan_id: int, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return _pdf_response("Invoice-preview.pdf", invoices.preview_plan(db, current_user, plan_id))

@app.post("/api/invoices", status_code=status.HTTP_201_CREATED)
def send_invoice_now(body: InvoiceSendWrite, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    """A one-off invoice, issued today and emailed straight away."""
    return invoices.send_now(db, current_user, body.model_dump())

@app.put("/api/invoices/{invoice_id}")
def set_invoice_status(invoice_id: int, body: InvoiceStatusWrite, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return invoices.set_status(db, current_user, invoice_id, body.status, body.tz or "")

@app.post("/api/invoices/{invoice_id}/send")
def resend_invoice(invoice_id: int, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return invoices.resend(db, current_user, invoice_id)

@app.get("/api/invoices/{invoice_id}/pdf")
def invoice_pdf_file(invoice_id: int, db: Session = Depends(get_db), current_user: crud.User = Depends(require_auth)):
    return _pdf_response(*invoices.pdf(db, current_user, invoice_id))

def _stop_page(title: str, body: str) -> HTMLResponse:
    return HTMLResponse(
        "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\">"
        "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">"
        "<meta name=\"robots\" content=\"noindex\"><title>wourkout reminders</title>"
        "<style>body{font:16px/1.5 system-ui,sans-serif;max-width:28rem;margin:12vh auto;padding:0 1.25rem;color:#1c1c1c}"
        "button{font:inherit;padding:.6rem 1.1rem;border-radius:8px;border:0;background:#c8102e;color:#fff;cursor:pointer}"
        "p{color:#444}</style></head><body>"
        f"<h1 style=\"font-size:1.35rem\">{html.escape(title)}</h1>{body}</body></html>"
    )

# A plain page, so it works from an email with nobody signed in. Opening it changes nothing:
# mail scanners follow links, so stopping takes the button.
@app.get("/reminders/stop", include_in_schema=False)
def stop_reminders_page(u: int = Query(0), k: str = Query(""), db: Session = Depends(get_db)):
    user = links.stop_user(db, u, k)
    if not user:
        return _stop_page("This link does not work", "<p>Open the newest reminder email and try its link.</p>")
    return _stop_page(
        "Stop workout reminders?",
        f"<p>Reminder emails to {html.escape(user.email or '')} will stop. Your workouts stay where they are.</p>"
        f"<form method=\"post\" action=\"/reminders/stop?u={user.id}&amp;k={html.escape(k)}\"><button type=\"submit\">Stop reminders</button></form>",
    )

@app.post("/reminders/stop", include_in_schema=False)
def stop_reminders(u: int = Query(0), k: str = Query(""), db: Session = Depends(get_db)):
    user = links.stop_user(db, u, k)
    if not user:
        return _stop_page("This link does not work", "<p>Open the newest reminder email and try its link.</p>")
    links.stop_reminders(db, user)
    return _stop_page("Reminders are off", "<p>You will not get workout reminder emails. Your coach or physio can still send you a link to your program.</p>")


# Mount static directory for frontend assets
static_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "static")
if os.path.exists(static_path):
    app.mount("/static", StaticFiles(directory=static_path), name="static")

# Links in index.html get ?v=<content hash>, so a file's URL changes exactly when
# the file does. Browsers and any CDN in front can then keep it for a year.
ASSET_LINK = re.compile(r'"(/static/[\w./-]+\.(?:js|css))"')
_index_cache = {"key": None, "html": ""}

def _asset_hash(rel_path: str) -> str:
    with open(os.path.join(static_path, rel_path[len("/static/"):]), "rb") as fh:
        return hashlib.sha256(fh.read()).hexdigest()[:12]

def _versioned_index(index_file: str) -> str:
    with open(index_file, encoding="utf-8") as fh:
        html = fh.read()
    assets = ASSET_LINK.findall(html)
    key = tuple(os.path.getmtime(p) for p in [index_file] + [os.path.join(static_path, a[len("/static/"):]) for a in assets])
    if _index_cache["key"] != key:
        _index_cache["html"] = ASSET_LINK.sub(lambda m: f'"{m.group(1)}?v={_asset_hash(m.group(1))}"', html)
        _index_cache["key"] = key
    return _index_cache["html"]

# The home screen manifest lives at the root so the installed app covers the whole site.
@app.get("/manifest.webmanifest", include_in_schema=False)
def serve_manifest():
    return FileResponse(os.path.join(static_path, "manifest.webmanifest"), media_type="application/manifest+json")

# Phones ask for these at the root without being told where they are.
@app.get("/apple-touch-icon.png", include_in_schema=False)
@app.get("/apple-touch-icon-precomposed.png", include_in_schema=False)
def serve_touch_icon():
    return FileResponse(os.path.join(static_path, "icons", "apple-touch-icon.png"), media_type="image/png")

@app.get("/apple-touch-icon-{size}.png", include_in_schema=False)
def serve_sized_touch_icon(size: str):
    # Older iPhones ask for a sized icon (apple-touch-icon-240x240-precomposed.png) first.
    if not re.fullmatch(r"\d{2,3}x\d{2,3}(-precomposed)?", size):
        raise HTTPException(status_code=404)
    return serve_touch_icon()

@app.get("/robots.txt", include_in_schema=False)
def serve_robots():
    return PlainTextResponse("User-agent: *\nDisallow: /api/\n")

# The App Store and the sign-in screen both link here.
@app.get("/privacy", include_in_schema=False)
def serve_privacy():
    with open(os.path.join(static_path, "privacy.html"), encoding="utf-8") as fh:
        page = fh.read()
    contact = html.escape(settings.PRIVACY_CONTACT_EMAIL)
    line = f'Write to <a href="mailto:{contact}">{contact}</a>, or ask your coach.' if contact else "Ask your coach, who can reach us."
    return HTMLResponse(page.replace("{{contact}}", line), headers={"Cache-Control": "no-cache"})

@app.get("/favicon.png", include_in_schema=False)
@app.get("/favicon.ico", include_in_schema=False)
def serve_favicon():
    return FileResponse(os.path.join(static_path, "icons", "icon-192.png"), media_type="image/png")

@app.api_route("/", methods=["GET", "HEAD"])
def serve_index():
    index_file = os.path.join(static_path, "index.html")
    if os.path.exists(index_file):
        return HTMLResponse(_versioned_index(index_file))
    return {"message": "wourkout"}

@app.middleware("http")
async def cache_headers(request, call_next):
    response = await call_next(request)
    path = request.url.path
    if path.startswith("/static/"):
        versioned = "v" in request.query_params
        response.headers["Cache-Control"] = "public, max-age=31536000, immutable" if versioned else "no-cache"
    elif path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    elif path == "/":
        response.headers["Cache-Control"] = "no-cache"
    return response

app.add_middleware(GZipMiddleware, minimum_size=1000)
