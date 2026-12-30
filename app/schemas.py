from datetime import datetime
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, ConfigDict, Field

# Exercise Schemas
class ExerciseBase(BaseModel):
    name: str
    category: Optional[str] = "Strength"
    default_notes: Optional[str] = ""
    video_url: Optional[str] = ""
    default_sets: Optional[int] = 1
    default_reps: Optional[str] = "1"
    default_load: Optional[str] = ""
    default_rest: Optional[str] = ""
    default_tempo: Optional[str] = ""
    default_velocity: Optional[str] = ""
    default_power: Optional[str] = ""
    default_pct: Optional[str] = ""
    default_rest_rep: Optional[str] = ""
    default_distance: Optional[str] = ""
    default_time: Optional[str] = ""
    intensity_kind: Optional[str] = ""
    intensity_value: Optional[str] = ""
    default_stations: Optional[str] = ""
    completion_only: Optional[bool] = False

class ExerciseCreate(ExerciseBase):
    # Alternate intensity keys. An exercise still stores only one kind.
    rpe: Optional[str] = None
    rir: Optional[str] = None
    pct_1rm: Optional[str] = None

class ExerciseImportRequest(BaseModel):
    rows: List[ExerciseCreate] = []
    on_existing: str = "skip"  # or "update": fill in the cells the file has

class ExerciseImportError(BaseModel):
    row: int
    message: str

class ExerciseImportResponse(BaseModel):
    created: int = 0
    updated: int = 0
    skipped: int = 0
    unhidden: int = 0
    errors: List[ExerciseImportError] = []

class ExerciseUpdate(BaseModel):
    name: Optional[str] = None
    category: Optional[str] = None
    default_notes: Optional[str] = None
    video_url: Optional[str] = None
    default_sets: Optional[int] = None
    default_reps: Optional[str] = None
    default_load: Optional[str] = None
    default_rest: Optional[str] = None
    default_tempo: Optional[str] = None
    default_velocity: Optional[str] = None
    default_power: Optional[str] = None
    default_pct: Optional[str] = None
    default_rest_rep: Optional[str] = None
    default_distance: Optional[str] = None
    default_time: Optional[str] = None
    intensity_kind: Optional[str] = None
    intensity_value: Optional[str] = None
    default_stations: Optional[str] = None
    completion_only: Optional[bool] = None
    rpe: Optional[str] = None
    rir: Optional[str] = None
    pct_1rm: Optional[str] = None
    # Which layer the defaults save to: "coach" (the default), "gym" (gym admins), "shared" (app owner).
    scope: Optional[str] = None
    # Fields that stop being this layer's own and follow the layer below again.
    reset_fields: Optional[List[str]] = None

class QuestionWrite(BaseModel):
    text: str
    answer_type: str = "scale"
    # Left out of an edit, each of these keeps what the question has.
    note: Optional[str] = None
    scale_min: Optional[int] = None
    scale_max: Optional[int] = None
    scale_low: Optional[str] = None
    scale_high: Optional[str] = None
    required: Optional[bool] = None

class QuestionResponse(BaseModel):
    id: int
    text: str
    answer_type: str = "scale"
    note: str = ""
    scale_min: int = 1
    scale_max: int = 10
    scale_low: str = ""
    scale_high: str = ""
    required: bool = True
    model_config = ConfigDict(from_attributes=True)

class QuestionnaireWrite(BaseModel):
    name: str
    question_ids: List[int] = []

class ExerciseResponse(ExerciseBase):
    id: int
    created_at: datetime
    created_by: Optional[int] = None
    # Set when only this gym has it. Empty: it is in the shared list.
    gym_id: Optional[int] = None
    questions: List[QuestionResponse] = []
    # Where each default this coach sees comes from: "coach" (their own) or "gym". Absent = the shared list.
    sources: Dict[str, str] = {}
    # For a value the coach or gym set: what it would be without that.
    inherited: Dict[str, Any] = {}
    # Whether this person may rename it or change its category.
    can_edit_name: bool = False
    # The shared list's name for it, when this gym calls it something else. Saved programs still say it.
    renamed_from: str = ""
    model_config = ConfigDict(from_attributes=True)

