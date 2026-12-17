"""Questionnaires and their questions belong to one gym.

They were once shared by every gym. assign_to_gyms runs at startup and gives each one left over
from then a gym, once. One gym keeps the original. Each other gym that has it gets its own copy,
and everything of theirs that named the original is moved to the copy: the days it is on, the
answers athletes gave, chains, and each coach's hidden list, defaults and red flags.
"""
import json
import logging
from typing import Dict, List, Optional, Set

from sqlalchemy import func, text
from sqlalchemy.orm import Session

from app.models import (
    CoachExerciseDefault,
    CoachHiddenExercise,
    Exercise,
    ExerciseChain,
    ExerciseChainMember,
    Gym,
    GymExerciseDefault,
    NotificationSetting,
    Question,
    QuestionnaireItem,
    SetLog,
    User,
    Workout,
    WorkoutExercise,
)

logger = logging.getLogger(__name__)

QUESTION_FIELDS = ("text", "answer_type", "note", "scale_min", "scale_max", "scale_low", "scale_high", "required")
LOCK_KEY = 728301


def _copy_row(row, model, **overrides):
    values = {
        column.key: getattr(row, column.key)
        for column in model.__mapper__.column_attrs if column.key not in ("id", "created_at")
    }
    values.update(overrides)
    return model(**values)


class _Split:
    def __init__(self, db: Session):
        self.db = db
        self.gym_ids: List[int] = [row.id for row in db.query(Gym.id).order_by(Gym.id.asc()).all()]
        self.people: Dict[int, Set[int]] = {gym_id: set() for gym_id in self.gym_ids}
        self.gym_of: Dict[int, int] = {}
        for user_id, gym_id in db.query(User.id, User.gym_id).filter(User.gym_id.isnot(None)).all():
            if gym_id in self.people:
                self.people[gym_id].add(user_id)
                self.gym_of[user_id] = gym_id
        # (gym, question id) -> the question that gym has in its place.
        self.questions: Dict[tuple, Question] = {}
        # What each gym's red flags and notification choices have to be renumbered to.
        self.moved_questions: Dict[int, Dict[int, int]] = {}
        self.moved_forms: Dict[int, Dict[int, int]] = {}

    def question_for(self, question: Question, gym_id: int) -> Question:
        key = (gym_id, question.id)
        if key in self.questions:
            return self.questions[key]
        if question.gym_id is None:
            question.gym_id = gym_id
        if question.gym_id == gym_id:
            mine = question
        else:
            author = question.created_by if self.gym_of.get(question.created_by) == gym_id else None
            mine = Question(gym_id=gym_id, created_by=author, **{field: getattr(question, field) for field in QUESTION_FIELDS})
            self.db.add(mine)
            self.db.flush()
            self.moved_questions.setdefault(gym_id, {})[question.id] = mine.id
        self.questions[key] = mine
        return mine

    def placed(self, form_id: int, gym_id: int) -> List[int]:
        """The rows on this gym's days that hold a questionnaire. A day with no gym of its own
        counts as its coach's."""
        rows = self.db.query(WorkoutExercise.id, Workout.gym_id, Workout.created_by_coach_id).join(
            Workout, WorkoutExercise.workout_id == Workout.id
        ).filter(WorkoutExercise.exercise_id == form_id).all()
        return [we_id for we_id, owner, coach in rows if (owner or self.gym_of.get(coach)) == gym_id]

    def gyms_with(self, form: Exercise) -> List[int]:
        """The gyms that keep a questionnaire, the one that uses it most first."""
        counts: Dict[int, int] = {}
        for owner, coach, uses in self.db.query(
            Workout.gym_id, Workout.created_by_coach_id, func.count(WorkoutExercise.id)
        ).join(WorkoutExercise, WorkoutExercise.workout_id == Workout.id).filter(
            WorkoutExercise.exercise_id == form.id
        ).group_by(Workout.gym_id, Workout.created_by_coach_id).all():
            gym_id = owner or self.gym_of.get(coach)
            if gym_id in self.people:
                counts[gym_id] = counts.get(gym_id, 0) + uses
        for (gym_id,) in self.db.query(ExerciseChain.gym_id).join(
            ExerciseChainMember, ExerciseChainMember.chain_id == ExerciseChain.id
        ).filter(ExerciseChainMember.exercise_id == form.id).distinct().all():
            if gym_id in self.people:
                counts.setdefault(gym_id, 0)
        author = self.gym_of.get(form.created_by)
        if author:
            counts.setdefault(author, 0)
        # Nobody is down as writing it and nobody uses it: every gym could see it, so each keeps one.
        return sorted(counts, key=lambda gym_id: (-counts[gym_id], gym_id)) or list(self.gym_ids)

    def give(self, form: Exercise, gym_id: int, asked: List[Question]) -> None:
        """Make this gym's questionnaire: the original for the first gym asked, a copy after that."""
        db = self.db
        rows = self.placed(form.id, gym_id)
        if form.gym_id is None:
            form.gym_id = gym_id
            mine = form
        else:
            author = form.created_by if self.gym_of.get(form.created_by) == gym_id else None
            mine = _copy_row(form, Exercise, gym_id=gym_id, created_by=author)
            db.add(mine)
            db.flush()
            self.move_form(form.id, mine.id, gym_id, rows)
        questions = [self.question_for(question, gym_id) for question in asked]
        db.query(QuestionnaireItem).filter(QuestionnaireItem.exercise_id == mine.id).delete(synchronize_session=False)
        for index, question in enumerate(questions):
            db.add(QuestionnaireItem(exercise_id=mine.id, question_id=question.id, order_index=index))
        changed = {f"q{old.id}": f"q{new.id}" for old, new in zip(asked, questions) if old.id != new.id}
        if changed:
            self.move_answers(rows, changed)
        db.flush()

    def move_form(self, old: int, new: int, gym_id: int, rows: List[int]) -> None:
        db = self.db
        self.moved_forms.setdefault(gym_id, {})[old] = new
        people = self.people[gym_id] or {-1}
        if rows:
            db.query(WorkoutExercise).filter(WorkoutExercise.id.in_(rows)).update(
                {WorkoutExercise.exercise_id: new}, synchronize_session=False)
        chains = [row.id for row in db.query(ExerciseChain.id).filter(ExerciseChain.gym_id == gym_id).all()]
        db.query(ExerciseChainMember).filter(
            ExerciseChainMember.exercise_id == old, ExerciseChainMember.chain_id.in_(chains or [-1])
        ).update({ExerciseChainMember.exercise_id: new}, synchronize_session=False)
        for model, owner in ((CoachHiddenExercise, people), (CoachExerciseDefault, people)):
            db.query(model).filter(model.exercise_id == old, model.user_id.in_(owner)).update(
                {model.exercise_id: new}, synchronize_session=False)
        db.query(GymExerciseDefault).filter(
            GymExerciseDefault.exercise_id == old, GymExerciseDefault.gym_id == gym_id
        ).update({GymExerciseDefault.exercise_id: new}, synchronize_session=False)

    def move_answers(self, rows: List[int], changed: Dict[str, str]) -> None:
        """Answers are kept by question id, so a copied question's answers are filed under the copy."""
        if not rows:
            return
        for log in self.db.query(SetLog).filter(SetLog.workout_exercise_id.in_(rows), SetLog.details.isnot(None)).all():
            try:
                details = json.loads(log.details) if log.details else {}
            except (TypeError, ValueError):
                continue
            answers = details.get("athlete") if isinstance(details, dict) else None
            if not isinstance(answers, dict) or not any(key in changed for key in answers):
                continue
            details["athlete"] = {changed.get(key, key): value for key, value in answers.items()}
            log.details = json.dumps(details)

    def move_choices(self) -> None:
        """Each coach's red flags, and what each questionnaire tells them."""
        for gym_id in self.gym_ids:
            questions, forms = self.moved_questions.get(gym_id, {}), self.moved_forms.get(gym_id, {})
            if not questions and not forms:
                continue
            for row in self.db.query(NotificationSetting).filter(
                NotificationSetting.user_id.in_(self.people[gym_id] or {-1})
            ).all():
                try:
                    prefs = json.loads(row.prefs) if row.prefs else {}
                except (TypeError, ValueError):
                    continue
                if not isinstance(prefs, dict):
                    continue
                flags = prefs.get("flags")
                if isinstance(flags, dict):
                    prefs["flags"] = _renumber(flags, questions)
                choice = prefs.get("questionnaire")
                if isinstance(choice, dict):
                    if isinstance(choice.get("modes"), dict):
                        choice["modes"] = _renumber(choice["modes"], forms)
                    if isinstance(choice.get("questionnaire_ids"), list):
                        choice["questionnaire_ids"] = [forms.get(item, item) for item in choice["questionnaire_ids"]]
                row.prefs = json.dumps(prefs)


