from datetime import datetime
from sqlalchemy import Column, Index, Integer, String, Float, Boolean, Text, DateTime, ForeignKey, Table, UniqueConstraint, text
from sqlalchemy.orm import deferred, relationship
from app.database import Base

# Junction table for User <-> Group. An athlete is also pinned to exactly one team via users.team_id.
user_groups = Table(
    "user_groups",
    Base.metadata,
    Column("user_id", Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
    Column("group_id", Integer, ForeignKey("groups.id", ondelete="CASCADE"), primary_key=True)
)

class Gym(Base):
    """Tenant. Roster, teams, workouts, and notes never leave their gym."""
    __tablename__ = "gyms"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(255), nullable=False, index=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    # Printed handouts and exercise descriptions, turned on per gym by the app owner.
    handouts_enabled = Column(Boolean, default=False, nullable=False)
    # How many AI drafts this gym has asked for on ai_drafts_on (a UTC date), against the daily cap.
    ai_drafts_on = Column(String(10), default="", nullable=False)
    ai_drafts_count = Column(Integer, default=0, nullable=False)
    # The same count for quick add, where a coach says or types exercises onto a day.
    # Quick add is off for a gym until the app owner turns it on.
    quick_add_enabled = Column(Boolean, default=False, nullable=False)
    ai_adds_on = Column(String(10), default="", nullable=False)
    ai_adds_count = Column(Integer, default=0, nullable=False)
    # The gym's logo, shown in place of the wourkout name in the top bar to everyone signed in to
    # this gym. A small image as a data: URL, set by a gym admin. Read only when asked for.
    logo = deferred(Column(Text, default="", nullable=False))
    # What goes at the top of this gym's invoices (business name, address, currency, tax and so
    # on), as JSON. Set by a gym admin on the Payments page.
    billing = deferred(Column(Text, default="", nullable=False))
    # The last invoice number handed out. Each gym counts from 1.
    invoice_seq = Column(Integer, default=0, nullable=False)

    users = relationship("User", back_populates="gym")
    teams = relationship("Group", back_populates="gym")

class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(255), nullable=False, index=True)
    email = Column(String(255), unique=True, index=True, nullable=False)
    username = Column(String(100), unique=True, index=True, nullable=True)
    password_hash = Column(String(255), nullable=True)  # Nullable for OAuth-only users
    # True while the password is the one a coach's welcome email gave out, until the person
    # chooses their own.
    password_is_temporary = Column(Boolean, default=False, nullable=False)
    # A temporary password emailed by Forgot password. The account's own password keeps working
    # until this one is used, so asking for one cannot lock anybody out.
    reset_hash = Column(String(255), nullable=True)
    reset_sent_at = Column(DateTime, nullable=True)
    reset_count = Column(Integer, default=0, nullable=False)
    # When the last welcome email or invite went out, so a second click does not send another.
    welcome_sent_at = Column(DateTime, nullable=True)
    supabase_uid = Column(String(128), unique=True, index=True, nullable=True)
    # Active view. A login may also hold other roles via the flags below.
    role = Column(String(50), default="athlete", index=True)  # 'coach', 'athlete', 'admin' (or legacy 'student')
    is_admin = Column(Boolean, default=False, nullable=False)
    is_coach = Column(Boolean, default=False, nullable=False)
    is_athlete = Column(Boolean, default=False, nullable=False)
    gym_id = Column(Integer, ForeignKey("gyms.id", ondelete="SET NULL"), nullable=True, index=True)
    # Exactly one team when this login is an athlete. Not a DB FK: users and groups reference each other.
    team_id = Column(Integer, nullable=True, index=True)
    # The calendar this athlete follows. No FK: users and calendars point at each other.
    calendar_id = Column(Integer, nullable=True, index=True)
    title = Column(String(100), default="Athlete")  # e.g. 'Head Strength Coach', 'Varsity Athlete'
    avatar_color = Column(String(20), default="#0ea5e9")
    status_badge = Column(String(50), default="Active")  # 'Active', 'Modified', 'Rehab'
    position_tag = Column(String(100), default="Athlete")  # 'Varsity RB', 'Sprinter', etc.
    # Load labels for this athlete. Not stored on each workout.
    load_unit = Column(String(8), default="kg", nullable=False)
    # Distance labels for this athlete. Not stored on each exercise.
    distance_unit = Column(String(16), default="m", nullable=False)
    is_active = Column(Boolean, default=True)
    # A patient or client who opens their workouts from a link in an email, not with a password.
    # They are an athlete in every other way.
    link_sign_in = Column(Boolean, default=False, nullable=False)
    # The last reminder slot sent, "YYYY-MM-DD HH:MM" in their coach's time zone. A bare
    # date is an older row: that person was already reminded that day.
    reminded_on = Column(String(32), default="", nullable=False)
    # When their workout reminder goes out, set by their coach in Manage Users: "" follows the
    # coach's reminder settings, "HH:MM" is a time of their own (in the coach's time zone, and
    # sent whether or not the coach's general reminders are on), "off" is never.
    reminder_time = Column(String(5), default="", nullable=False)
    # Hidden from other coaches in the gym. The athlete's own coach and every gym admin still see them.
    hidden_from_coaches = Column(Boolean, default=False, nullable=False)
    # When this person agreed we may contact them, or declined. Both empty means they have not been asked.
    contact_consent_at = Column(DateTime, nullable=True)
    contact_declined_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    @property
    def needs_contact_consent(self) -> bool:
        return self.contact_consent_at is None and self.contact_declined_at is None

    gym = relationship("Gym", back_populates="users")
    team = relationship(
        "Group",
        primaryjoin="User.team_id==Group.id",
        foreign_keys=[team_id],
        viewonly=True,
    )
    groups = relationship("Group", secondary=user_groups, back_populates="members")
    calendar = relationship(
        "Calendar",
        primaryjoin="User.calendar_id==Calendar.id",
        foreign_keys=[calendar_id],
        viewonly=True,
    )
    sessions = relationship("WorkoutSession", back_populates="user", cascade="all, delete-orphan")
    individual_assignments = relationship("WorkoutAssignment", back_populates="user", foreign_keys="WorkoutAssignment.user_id", cascade="all, delete-orphan")
    records = relationship("PersonalRecord", back_populates="user", cascade="all, delete-orphan")

    @property
    def roles(self):
        held = []
        if self.is_admin:
            held.append("admin")
        if self.is_coach:
            held.append("coach")
        if self.is_athlete:
            held.append("athlete")
        if held:
            return held
        legacy = (self.role or "athlete").lower()
        if legacy == "student":
            legacy = "athlete"
        if legacy not in ("admin", "coach", "athlete"):
            legacy = "athlete"
        return [legacy]

    @property
    def gym_name(self):
        return self.gym.name if self.gym_id and self.gym else None

    @property
    def team_name(self):
        return self.team.name if self.team_id and self.team else None

    @property
    def needs_onboarding(self):
        if self.gym_id is None:
            return True
        athlete_only = self.is_athlete and not self.is_admin and not self.is_coach
        if not (self.is_admin or self.is_coach or self.is_athlete):
            athlete_only = (self.role or "") in ("athlete", "student")
        return bool(athlete_only and self.team_id is None)