# Workout Exercise Schemas
class WorkoutExerciseBase(BaseModel):
    exercise_id: int
    superset_group: Optional[str] = "A"
    order_index: Optional[int] = 0
    prescription_text: Optional[str] = ""
    prescribed_sets: Optional[int] = 3
    target_reps: Optional[str] = "10"
    target_weight: Optional[str] = "0"
    rest_seconds: Optional[int] = 0
    notes: Optional[str] = ""
    is_ea: Optional[bool] = False
    id: Optional[int] = None
    chain_id: Optional[int] = None
    chain_instance: Optional[str] = ""
    chain_name: Optional[str] = ""
    chain_kind: Optional[str] = ""
    chain_order: Optional[int] = 0
    chain_coach_open: Optional[bool] = False
    chain_athlete_open: Optional[bool] = False

class WorkoutExerciseCreate(WorkoutExerciseBase):
    pass

class WorkoutExerciseResponse(WorkoutExerciseBase):
    id: int
    workout_id: int
    # The video as the coach who programmed the day set it (or their gym, or the shared list).
    video_url: Optional[str] = ""
    exercise: ExerciseResponse
    model_config = ConfigDict(from_attributes=True)

class ChainMemberInput(BaseModel):
    exercise_id: int
    sets: Optional[int] = None
    reps: Optional[str] = None
    time: Optional[str] = None
    distance: Optional[str] = None
    notes: Optional[str] = None
    per_side: Optional[bool] = False

class ChainWrite(BaseModel):
    name: str
    kind: str
    members: List[ChainMemberInput] = []

class ChainEditRequest(BaseModel):
    scope: str
    source: str
    workout_id: Optional[int] = None
    name: str
    kind: str
    members: List[ChainMemberInput] = []

class ChainMemberExercise(BaseModel):
    id: int
    name: str
    category: Optional[str] = ""
    video_url: Optional[str] = ""
    model_config = ConfigDict(from_attributes=True)

class ChainMemberResponse(BaseModel):
    id: int
    exercise_id: int
    order_index: int
    sets: Optional[int] = None
    reps: Optional[str] = None
    time: Optional[str] = None
    distance: Optional[str] = None
    notes: Optional[str] = None
    per_side: Optional[bool] = False
    exercise: ChainMemberExercise
    model_config = ConfigDict(from_attributes=True)

class ChainFoldRequest(BaseModel):
    chain_instance: str
    audience: str
    expanded: bool

class ChainResponse(BaseModel):
    id: int
    name: str
    kind: str
    created_by: Optional[int] = None
    # The coach who made it and the gym's admins change it. Others can change it on one day only.
    can_edit: bool = False
    created_at: datetime
    members: List[ChainMemberResponse] = []
    model_config = ConfigDict(from_attributes=True)

class ChainEditResponse(BaseModel):
    chain: ChainResponse
    updated_workout_ids: List[int] = []

# Set Log Schemas
class SetLogBase(BaseModel):
    workout_exercise_id: int
    set_number: int
    weight: float = 0.0
    reps: float = 0.0
    rest_seconds: int = 0
    details: str = ""
    completed: bool = False

class SetLogCreate(SetLogBase):
    session_id: int

class SetLogUpdate(BaseModel):
    weight: Optional[float] = None
    reps: Optional[float] = None
    completed: Optional[bool] = None

class SetLogResponse(SetLogBase):
    id: int
    session_id: int
    logged_at: datetime
    model_config = ConfigDict(from_attributes=True)

# Workout Schemas
class WorkoutBase(BaseModel):
    title: str
    program_name: Optional[str] = "General"
    scheduled_date: Optional[str] = ""
    calendar_date: Optional[str] = ""
    week_number: Optional[int] = 1
    day_of_week: Optional[str] = "Monday"
    description: Optional[str] = ""

class WorkoutCreate(WorkoutBase):
    exercises: Optional[List[WorkoutExerciseCreate]] = []

class WorkoutUpdate(BaseModel):
    title: Optional[str] = None
    program_name: Optional[str] = None
    scheduled_date: Optional[str] = None
    calendar_date: Optional[str] = None
    week_number: Optional[int] = None
    day_of_week: Optional[str] = None
    description: Optional[str] = None
    exercises: Optional[List[WorkoutExerciseCreate]] = None

class WorkoutResponse(WorkoutBase):
    id: int
    created_at: datetime
    exercise_count: Optional[int] = 0
    is_completed: Optional[bool] = False
    model_config = ConfigDict(from_attributes=True)

class WorkoutDetailResponse(WorkoutBase):
    id: int
    created_at: datetime
    exercises: List[WorkoutExerciseResponse] = []
    model_config = ConfigDict(from_attributes=True)