def _renumber(stored: dict, moved: Dict[int, int]) -> dict:
    names = {str(old): str(new) for old, new in moved.items()}
    return {names.get(str(key), str(key)): value for key, value in stored.items()}


def assign_to_gyms(db: Session) -> Optional[int]:
    """Give every questionnaire and question with no gym one. Returns how many were handled.

    All of it is one transaction, so a failure leaves everything as it was for the next start."""
    if db.get_bind().dialect.name == "postgresql":
        # Two servers starting together take turns.
        db.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": LOCK_KEY})
    forms = db.query(Exercise).filter(Exercise.gym_id.is_(None), Exercise.category.ilike("%question%")).order_by(Exercise.id.asc()).all()
    loose = db.query(Question).filter(Question.gym_id.is_(None)).order_by(Question.id.asc()).all()
    if not forms and not loose:
        db.rollback()
        return 0
    split = _Split(db)
    if not split.gym_ids:
        db.rollback()
        return 0
    try:
        # Read before anything changes: whose each one is, and what it asks.
        plan = [(form, split.gyms_with(form), list(form.questions)) for form in forms]
        asked = {question.id for _, _, questions in plan for question in questions}
        for form, gym_ids, questions in plan:
            for gym_id in gym_ids:
                split.give(form, gym_id, questions)
        for question in loose:
            author = split.gym_of.get(question.created_by)
            if author:
                split.question_for(question, author)
            elif question.id not in asked:
                for gym_id in split.gym_ids:
                    split.question_for(question, gym_id)
        split.move_choices()
        db.commit()
    except Exception:
        db.rollback()
        raise
    db.expire_all()
    logger.info("Split %s questionnaires and %s questions by gym.", len(forms), len(loose))
    return len(forms) + len(loose)