class Group(Base):
    __tablename__ = "groups"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(255), nullable=False, index=True)
    gym_id = Column(Integer, ForeignKey("gyms.id", ondelete="CASCADE"), nullable=True, index=True)
    coach_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    description = Column(Text, default="")
    color = Column(String(20), default="#3b82f6")
    created_at = Column(DateTime, default=datetime.utcnow)

    gym = relationship("Gym", back_populates="teams")
    coach = relationship("User", foreign_keys=[coach_id])
    members = relationship("User", secondary=user_groups, back_populates="groups")
    assignments = relationship("WorkoutAssignment", back_populates="group", cascade="all, delete-orphan")

class Calendar(Base):
    """A named programme of dated workouts. An athlete follows exactly one calendar at a time,
    and sees it live: a change to the calendar reaches everyone on it."""
    __tablename__ = "calendars"

    id = Column(Integer, primary_key=True, index=True)
    gym_id = Column(Integer, ForeignKey("gyms.id", ondelete="CASCADE"), nullable=True, index=True)
    coach_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    name = Column(String(255), nullable=False, index=True)
    # Hidden from other coaches in the gym. The coach who owns it and every gym admin still see it.
    hidden_from_coaches = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)

    coach = relationship("User", foreign_keys=[coach_id])


class RecurringQuestionnaire(Base):
    """A questionnaire that repeats on one calendar until its end date. See app/recurring.py."""
    __tablename__ = "recurring_questionnaires"

    id = Column(Integer, primary_key=True, index=True)
    calendar_id = Column(Integer, ForeignKey("calendars.id", ondelete="CASCADE"), nullable=False, index=True)
    exercise_id = Column(Integer, ForeignKey("exercises.id", ondelete="CASCADE"), nullable=False, index=True)
    frequency = Column(String(16), nullable=False)  # daily, workouts (each day with a workout) or weekly
    weekday = Column(Integer, nullable=True)  # weekly only: 0 is Sunday
    start_date = Column(String(10), nullable=False)  # YYYY-MM-DD, inclusive
    end_date = Column(String(10), nullable=False)  # YYYY-MM-DD, inclusive
    placement = Column(String(8), default="start", nullable=False)  # start or end of the day
    require_response = Column(Boolean, default=True, nullable=False)
    created_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    calendar = relationship("Calendar")
    exercise = relationship("Exercise")