# Copy Week & Calendar Schemas
class CopyWeekRequest(BaseModel):
    source_program: str
    source_week_number: int
    target_program: Optional[str] = None
    target_start_date: str  # YYYY-MM-DD
    target_week_number: Optional[int] = 2
    repeat_weeks: Optional[int] = 1
    weight_progression_lbs: Optional[float] = 0.0

class RescheduleWorkoutRequest(BaseModel):
    calendar_date: str  # YYYY-MM-DD

class CalendarWorkoutItem(BaseModel):
    id: int
    title: str
    program_name: str
    exercise_count: int
    is_completed: bool

class CalendarDayResponse(BaseModel):
    date: str  # YYYY-MM-DD
    workouts: List[CalendarWorkoutItem] = []

class AddWorkoutToDayRequest(BaseModel):
    workout_id: int
    program_name: str
    week_number: int
    day_of_week: str
    calendar_date: Optional[str] = None
    duplicate_as_new: Optional[bool] = True

class SaveProgramTemplateRequest(BaseModel):
    source_program: str
    source_week_number: int
    new_program_name: str

# Session Schemas
class WorkoutSessionCreate(BaseModel):
    workout_id: int
    notes: Optional[str] = ""

class WorkoutSessionResponse(BaseModel):
    id: int
    workout_id: int
    user_id: Optional[int] = None
    start_time: datetime
    end_time: Optional[datetime] = None
    completed: bool
    notes: str
    duration_minutes: Optional[int] = None
    model_config = ConfigDict(from_attributes=True)

class SessionDurationWrite(BaseModel):
    minutes: Optional[int] = None

class SessionExerciseNote(BaseModel):
    workout_exercise_id: int
    body: str = ""
    model_config = ConfigDict(from_attributes=True)

class SessionExerciseThread(BaseModel):
    workout_exercise_id: int
    count: int = 0

class WorkoutSessionDetailResponse(WorkoutSessionResponse):
    workout: WorkoutDetailResponse
    set_logs: List[SetLogResponse] = []
    # What the athlete wrote about each exercise that day.
    exercise_notes: List[SessionExerciseNote] = []
    exercise_threads: List[SessionExerciseThread] = []
    model_config = ConfigDict(from_attributes=True)

class ExerciseNoteWrite(BaseModel):
    workout_exercise_id: int
    body: str = ""

class SessionMessageWrite(BaseModel):
    body: str
    # Set to write in one exercise's Feedback thread; left out for the thread on the workout.
    workout_exercise_id: Optional[int] = None

class QuestionFlagWrite(BaseModel):
    op: str = ""
    value: str = ""

class QuestionnaireNotifyWrite(BaseModel):
    mode: str = ""

class NotificationsRead(BaseModel):
    ids: List[int] = []
    all: bool = False

class NotificationSettingsWrite(BaseModel):
    prefs: Dict[str, Any] = {}

# Personal Record Schemas
# User & Team/Group Schemas
class UserBase(BaseModel):
    name: str
    email: str
    username: Optional[str] = None
    role: str = "athlete"  # 'coach', 'athlete', 'admin' (or legacy 'student')
    title: Optional[str] = "Athlete"
    avatar_color: Optional[str] = "#0ea5e9"
    status_badge: Optional[str] = "Active"
    position_tag: Optional[str] = "Athlete"
    load_unit: str = "kg"  # 'lbs' or 'kg'. Lives on the athlete, not on a workout.
    distance_unit: str = "m"  # metres, km, yards, or miles. Lives on the athlete, not on an exercise.

class UserCreate(UserBase):
    password: Optional[str] = None

class UserUpdate(BaseModel):
    name: Optional[str] = None
    email: Optional[str] = None
    username: Optional[str] = None
    password: Optional[str] = None
    role: Optional[str] = None
    title: Optional[str] = None
    avatar_color: Optional[str] = None
    status_badge: Optional[str] = None
    position_tag: Optional[str] = None
    load_unit: Optional[str] = None
    distance_unit: Optional[str] = None
    is_active: Optional[bool] = None
    calendar_id: Optional[int] = None
    hidden_from_coaches: Optional[bool] = None

class UserBrief(BaseModel):
    id: int
    name: str
    email: str
    username: Optional[str] = None
    role: str
    title: str
    avatar_color: str
    status_badge: Optional[str] = "Active"
    position_tag: Optional[str] = "Athlete"
    model_config = ConfigDict(from_attributes=True)

class PersonalRecordCreate(BaseModel):
    exercise_id: int
    user_id: Optional[int] = None
    weight: float
    reps: Optional[int] = 1
    notes: Optional[str] = ""