class JoinCode(Base):
    """Gym code (admin → new coach), team code (coach → new athlete, on no calendar), or calendar
    code (coach → new athlete, on that team and following that calendar). No other kinds."""
    __tablename__ = "join_codes"

    id = Column(Integer, primary_key=True, index=True)
    code = Column(String(16), unique=True, nullable=False, index=True)
    kind = Column(String(10), nullable=False, index=True)  # 'gym', 'team' or 'calendar'
    gym_id = Column(Integer, ForeignKey("gyms.id", ondelete="CASCADE"), nullable=False, index=True)
    team_id = Column(Integer, ForeignKey("groups.id", ondelete="CASCADE"), nullable=True, index=True)
    calendar_id = Column(Integer, ForeignKey("calendars.id", ondelete="CASCADE"), nullable=True, index=True)
    created_by_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    gym = relationship("Gym")
    team = relationship("Group")
    calendar = relationship("Calendar")
    created_by = relationship("User")

    @property
    def team_name(self):
        return self.team.name if self.team_id and self.team else None

    @property
    def calendar_name(self):
        return self.calendar.name if self.calendar_id and self.calendar else None

class WorkoutAssignment(Base):
    __tablename__ = "workout_assignments"

    id = Column(Integer, primary_key=True, index=True)
    workout_id = Column(Integer, ForeignKey("workouts.id", ondelete="CASCADE"), nullable=False, index=True)
    assigned_by_coach_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    group_id = Column(Integer, ForeignKey("groups.id", ondelete="CASCADE"), nullable=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True)
    calendar_id = Column(Integer, ForeignKey("calendars.id", ondelete="CASCADE"), nullable=True, index=True)
    scheduled_date = Column(String(20), default="", index=True)  # YYYY-MM-DD
    notes = Column(String(255), default="")
    created_at = Column(DateTime, default=datetime.utcnow)

    workout = relationship("Workout", back_populates="assignments")
    group = relationship("Group", back_populates="assignments")
    calendar = relationship("Calendar")
    user = relationship("User", back_populates="individual_assignments", foreign_keys=[user_id])
    coach = relationship("User", foreign_keys=[assigned_by_coach_id])

class Exercise(Base):
    """One library entry. With no gym it is in the shared list; with one, only that gym has it.

    Questionnaires always belong to a gym. Two gyms may each have one of the same name.
    """
    __tablename__ = "exercises"
    __table_args__ = (
        Index("uq_exercises_shared_name", "name", unique=True,
              sqlite_where=text("gym_id IS NULL"), postgresql_where=text("gym_id IS NULL")),
        Index("uq_exercises_gym_name", "gym_id", "name", unique=True),
    )

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(255), index=True, nullable=False)
    gym_id = Column(Integer, ForeignKey("gyms.id", ondelete="CASCADE"), nullable=True, index=True)
    category = Column(String(100), default="Strength", index=True)
    default_notes = Column(Text, default="")
    video_url = Column(String(500), default="")
    default_sets = Column(Integer, default=1)
    default_reps = Column(String(50), default="1")
    default_load = Column(String(50), default="")
    default_rest = Column(String(50), default="")
    default_tempo = Column(String(50), default="")
    default_velocity = Column(String(50), default="")
    default_power = Column(String(50), default="")
    default_pct = Column(String(50), default="")
    default_rest_rep = Column(String(50), default="")
    default_distance = Column(String(50), default="")
    # Seconds per set. A lift tracks any mix of reps, time, and distance.
    default_time = Column(String(50), default="")
    intensity_kind = Column(String(20), default="")
    intensity_value = Column(String(20), default="")
    default_stations = Column(Text, default="")
    # Athletes just tick this off. No weight or rep entry.
    completion_only = Column(Boolean, default=False, nullable=False)
    created_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    # Set on a gym's own version of a shared exercise: the shared one it stands in for, which that
    # gym no longer sees. Made when a coach renames a shared exercise (library.gym_version).
    replaces_id = Column(Integer, ForeignKey("exercises.id", ondelete="SET NULL"), nullable=True, index=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    replaces = relationship("Exercise", remote_side=[id], foreign_keys=[replaces_id], lazy="selectin")

    workout_links = relationship("WorkoutExercise", back_populates="exercise", cascade="all, delete-orphan")
    records = relationship("PersonalRecord", back_populates="exercise", cascade="all, delete-orphan")
    # Only a Questionnaire holds these: the questions it asks, in order.
    question_items = relationship(
        "QuestionnaireItem",
        cascade="all, delete-orphan",
        order_by="QuestionnaireItem.order_index",
        lazy="selectin",
    )

    @property
    def questions(self):
        return [item.question for item in self.question_items if item.question is not None]

    @property
    def renamed_from(self):
        """The shared list's name for it, when this is a gym's own version under another name."""
        shared = self.replaces if self.replaces_id else None
        return shared.name if shared is not None and shared.name != self.name else ""


class Question(Base):
    """One question a gym's coach wrote. A questionnaire is a string of these."""
    __tablename__ = "questions"

    id = Column(Integer, primary_key=True, index=True)
    gym_id = Column(Integer, ForeignKey("gyms.id", ondelete="CASCADE"), nullable=True, index=True)
    text = Column(Text, nullable=False)
    answer_type = Column(String(16), nullable=False, default="scale")  # scale, yes_no, text
    # A line shown under the question.
    note = Column(Text, default="", nullable=False)
    # The ends of a scale, and what each end means.
    scale_min = Column(Integer, default=1, nullable=False)
    scale_max = Column(Integer, default=10, nullable=False)
    scale_low = Column(String(60), default="", nullable=False)
    scale_high = Column(String(60), default="", nullable=False)
    # Only a written answer can be left out.
    required = Column(Boolean, default=True, nullable=False)
    created_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)