class PersonalRecordUpdate(BaseModel):
    exercise_id: Optional[int] = None
    user_id: Optional[int] = None
    weight: Optional[float] = None
    reps: Optional[int] = None
    notes: Optional[str] = None

class PersonalRecordResponse(BaseModel):
    id: int
    exercise_id: int
    user_id: Optional[int] = None
    user: Optional[UserBrief] = None
    weight: float
    reps: int
    notes: str
    date: datetime
    exercise: ExerciseResponse
    model_config = ConfigDict(from_attributes=True)

class GroupBase(BaseModel):
    name: str
    description: Optional[str] = ""
    color: Optional[str] = "#3b82f6"
    coach_id: Optional[int] = None

class GroupCreate(GroupBase):
    pass

class GroupUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    color: Optional[str] = None
    coach_id: Optional[int] = None

class GroupBrief(GroupBase):
    id: int
    model_config = ConfigDict(from_attributes=True)

class GroupResponse(GroupBase):
    id: int
    created_at: datetime
    member_count: int = 0
    members: List[UserBrief] = []
    model_config = ConfigDict(from_attributes=True)

class UserResponse(UserBase):
    id: int
    supabase_uid: Optional[str] = None
    calendar_id: Optional[int] = None
    is_active: bool = True
    password_is_temporary: Optional[bool] = False
    # Opens their workouts from an emailed link, with no password: a physio's patient, say.
    link_sign_in: Optional[bool] = False
    created_at: datetime
    groups: List[GroupBrief] = []
    is_admin: bool = False
    is_coach: bool = False
    is_athlete: bool = False
    gym_id: Optional[int] = None
    gym_name: Optional[str] = None
    team_id: Optional[int] = None
    team_name: Optional[str] = None
    roles: List[str] = []
    needs_onboarding: bool = False
    needs_contact_consent: bool = False
    contact_consent_at: Optional[datetime] = None
    model_config = ConfigDict(from_attributes=True)

class ContactConsent(BaseModel):
    allowed: bool

# Authentication Schemas
class UserRegister(BaseModel):
    name: str
    email: str
    password: Optional[str] = ""
    username: Optional[str] = None
    role: Optional[str] = "athlete"  # 'coach', 'athlete', 'admin'
    title: Optional[str] = None
    position_tag: Optional[str] = None
    supabase_uid: Optional[str] = None

class UserLogin(BaseModel):
    email_or_username: Optional[str] = None
    identity: Optional[str] = None
    username: Optional[str] = None
    email: Optional[str] = None
    password: str

    @property
    def identifier(self) -> str:
        return (self.email_or_username or self.identity or self.username or self.email or "").strip()

class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserResponse

class LinkSignIn(BaseModel):
    token: str
    redirect_to: Optional[str] = None

class ProgramLinkRequest(BaseModel):
    redirect_to: Optional[str] = None
    # A line or two from the coach, put in the email.
    note: Optional[str] = ""

class AthleteReminderUpdate(BaseModel):
    # "" follows the coach's reminder settings, "HH:MM" is this athlete's own time, "off" is never.
    time: str = ""
    # The time zone of the coach setting it. Kept as the coach's reminder time zone when they
    # have not turned their general reminders on (which is when that zone is otherwise chosen).
    tz: Optional[str] = None

class ProgramLinkResponse(BaseModel):
    status: str
    message: str
    link: str = ""
    expires_at: Optional[datetime] = None

class SavedProgramWrite(BaseModel):
    title: str
    notes: Optional[str] = ""
    # Days from the first to the last saved, counting both, so rest days at the end are kept.
    day_count: Optional[int] = 0
    days: List[dict] = []

class SavedProgramUpdate(BaseModel):
    title: Optional[str] = None
    notes: Optional[str] = None

class SavedProgramResponse(BaseModel):
    id: int
    title: str
    notes: str = ""
    day_count: int = 1
    workout_count: int = 0
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None
    # Only when one program is opened.
    days: Optional[List[dict]] = None

class HandoutDescription(BaseModel):
    exercise_id: int
    # What prints: a coach saved it.
    text: str = ""
    # An AI draft waiting for a coach. It never prints.
    draft: str = ""
    # Pictures of the start, middle and end of the movement.
    image_url: str = ""
    image_mid_url: str = ""
    image_end_url: str = ""
    approved_at: Optional[datetime] = None
    drafted_at: Optional[datetime] = None

class HandoutDescriptions(BaseModel):
    ai_ready: bool = False
    drafts_used: int = 0
    drafts_cap: int = 0
    rows: List[HandoutDescription] = []

class HandoutDraft(HandoutDescription):
    ai_ready: bool = False
    drafts_used: int = 0
    drafts_cap: int = 0

class HandoutDescriptionWrite(BaseModel):
    # Left out, a field is not changed. An empty text removes the description.
    text: Optional[str] = None
    image_url: Optional[str] = None
    image_mid_url: Optional[str] = None
    image_end_url: Optional[str] = None
    discard_draft: bool = False

class QuickCalendarItem(BaseModel):
    # What the page calls it, so a change can point back at it.
    ref: str = Field("", max_length=16)
    letter: str = Field("", max_length=4)
    name: str = Field("", max_length=255)
    kind: str = Field("", max_length=20)
    dose: str = Field("", max_length=200)
    # The ref of the chain it is in, if any.
    chain: str = Field("", max_length=16)

class QuickCalendarChain(BaseModel):
    ref: str = Field("", max_length=16)
    letter: str = Field("", max_length=4)
    name: str = Field("", max_length=255)
    kind: str = Field("", max_length=40)

class QuickCalendarDay(BaseModel):
    date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    title: str = Field("", max_length=255)
    items: List[QuickCalendarItem] = Field([], max_length=60)
    chains: List[QuickCalendarChain] = Field([], max_length=60)

class QuickCalendarPhase(BaseModel):
    name: str = Field("", max_length=255)
    start: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    end: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")