class QuestionnaireItem(Base):
    __tablename__ = "questionnaire_items"

    id = Column(Integer, primary_key=True, index=True)
    exercise_id = Column(Integer, ForeignKey("exercises.id", ondelete="CASCADE"), nullable=False, index=True)
    question_id = Column(Integer, ForeignKey("questions.id", ondelete="CASCADE"), nullable=False, index=True)
    order_index = Column(Integer, default=0, nullable=False)

    question = relationship("Question", lazy="joined")

class ExerciseChain(Base):
    """A saved library group. Not an A/B/C superset and not a stations/rounds circuit."""
    __tablename__ = "exercise_chains"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(255), nullable=False, index=True)
    kind = Column(String(32), nullable=False, default="Warm up")
    # Chains belong to one gym. Its coaches use them; the coach who made one and the gym's
    # admins change it.
    gym_id = Column(Integer, ForeignKey("gyms.id", ondelete="CASCADE"), nullable=True, index=True)
    created_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    members = relationship(
        "ExerciseChainMember",
        back_populates="chain",
        cascade="all, delete-orphan",
        order_by="ExerciseChainMember.order_index",
    )

class ExerciseChainMember(Base):
    __tablename__ = "exercise_chain_members"

    id = Column(Integer, primary_key=True, index=True)
    chain_id = Column(Integer, ForeignKey("exercise_chains.id", ondelete="CASCADE"), nullable=False, index=True)
    exercise_id = Column(Integer, ForeignKey("exercises.id", ondelete="CASCADE"), nullable=False, index=True)
    order_index = Column(Integer, default=0, nullable=False)
    sets = Column(Integer, nullable=True)
    reps = Column(String(50), nullable=True)
    # Seconds and distance per set. Naming any of reps, time, or distance picks what the member tracks.
    time = Column(String(50), nullable=True)
    distance = Column(String(50), nullable=True)
    notes = Column(Text, nullable=True)
    # Reps count each side: "8" reads as 8/side.
    per_side = Column(Boolean, default=False)

    chain = relationship("ExerciseChain", back_populates="members")
    exercise = relationship("Exercise")