class QuickAddAsk(BaseModel):
    text: str = ""
    # The day the dialog was opened on, and the calendar around it. Without them, only exercises
    # can be added.
    date: Optional[str] = Field(None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    today: Optional[str] = Field(None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    # The dates the coach chose to work in. Only their days are sent.
    start: Optional[str] = Field(None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    end: Optional[str] = Field(None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    days: List[QuickCalendarDay] = Field([], max_length=182)
    phases: List[QuickCalendarPhase] = Field([], max_length=60)

class QuickAddCandidate(BaseModel):
    kind: str = "exercise"
    id: int = 0
    name: str = ""

class QuickAddItem(BaseModel):
    # A library exercise or chain name when known, else the name as the coach said it.
    name: str
    known: bool = False
    said: str = ""
    kind: str = "exercise"
    id: int = 0
    matched_by: str = ""
    candidates: List[QuickAddCandidate] = []
    letter: str = ""
    sets: str = ""
    reps: str = ""
    load: str = ""
    rest: str = ""
    time: str = ""
    distance: str = ""
    intensity: str = ""
    intensity_kind: str = ""
    tempo: str = ""
    note: str = ""
    # The day it goes on, when that is not the day the dialog was opened on.
    date: str = ""

class QuickChange(BaseModel):
    """One change to what is already on the calendar. `op` says which of the rest it uses."""
    op: str
    date: str = ""
    to: str = ""
    ref: str = ""
    letter: str = ""
    by: int = 0
    weeks: int = 0
    until: str = ""
    title: str = ""
    clear_note: bool = False
    sets: str = ""
    reps: str = ""
    load: str = ""
    rest: str = ""
    time: str = ""
    distance: str = ""
    intensity: str = ""
    intensity_kind: str = ""
    tempo: str = ""
    note: str = ""

class QuickAddAnswer(BaseModel):
    title: str = ""
    items: List[QuickAddItem] = []
    changes: List[QuickChange] = []
    # What the coach has to say more clearly, when part of it could not be placed.
    question: str = ""
    used: int = 0
    cap: int = 0

class GymFeatures(BaseModel):
    id: int
    name: str
    handouts_enabled: bool = False
    quick_add_enabled: bool = False
    drafts_used: int = 0
    quick_adds_used: int = 0

class GymBrand(BaseModel):
    gym_name: str = ""
    # A data: URL of a small PNG, JPEG or WebP image, or "" for none.
    logo: str = ""

class GymBrandWrite(BaseModel):
    logo: str = ""

class GymFeaturesWrite(BaseModel):
    # Left out, a switch is not changed.
    handouts_enabled: Optional[bool] = None
    quick_add_enabled: Optional[bool] = None

class PasswordResetRequest(BaseModel):
    email: str

class PasswordResetConfirm(BaseModel):
    token: str
    new_password: str

class ProfileUpdate(BaseModel):
    """What a person may change about their own account."""
    name: Optional[str] = None
    load_unit: Optional[str] = None
    distance_unit: Optional[str] = None

class PasswordChange(BaseModel):
    current_password: Optional[str] = ""
    new_password: str

class AuthConfigResponse(BaseModel):
    supabase_url: str
    supabase_anon_key: str
    allow_google_oauth: bool
    allow_email_password: bool = True

class SupabaseAuthSync(BaseModel):
    access_token: str
    name: Optional[str] = None
    role: Optional[str] = "athlete"
    # The iPhone app asks whether they already have an account before a new one is made.
    ask_first: bool = False

class LinkSignInRequest(BaseModel):
    access_token: str
    identifier: str
    password: str

class WorkoutAssignmentCreate(BaseModel):
    workout_id: int
    assigned_by_coach_id: Optional[int] = None
    group_id: Optional[int] = None
    user_id: Optional[int] = None
    calendar_id: Optional[int] = None
    scheduled_date: str  # YYYY-MM-DD
    notes: Optional[str] = ""

class ProgramAssignmentCreate(BaseModel):
    program_name: str
    week_number: Optional[int] = None
    assigned_by_coach_id: Optional[int] = None
    group_id: Optional[int] = None
    user_id: Optional[int] = None
    notes: Optional[str] = ""

class WorkoutAssignmentResponse(BaseModel):
    id: int
    workout_id: int
    assigned_by_coach_id: Optional[int] = None
    group_id: Optional[int] = None
    user_id: Optional[int] = None
    calendar_id: Optional[int] = None
    scheduled_date: str
    notes: str
    created_at: datetime
    workout_title: Optional[str] = ""
    target_name: Optional[str] = ""  # group name or student name
    model_config = ConfigDict(from_attributes=True)

class CoachComplianceAthlete(BaseModel):
    user_id: int
    user_name: str
    user_email: str
    avatar_color: str
    status_badge: Optional[str] = "Active"
    position_tag: Optional[str] = "Athlete"
    group_names: List[str] = []
    assigned_workout_id: Optional[int] = None
    assigned_workout_title: Optional[str] = None
    status: str  # 'completed', 'in_progress', 'not_started'
    completed_sets: int = 0
    total_prescribed_sets: int = 0
    completed_at: Optional[datetime] = None
    session_id: Optional[int] = None

class CoachComplianceReport(BaseModel):
    date: str
    total_athletes: int
    completed_count: int
    in_progress_count: int
    not_started_count: int
    compliance_percentage: float
    athletes: List[CoachComplianceAthlete]

class ViewSwitch(BaseModel):
    role: str

class GymCreate(BaseModel):
    name: str

class JoinCodeCreate(BaseModel):
    kind: str  # 'gym', 'team' or 'calendar'
    # The group a new athlete joins. A calendar code may leave it out when there is only one.
    team_id: Optional[int] = None
    calendar_id: Optional[int] = None

class JoinCodeRedeem(BaseModel):
    code: str

class JoinCodeResponse(BaseModel):
    id: int
    code: str
    kind: str
    gym_id: int
    team_id: Optional[int] = None
    team_name: Optional[str] = None
    calendar_id: Optional[int] = None
    calendar_name: Optional[str] = None
    model_config = ConfigDict(from_attributes=True)

class GymPerson(BaseModel):
    id: int
    name: str
    email: str
    roles: List[str] = []
    team_id: Optional[int] = None
    team_name: Optional[str] = None
    led_teams: List[str] = []
    latest_note: str = ""
    load_unit: str = "kg"
    distance_unit: str = "m"
    calendar_id: Optional[int] = None
    calendar_name: Optional[str] = None
    link_sign_in: bool = False
    # They let their coaches see something from Apple Health.
    shares_health: bool = False
    # Their own workout reminder time: "" follows their coach's, "HH:MM", or "off".
    reminder_time: str = ""

class CalendarCreate(BaseModel):
    name: str

class CalendarUpdate(BaseModel):
    name: Optional[str] = None
    athlete_ids: Optional[List[int]] = None  # replaces who follows the calendar
    hidden_from_coaches: Optional[bool] = None

class RecurringWrite(BaseModel):
    exercise_id: int
    frequency: str
    weekday: Optional[int] = None  # weekly only: 0 is Sunday
    start_date: str
    end_date: str
    placement: str = "start"
    require_response: bool = True
    today: Optional[str] = None  # the coach's own date

class RecurringResponse(BaseModel):
    id: int
    calendar_id: int
    exercise_id: int
    name: str = ""
    frequency: str
    weekday: Optional[int] = None
    start_date: str
    end_date: str
    placement: str
    require_response: bool
    days: Optional[int] = None  # how many days a change just put it on

class CalendarResponse(BaseModel):
    id: int
    name: str
    coach_id: Optional[int] = None
    coach_name: str = ""
    athlete_ids: List[int] = []
    athlete_names: List[str] = []
    athlete_count: int = 0
    programmed_days: int = 0
    hidden_from_coaches: bool = False
    recurring: List[RecurringResponse] = []

class GymTeam(BaseModel):
    id: int
    name: str
    coach_id: Optional[int] = None
    coach_name: str = ""
    athlete_count: int = 0

class GymWorkoutSummary(BaseModel):
    id: int
    title: str
    program_name: str = ""
    scheduled_date: str = ""
    exercise_count: int = 0
    exercise_summary: str = ""
    assigned_athlete_ids: List[int] = []
    is_template: bool = False

class GymSavedItem(BaseModel):
    id: int
    kind: str
    user_id: Optional[int] = None
    body: Any = None

class GymItemCreate(BaseModel):
    kind: str
    body: Any = None

class GymItemUpdate(BaseModel):
    body: Any = None

class HideExerciseRequest(BaseModel):
    exercise_id: int

class HideChainRequest(BaseModel):
    chain_id: int

class ProgrammingUse(BaseModel):
    """Where one coach's programming uses an exercise or a chain."""
    days: int = 0
    athletes: int = 0
    logged_sets: int = 0

class ProgrammingRemoved(ProgrammingUse):
    workout_ids: List[int] = []

class GymContext(BaseModel):
    gym_id: int
    gym_name: str
    coaches: List[GymPerson] = []
    athletes: List[GymPerson] = []
    teams: List[GymTeam] = []
    codes: List[JoinCodeResponse] = []
    workouts: List[GymWorkoutSummary] = []
    items: List[GymSavedItem] = []
    hidden_exercise_ids: List[int] = []
    hidden_chain_ids: List[int] = []
    calendars: List[CalendarResponse] = []
    # Printed handouts and exercise descriptions: on for this gym, AI drafts available, and
    # whether this person is the app owner who turns the feature on per gym.
    handouts_enabled: bool = False
    ai_drafts_ready: bool = False
    # Quick add on the build screen: on for this gym, and the AI service is set up.
    quick_add_enabled: bool = False
    can_manage_features: bool = False

class GymMemberCreate(BaseModel):
    name: str
    email: str
    team_id: Optional[int] = None
    # Athletes only: an existing calendar to put them on, or new_calendar for one named after them.
    calendar_id: Optional[int] = None
    new_calendar: bool = False
    # Where the invite email's link should land (this site). Supabase checks it against its allow list.
    redirect_to: Optional[str] = None
    # Athletes only: send a link that opens their workouts with no password, in place of the
    # welcome email with a temporary password. For a patient who will not make an account.
    link_only: bool = False

class GymMemberCreated(BaseModel):
    user: UserResponse
    temporary_password: Optional[str] = None
    invite_status: Optional[str] = None
    invite_message: Optional[str] = None
    # A patient added with a link: the link itself, so the coach can pass it on when no email went.
    invite_link: Optional[str] = None

class LoginInviteRequest(BaseModel):
    redirect_to: Optional[str] = None

class LoginInviteResponse(BaseModel):
    status: str
    message: str
    # A new temporary password, when sending the invite again made one.
    temporary_password: Optional[str] = None

class BulkAthleteItem(BaseModel):
    name: str
    email: Optional[str] = ""

class BulkAthleteUploadRequest(BaseModel):
    team_id: int
    athletes: List[BulkAthleteItem] = []
    redirect_to: Optional[str] = None
    # Where each newly made athlete starts: one shared calendar, or new_calendar for one each.
    calendar_id: Optional[int] = None
    new_calendar: bool = False

class BulkAthleteUploadResponse(BaseModel):
    added_count: int
    users: List[GymMemberCreated] = []

class CalendarScheduleEntry(BaseModel):
    assignment_id: int
    scheduled_date: str
    user_id: Optional[int] = None
    group_id: Optional[int] = None
    calendar_id: Optional[int] = None
    is_group_assignment: bool = False
    workout: WorkoutDetailResponse

class WeekNoteEntry(BaseModel):
    week_start: str
    goals: str = ""
    schedule: str = ""
    body: str = ""  # the notes box

class PhaseWrite(BaseModel):
    user_id: Optional[int] = None
    group_id: Optional[int] = None
    calendar_id: Optional[int] = None
    name: str
    goals: str = ""
    schedule: str = ""
    notes: str = ""
    color: str = ""
    start_date: str
    end_date: str

class PhaseResponse(BaseModel):
    id: int
    name: str
    goals: Optional[str] = ""
    schedule: Optional[str] = ""
    notes: str = ""
    color: str = ""
    start_date: str
    end_date: str
    model_config = ConfigDict(from_attributes=True)

class WeekNoteWrite(BaseModel):
    user_id: Optional[int] = None
    group_id: Optional[int] = None
    calendar_id: Optional[int] = None
    week_start: str
    # A box left out keeps what it had, so an older page that only knows notes loses nothing.
    goals: Optional[str] = None
    schedule: Optional[str] = None
    body: Optional[str] = None

class PersonalBest(BaseModel):
    user_id: int
    user_name: str = ""
    exercise_id: int
    exercise_name: str
    weight: float
    reps: float = 0
    date: str = ""
    load_unit: str = "kg"

class MoveTeamRequest(BaseModel):
    coach_id: int

class CoachAssignRequest(BaseModel):
    athlete_id: int
    title: str
    scheduled_date: str
    exercise_name: Optional[str] = "Back Squat"
    sets: Optional[int] = 3
    reps: Optional[str] = "5"
    weight: Optional[str] = "60"
    notes: Optional[str] = ""

class AthleteNoteRequest(BaseModel):
    workout_id: int
    note: str

class ScheduleItem(BaseModel):
    assignment_id: int
    workout_id: int
    title: str
    scheduled_date: str
    coach_name: str = ""
    athlete_note: str = ""
    exercise_count: int = 0
    # How much of the workout the athlete has logged, counted in exercises.
    items_total: int = 0
    items_done: int = 0
    started: bool = False
    # The day's full workout, when asked for with ?workouts=true.
    workout: Optional[WorkoutDetailResponse] = None

class DayProgress(BaseModel):
    """How far along an athlete is on one scheduled day, counted in exercises."""
    date: str
    items_total: int = 0
    items_done: int = 0
    started: bool = False
    questions_only: bool = False


# Invoices
class InvoiceLine(BaseModel):
    description: str = ""
    qty: Optional[int] = 1
    # The unit price as typed: "120", "120.50" or "$1,250.00".
    price: Optional[str] = None

class InvoiceSettingsWrite(BaseModel):
    name: str = ""
    address: str = ""
    phone: str = ""
    email: str = ""
    currency: str = ""
    tax_label: str = ""
    tax_rate: str = ""
    prefix: str = ""
    due_days: Optional[int] = 30
    pay_url: str = ""

class InvoicePlanWrite(BaseModel):
    user_id: Optional[int] = None
    bill_name: Optional[str] = None
    bill_email: Optional[str] = None
    items: Optional[List[InvoiceLine]] = None
    every: Optional[str] = None
    next_on: Optional[str] = None
    active: Optional[bool] = None
    # The device's time zone, so "today" and the morning it is sent are the coach's.
    tz: Optional[str] = None

class InvoiceSendWrite(BaseModel):
    user_id: int
    bill_name: str = ""
    bill_email: str = ""
    items: List[InvoiceLine]
    tz: Optional[str] = None

class InvoiceStatusWrite(BaseModel):
    status: str
    tz: Optional[str] = None


# Apple Health, from the iPhone app
_DATE = r"^\d{4}-\d{2}-\d{2}$"

class HealthSharing(BaseModel):
    shared: List[str] = Field(default_factory=list, max_length=10)

class HealthDayIn(BaseModel):
    date: str = Field(pattern=_DATE)
    sleep_minutes: Optional[int] = Field(default=None, ge=0, le=1440)
    resting_hr: Optional[int] = Field(default=None, ge=0, le=400)
    hrv_ms: Optional[int] = Field(default=None, ge=0, le=2000)
    steps: Optional[int] = Field(default=None, ge=0, le=500000)

class HealthWorkoutIn(BaseModel):
    source_id: str = Field(min_length=1, max_length=64)
    date: str = Field(pattern=_DATE)
    started: str = Field(pattern=r"^\d{2}:\d{2}$")
    name: str = Field(min_length=1, max_length=60)
    minutes: int = Field(ge=0, le=10080)

class HealthUpload(BaseModel):
    days: List[HealthDayIn] = Field(default_factory=list, max_length=62)
    workouts_from: Optional[str] = Field(default=None, pattern=_DATE)
    workouts: Optional[List[HealthWorkoutIn]] = Field(default=None, max_length=1000)

class DeleteAccount(BaseModel):
    confirm: str = ""