class Workout(Base):
    __tablename__ = "workouts"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(255), nullable=False, index=True)
    program_name = Column(String(255), default="General", index=True)
    scheduled_date = Column(String(100), default="")
    calendar_date = Column(String(20), default="", index=True)  # YYYY-MM-DD
    week_number = Column(Integer, default=1, index=True)
    day_of_week = Column(String(50), default="Monday", index=True)
    description = Column(Text, default="")
    created_by_coach_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    gym_id = Column(Integer, ForeignKey("gyms.id", ondelete="CASCADE"), nullable=True, index=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    exercises = relationship("WorkoutExercise", back_populates="workout", cascade="all, delete-orphan", order_by="WorkoutExercise.order_index")
    sessions = relationship("WorkoutSession", back_populates="workout", cascade="all, delete-orphan")
    assignments = relationship("WorkoutAssignment", back_populates="workout", cascade="all, delete-orphan")

class WorkoutExercise(Base):
    __tablename__ = "workout_exercises"

    id = Column(Integer, primary_key=True, index=True)
    workout_id = Column(Integer, ForeignKey("workouts.id", ondelete="CASCADE"), nullable=False, index=True)
    exercise_id = Column(Integer, ForeignKey("exercises.id", ondelete="CASCADE"), nullable=False, index=True)
    superset_group = Column(String(10), default="A")  # A, B, C, D, E, F
    order_index = Column(Integer, default=0)
    prescription_text = Column(String(100), default="")
    prescribed_sets = Column(Integer, default=3)
    target_reps = Column(String(50), default="10")
    target_weight = Column(String(50), default="0")
    rest_seconds = Column(Integer, default=0)
    notes = Column(Text, default="")
    is_ea = Column(Boolean, default=False)
    # One placement of a library chain. Members that share chain_instance stay a block.
    chain_id = Column(Integer, ForeignKey("exercise_chains.id", ondelete="SET NULL"), nullable=True, index=True)
    chain_instance = Column(String(64), default="")
    chain_name = Column(String(255), default="")
    chain_kind = Column(String(32), default="")
    chain_order = Column(Integer, default=0)
    chain_coach_open = Column(Boolean, default=False)
    chain_athlete_open = Column(Boolean, default=False)
    # The recurring questionnaire that put this here. Empty for anything a coach placed, copies included.
    recurring_id = Column(Integer, nullable=True, index=True)

    workout = relationship("Workout", back_populates="exercises")
    exercise = relationship("Exercise", back_populates="workout_links")
    chain = relationship("ExerciseChain")
    set_logs = relationship("SetLog", back_populates="workout_exercise", cascade="all, delete-orphan")

    @property
    def video_url(self) -> str:
        """The exercise's video as the coach who programmed this day set it, else their gym's,
        else the shared list's."""
        from app.library import placed_video
        return placed_video(self)

class WorkoutSession(Base):
    __tablename__ = "workout_sessions"

    id = Column(Integer, primary_key=True, index=True)
    workout_id = Column(Integer, ForeignKey("workouts.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True)
    start_time = Column(DateTime, default=datetime.utcnow)
    end_time = Column(DateTime, nullable=True)
    completed = Column(Boolean, default=False)
    notes = Column(Text, default="")
    athlete_note = Column(Text, default="")
    duration_minutes = Column(Integer, nullable=True)  # entered by the athlete, optional

    workout = relationship("Workout", back_populates="sessions")
    user = relationship("User", back_populates="sessions")
    set_logs = relationship("SetLog", back_populates="session", cascade="all, delete-orphan")
    exercise_notes = relationship("ExerciseNote", cascade="all, delete-orphan")
    messages = relationship(
        "SessionMessage", cascade="all, delete-orphan", order_by="SessionMessage.id"
    )

    @property
    def exercise_threads(self):
        """How many messages each exercise's Feedback thread holds, for the athlete's screen."""
        counts = {}
        for message in self.messages:
            if message.workout_exercise_id:
                counts[message.workout_exercise_id] = counts.get(message.workout_exercise_id, 0) + 1
        return [{"workout_exercise_id": key, "count": value} for key, value in sorted(counts.items())]

class SetLog(Base):
    __tablename__ = "set_logs"

    id = Column(Integer, primary_key=True, index=True)
    session_id = Column(Integer, ForeignKey("workout_sessions.id", ondelete="CASCADE"), nullable=False, index=True)
    workout_exercise_id = Column(Integer, ForeignKey("workout_exercises.id", ondelete="CASCADE"), nullable=False, index=True)
    set_number = Column(Integer, nullable=False)
    weight = Column(Float, default=0.0)
    reps = Column(Float, default=0.0)
    rest_seconds = Column(Integer, default=0)
    details = Column(Text, default="")  # JSON for tempo, velocity, power, %1RM
    completed = Column(Boolean, default=False)
    logged_at = Column(DateTime, default=datetime.utcnow)

    session = relationship("WorkoutSession", back_populates="set_logs")
    workout_exercise = relationship("WorkoutExercise", back_populates="set_logs")

class ExerciseNote(Base):
    """What an athlete wrote about one exercise on one day. Their coach reads it too."""
    __tablename__ = "exercise_notes"

    id = Column(Integer, primary_key=True, index=True)
    session_id = Column(Integer, ForeignKey("workout_sessions.id", ondelete="CASCADE"), nullable=False, index=True)
    workout_exercise_id = Column(Integer, ForeignKey("workout_exercises.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    # The library exercise, so history finds the note wherever the exercise was programmed.
    exercise_id = Column(Integer, ForeignKey("exercises.id", ondelete="CASCADE"), nullable=False, index=True)
    body = Column(Text, default="")
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class SessionMessage(Base):
    """One message between an athlete and their coach: about a whole workout, or about one
    exercise in it (the exercise's Feedback thread)."""
    __tablename__ = "session_messages"

    id = Column(Integer, primary_key=True, index=True)
    session_id = Column(Integer, ForeignKey("workout_sessions.id", ondelete="CASCADE"), nullable=False, index=True)
    author_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    # Set for a message about one exercise; empty for the thread on the workout as a whole.
    workout_exercise_id = Column(Integer, nullable=True, index=True)
    # Which side wrote it. Someone who coaches their own calendar writes as either, so the
    # author alone does not say. Empty on messages from before this was recorded.
    from_athlete = Column(Boolean, nullable=True)
    body = Column(Text, default="")
    created_at = Column(DateTime, default=datetime.utcnow)

    author = relationship("User", foreign_keys=[author_id])


class Notification(Base):
    """Something one person should know about: a note, a questionnaire, a PR, a reply."""
    __tablename__ = "notifications"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)  # who is told
    kind = Column(String(24), nullable=False, index=True)  # note, questionnaire, pr, reply
    athlete_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True)
    title = Column(String(255), default="")
    body = Column(Text, default="")
    flagged = Column(Boolean, default=False, nullable=False)
    data = Column(Text, default="")  # JSON: where it points
    # One row per thing that happened. A later edit to the same thing updates the row.
    dedupe_key = Column(String(120), nullable=True, index=True)
    created_at = Column(DateTime, default=datetime.utcnow, index=True)
    read_at = Column(DateTime, nullable=True)
    emailed_at = Column(DateTime, nullable=True)


class NotificationSetting(Base):
    """One coach's choices: which notifications, about whom, and whether by email too."""
    __tablename__ = "notification_settings"

    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    prefs = Column(Text, default="")  # JSON
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class PersonalRecord(Base):
    __tablename__ = "personal_records"

    id = Column(Integer, primary_key=True, index=True)
    exercise_id = Column(Integer, ForeignKey("exercises.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True)
    weight = Column(Float, nullable=False)
    reps = Column(Integer, default=1)
    notes = Column(String(255), default="")
    date = Column(DateTime, default=datetime.utcnow)

    exercise = relationship("Exercise", back_populates="records")
    user = relationship("User", back_populates="records")

class GymItem(Base):
    """Coach notes, documents, packets, invoices, evaluations, and journal entries for one gym."""
    __tablename__ = "gym_items"

    id = Column(Integer, primary_key=True, index=True)
    gym_id = Column(Integer, ForeignKey("gyms.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True)
    kind = Column(String(32), nullable=False, index=True)
    body = Column(Text, default="")
    created_at = Column(DateTime, default=datetime.utcnow)

class InvoicePlan(Base):
    """An invoice that is made and emailed again on a schedule, for one athlete."""
    __tablename__ = "invoice_plans"

    id = Column(Integer, primary_key=True, index=True)
    gym_id = Column(Integer, ForeignKey("gyms.id", ondelete="CASCADE"), nullable=False, index=True)
    coach_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    # Who the invoice is made out to, when it is not the athlete (a parent, say). "" means the athlete.
    bill_name = Column(String(255), default="", nullable=False)
    bill_email = Column(String(255), default="", nullable=False)
    items = Column(Text, default="[]", nullable=False)  # JSON: [{description, qty, unit_cents}]
    every = Column(String(10), default="month", nullable=False)  # week, 2weeks, 4weeks, month
    # The day of the month a monthly plan aims for, so the 31st does not drift to the 28th for good.
    anchor_day = Column(Integer, default=1, nullable=False)
    next_on = Column(String(10), nullable=False, index=True)  # YYYY-MM-DD
    tz = Column(String(64), default="", nullable=False)
    active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)

class Invoice(Base):
    """An invoice that was issued. It keeps its own copy of everything printed on it, so later
    changes to the gym's details, the athlete or the schedule never rewrite it."""
    __tablename__ = "invoices"
    __table_args__ = (
        UniqueConstraint("gym_id", "number", name="uq_invoice_number"),
        # One invoice a day from a schedule, however often or however overlapped the scheduler runs.
        UniqueConstraint("plan_id", "issued_on", name="uq_invoice_plan_day"),
    )

    id = Column(Integer, primary_key=True, index=True)
    gym_id = Column(Integer, ForeignKey("gyms.id", ondelete="CASCADE"), nullable=False, index=True)
    plan_id = Column(Integer, ForeignKey("invoice_plans.id", ondelete="SET NULL"), nullable=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    coach_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    number = Column(String(40), nullable=False)
    issued_on = Column(String(10), nullable=False)
    due_on = Column(String(10), nullable=False)
    bill_name = Column(String(255), default="", nullable=False)
    bill_email = Column(String(255), default="", nullable=False)
    items = Column(Text, default="[]", nullable=False)
    seller = Column(Text, default="{}", nullable=False)  # JSON: name, address, phone, email, pay_url
    currency = Column(String(8), default="$", nullable=False)
    subtotal_cents = Column(Integer, default=0, nullable=False)
    tax_label = Column(String(40), default="", nullable=False)
    tax_cents = Column(Integer, default=0, nullable=False)
    total_cents = Column(Integer, default=0, nullable=False)
    status = Column(String(10), default="unsent", nullable=False)  # unsent, sent, paid, void
    sent_at = Column(DateTime, nullable=True)
    paid_on = Column(String(10), default="", nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)

class WeekNote(Base):
    """A coach-only note on one week of one athlete's or one team's calendar. Athletes never see it."""
    __tablename__ = "week_notes"

    id = Column(Integer, primary_key=True, index=True)
    gym_id = Column(Integer, ForeignKey("gyms.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True)
    group_id = Column(Integer, ForeignKey("groups.id", ondelete="CASCADE"), nullable=True, index=True)
    calendar_id = Column(Integer, ForeignKey("calendars.id", ondelete="CASCADE"), nullable=True, index=True)
    week_start = Column(String(10), nullable=False, index=True)  # YYYY-MM-DD, a Sunday
    # Three boxes for the week: goals, schedule, and notes (body).
    goals = Column(Text, default="")
    schedule = Column(Text, default="")
    body = Column(Text, default="")
    updated_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

class Phase(Base):
    """A named run of days on one calendar, such as a four-week strength phase. Coaches only."""
    __tablename__ = "phases"

    id = Column(Integer, primary_key=True, index=True)
    gym_id = Column(Integer, ForeignKey("gyms.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True)
    group_id = Column(Integer, ForeignKey("groups.id", ondelete="CASCADE"), nullable=True, index=True)
    calendar_id = Column(Integer, ForeignKey("calendars.id", ondelete="CASCADE"), nullable=True, index=True)
    name = Column(String(120), nullable=False)
    # Three boxes, shown as three columns above the weeks the phase covers.
    goals = Column(Text, default="")
    schedule = Column(Text, default="")
    notes = Column(Text, default="")
    color = Column(String(16), default="")
    start_date = Column(String(10), nullable=False, index=True)  # YYYY-MM-DD, inclusive
    end_date = Column(String(10), nullable=False)  # YYYY-MM-DD, inclusive
    updated_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

class GymHiddenExercise(Base):
    """Legacy gym-wide hidden list. Rows move to CoachHiddenExercise at startup."""
    __tablename__ = "gym_hidden_exercises"

    gym_id = Column(Integer, ForeignKey("gyms.id", ondelete="CASCADE"), primary_key=True)
    exercise_id = Column(Integer, ForeignKey("exercises.id", ondelete="CASCADE"), primary_key=True)


class CoachHiddenExercise(Base):
    """An exercise one coach has hidden from their own library. The catalog itself stays shared."""
    __tablename__ = "coach_hidden_exercises"

    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    exercise_id = Column(Integer, ForeignKey("exercises.id", ondelete="CASCADE"), primary_key=True)


class CoachHiddenChain(Base):
    """A chain one coach has hidden from their own library. Other coaches still see it."""
    __tablename__ = "coach_hidden_chains"

    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    chain_id = Column(Integer, ForeignKey("exercise_chains.id", ondelete="CASCADE"), primary_key=True)


class _ExerciseDefaultColumns:
    """Defaults a gym or a coach sets over the shared exercise list. NULL follows the layer below."""
    video_url = Column(String(500), nullable=True)
    default_notes = Column(Text, nullable=True)
    default_sets = Column(Integer, nullable=True)
    default_reps = Column(String(50), nullable=True)
    default_load = Column(String(50), nullable=True)
    default_rest = Column(String(50), nullable=True)
    default_tempo = Column(String(50), nullable=True)
    default_velocity = Column(String(50), nullable=True)
    default_power = Column(String(50), nullable=True)
    default_pct = Column(String(50), nullable=True)
    default_rest_rep = Column(String(50), nullable=True)
    default_distance = Column(String(50), nullable=True)
    default_time = Column(String(50), nullable=True)
    intensity_kind = Column(String(20), nullable=True)
    intensity_value = Column(String(20), nullable=True)
    default_stations = Column(Text, nullable=True)
    completion_only = Column(Boolean, nullable=True)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class GymExerciseDefault(_ExerciseDefaultColumns, Base):
    """A gym admin's defaults for one exercise, for every coach in that gym."""
    __tablename__ = "gym_exercise_defaults"

    gym_id = Column(Integer, ForeignKey("gyms.id", ondelete="CASCADE"), primary_key=True)
    exercise_id = Column(Integer, ForeignKey("exercises.id", ondelete="CASCADE"), primary_key=True)


class CoachExerciseDefault(_ExerciseDefaultColumns, Base):
    """One coach's own defaults for one exercise. Other coaches never see them."""
    __tablename__ = "coach_exercise_defaults"

    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    exercise_id = Column(Integer, ForeignKey("exercises.id", ondelete="CASCADE"), primary_key=True)


class ExerciseDescription(Base):
    """How to do one exercise, as one gym words it for its printed handouts. The exercise list is
    shared by every gym, so this is not on the exercise: each gym approves its own text.

    `text` is what prints, and a coach put it there. `draft` is an AI draft waiting for a coach to
    read it; it never prints."""
    __tablename__ = "exercise_descriptions"

    gym_id = Column(Integer, ForeignKey("gyms.id", ondelete="CASCADE"), primary_key=True)
    exercise_id = Column(Integer, ForeignKey("exercises.id", ondelete="CASCADE"), primary_key=True)
    text = Column(Text, default="", nullable=False)
    draft = Column(Text, default="", nullable=False)
    # Pictures for the handout: the start of the movement, then the middle and the end. With none
    # of the three, the handout uses the exercise video's preview picture.
    image_url = Column(String(500), default="", nullable=False)
    image_mid_url = Column(String(500), default="", nullable=False)
    image_end_url = Column(String(500), default="", nullable=False)
    approved_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    approved_at = Column(DateTime, nullable=True)
    drafted_at = Column(DateTime, nullable=True)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class SavedProgram(Base):
    """A run of days a coach saved to use again: a title, notes on what is in it, and the days
    themselves as the builder holds them. Putting it on a calendar copies it; the two are not
    linked afterwards."""
    __tablename__ = "saved_programs"

    id = Column(Integer, primary_key=True, index=True)
    gym_id = Column(Integer, ForeignKey("gyms.id", ondelete="CASCADE"), nullable=True, index=True)
    coach_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String(255), nullable=False)
    notes = Column(Text, default="")
    # Days from the first saved day to the last, counting both.
    day_count = Column(Integer, default=1, nullable=False)
    # Days in that run that hold a workout.
    workout_count = Column(Integer, default=0, nullable=False)
    # JSON: {"days": [{"offset": 0, "title": "", "color": "", "items": [...]}]}
    body = Column(Text, default="", nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class AccessLink(Base):
    """A link in an email that signs one athlete in without a password, for a limited time.
    Only a hash of the link's token is kept, so the table alone signs nobody in."""
    __tablename__ = "access_links"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    token_hash = Column(String(64), unique=True, index=True, nullable=False)
    # The coach who sent it. Empty for a reminder or a link the athlete asked to have sent again.
    created_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    purpose = Column(String(20), default="program")  # 'program', 'reminder', 'renewal'
    created_at = Column(DateTime, default=datetime.utcnow, index=True)
    expires_at = Column(DateTime, nullable=False)
    last_used_at = Column(DateTime, nullable=True)


class HealthConnection(Base):
    """An athlete's agreement to send Apple Health data from the iPhone app. See app/health_data.py."""
    __tablename__ = "health_connections"

    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    token_hash = Column(String(64), unique=True, index=True, nullable=False)
    # The kinds their coaches may see, comma separated. Empty is none.
    shared = Column(String(100), default="", nullable=False)
    consented_at = Column(DateTime, nullable=False)
    last_upload_at = Column(DateTime, nullable=True)


class HealthDay(Base):
    """One athlete's figures for one day on their phone's calendar. NULL is no reading."""
    __tablename__ = "health_days"

    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    date = Column(String(10), primary_key=True)
    sleep_minutes = Column(Integer, nullable=True)
    resting_hr = Column(Integer, nullable=True)
    hrv_ms = Column(Integer, nullable=True)
    steps = Column(Integer, nullable=True)


class HealthWorkout(Base):
    """A workout recorded by a watch or another app, as Apple Health lists it."""
    __tablename__ = "health_workouts"

    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    source_id = Column(String(64), primary_key=True)
    date = Column(String(10), nullable=False)
    started = Column(String(5), nullable=False)  # HH:MM on the phone's clock
    name = Column(String(60), nullable=False)
    minutes = Column(Integer, nullable=False)


class LinkedSignIn(Base):
    """One more Google or Apple login that opens an account, beside users.supabase_uid. Apple can
    hide a person's address, so its login often shares no email with the account it belongs to."""
    __tablename__ = "linked_sign_ins"

    supabase_uid = Column(String(128), primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
