"""Load time: reads stay a fixed number of queries however long a programme runs, schedules can be
read a span of dates at a time, and the lookup columns are indexed.

Each query is a round trip to the database, so in production a query count that grows with the
number of days is what made sign-in take half a minute.
"""
import os
import tempfile
import unittest
import uuid
from contextlib import contextmanager
from datetime import date, datetime, timedelta

_db = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_db.close()
os.environ["DATABASE_URL"] = f"sqlite:///{_db.name}"
os.environ["SEED_DATA_PATH"] = "/tmp/wourkout-no-seed.json"

from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import event, inspect, text  # noqa: E402

from app import crud  # noqa: E402
from app.database import Base, SessionLocal, engine  # noqa: E402
from app.main import INDEXED_COLUMNS, app, ensure_schema_migrations  # noqa: E402
from app.models import (  # noqa: E402
    Calendar, Exercise, Group, Gym, SetLog, User, Workout, WorkoutAssignment, WorkoutExercise, WorkoutSession,
)
from app.schemas import UserRegister  # noqa: E402


@contextmanager
def counted():
    """Count the SQL statements run inside the block."""
    box = {"n": 0}

    def tick(*_args):
        box["n"] += 1

    event.listen(engine, "before_cursor_execute", tick)
    try:
        yield box
    finally:
        event.remove(engine, "before_cursor_execute", tick)


def day(offset):
    return (date(2026, 6, 1) + timedelta(days=offset)).isoformat()


class Gymful:
    """A coach, a team, a calendar, athletes on it, and days programmed with logged sets."""

    def __init__(self, days, athletes=2, exercises_per_day=4, logged_days=None):
        tag = uuid.uuid4().hex[:10]
        db = SessionLocal()
        try:
            gym = Gym(name=f"Perf gym {tag}")
            db.add(gym)
            db.flush()
            coach = crud.create_auth_user(db, UserRegister(
                name=f"Coach {tag}", email=f"coach.{tag}@example.com", username=f"coach_{tag}",
                password="Password123!", role="coach",
            ))
            coach.gym_id = gym.id
            coach.is_coach = True
            team = Group(name=f"Team {tag}", gym_id=gym.id, coach_id=coach.id)
            db.add(team)
            db.flush()
            calendar = Calendar(gym_id=gym.id, coach_id=coach.id, name=f"Block {tag}")
            db.add(calendar)
            db.flush()
            people = []
            for i in range(athletes):
                person = crud.create_auth_user(db, UserRegister(
                    name=f"Athlete {i} {tag}", email=f"a{i}.{tag}@example.com", username=f"a{i}_{tag}",
                    password="Password123!", role="athlete",
                ))
                person.gym_id, person.team_id, person.is_athlete, person.calendar_id = gym.id, team.id, True, calendar.id
                people.append(person)
            lifts = [Exercise(name=f"Lift {j} {tag}", category="Strength") for j in range(exercises_per_day)]
            db.add_all(lifts)
            db.flush()
            self.workouts = []
            for d in range(days):
                w = Workout(title=f"Day {d}", program_name="P", scheduled_date=day(d), calendar_date=day(d),
                            gym_id=gym.id, created_by_coach_id=coach.id)
                db.add(w)
                db.flush()
                rows = [WorkoutExercise(workout_id=w.id, exercise_id=ex.id, order_index=k, prescribed_sets=3, target_reps="5")
                        for k, ex in enumerate(lifts)]
                db.add_all(rows)
                db.add(WorkoutAssignment(workout_id=w.id, calendar_id=calendar.id, assigned_by_coach_id=coach.id, scheduled_date=day(d)))
                db.flush()
                self.workouts.append((w.id, [r.id for r in rows]))
            for person in people:
                for w_id, we_ids in self.workouts[: days if logged_days is None else logged_days]:
                    session = WorkoutSession(workout_id=w_id, user_id=person.id, start_time=datetime.utcnow(), completed=False,
                                             athlete_note="felt good")
                    db.add(session)
                    db.flush()
                    db.add_all([SetLog(session_id=session.id, workout_exercise_id=we, set_number=n, weight=100, reps=5,
                                       completed=True, details="", logged_at=datetime.utcnow())
                                for we in we_ids for n in (1, 2, 3)])
            db.commit()
            self.coach_id, self.calendar_id = coach.id, calendar.id
            self.athlete_ids = [p.id for p in people]
        finally:
            db.close()

    def client(self, user_id, role):
        return TestClient(app, headers={"Authorization": "Bearer " + crud.create_access_token(user_id, role)})


class QueryCountTests(unittest.TestCase):
    """Doubling the days (or the athletes) must not add queries."""

    @classmethod
    def setUpClass(cls):
        Base.metadata.create_all(bind=engine)

    def queries(self, client, url):
        with counted() as box:
            res = client.get(url)
        self.assertEqual(res.status_code, 200, res.text)
        return box["n"], res.json()

    def test_athlete_schedule_with_workouts_is_flat(self):
        small, big = Gymful(days=5), Gymful(days=20)
        n_small, rows_small = self.queries(small.client(small.athlete_ids[0], "athlete"), "/api/my/schedule?workouts=true")
        n_big, rows_big = self.queries(big.client(big.athlete_ids[0], "athlete"), "/api/my/schedule?workouts=true")
        self.assertEqual((len(rows_small), len(rows_big)), (5, 20))
        self.assertEqual(n_small, n_big, "the athlete schedule reads more for more days")
        self.assertLessEqual(n_big, 15)
        row = rows_big[0]
        self.assertEqual(row["items_done"], row["items_total"])
        self.assertEqual(len(row["workout"]["exercises"]), 4)
        self.assertEqual(row["athlete_note"], "felt good")

    def test_light_schedule_leaves_workouts_out(self):
        gym = Gymful(days=3)
        _, rows = self.queries(gym.client(gym.athlete_ids[0], "athlete"), "/api/my/schedule")
        self.assertTrue(all(row["workout"] is None for row in rows))

    def test_coach_calendar_schedule_is_flat(self):
        small, big = Gymful(days=5), Gymful(days=20)
        n_small, _ = self.queries(small.client(small.coach_id, "coach"), f"/api/calendar/schedule?calendar_id={small.calendar_id}")
        n_big, entries = self.queries(big.client(big.coach_id, "coach"), f"/api/calendar/schedule?calendar_id={big.calendar_id}")
        self.assertEqual(len(entries), 20)
        self.assertEqual(n_small, n_big, "the coach calendar reads more for more days")
        n_user, _ = self.queries(big.client(big.coach_id, "coach"), f"/api/calendar/schedule?user_id={big.athlete_ids[0]}")
        self.assertLessEqual(n_user, 20)

    def test_gym_context_is_flat_in_athletes_and_workouts(self):
        small, big = Gymful(days=3, athletes=2), Gymful(days=12, athletes=8)
        n_small, _ = self.queries(small.client(small.coach_id, "coach"), "/api/gym/context")
        n_big, ctx = self.queries(big.client(big.coach_id, "coach"), "/api/gym/context")
        self.assertEqual(len(ctx["athletes"]), 8)
        self.assertEqual(ctx["athletes"][0]["latest_note"], "felt good")
        self.assertEqual(ctx["teams"][0]["athlete_count"], 8)
        self.assertEqual(ctx["calendars"][0]["programmed_days"], 12)
        self.assertEqual(n_small, n_big, "the gym context reads more for more athletes or workouts")

    def test_opening_a_session_is_flat_in_exercises(self):
        small, big = Gymful(days=1, exercises_per_day=2), Gymful(days=1, exercises_per_day=10)
        counts = []
        for gym in (small, big):
            athlete = gym.athlete_ids[0]
            n, session = self.queries(gym.client(athlete, "athlete"), f"/api/sessions/active/{gym.workouts[0][0]}?user_id={athlete}")
            self.assertEqual(len(session["set_logs"]), len(gym.workouts[0][1]) * 3)
            self.assertEqual(len(session["workout"]["exercises"]), len(gym.workouts[0][1]))
            counts.append(n)
        self.assertEqual(counts[0], counts[1], "opening a workout reads more for more exercises")

    def test_a_new_session_comes_back_whole(self):
        gym = Gymful(days=1, logged_days=0)
        athlete = gym.athlete_ids[0]
        _, session = self.queries(gym.client(athlete, "athlete"), f"/api/sessions/active/{gym.workouts[0][0]}?user_id={athlete}")
        self.assertEqual(len(session["set_logs"]), 12, "a set is seeded for each prescribed set")
        self.assertEqual(len(session["workout"]["exercises"]), 4)


class WindowTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        Base.metadata.create_all(bind=engine)
        cls.gym = Gymful(days=30, logged_days=5)

    def test_athlete_schedule_window(self):
        client = self.gym.client(self.gym.athlete_ids[0], "athlete")
        rows = client.get(f"/api/my/schedule?start={day(10)}&end={day(19)}&workouts=true").json()
        self.assertEqual([r["scheduled_date"] for r in rows], [day(d) for d in range(10, 20)])
        self.assertTrue(all(r["workout"]["id"] == r["workout_id"] for r in rows))
        open_ended = client.get(f"/api/my/schedule?start={day(25)}").json()
        self.assertEqual(len(open_ended), 5)

    def test_coach_schedule_window(self):
        client = self.gym.client(self.gym.coach_id, "coach")
        for query in (f"calendar_id={self.gym.calendar_id}", f"user_id={self.gym.athlete_ids[0]}"):
            entries = client.get(f"/api/calendar/schedule?{query}&start={day(3)}&end={day(6)}").json()
            self.assertEqual([e["scheduled_date"] for e in entries], [day(d) for d in range(3, 7)], query)

    def test_window_dates_must_be_dates(self):
        client = self.gym.client(self.gym.coach_id, "coach")
        res = client.get(f"/api/calendar/schedule?calendar_id={self.gym.calendar_id}&start=June")
        self.assertEqual(res.status_code, 422)
        athlete = self.gym.client(self.gym.athlete_ids[0], "athlete")
        self.assertEqual(athlete.get("/api/my/schedule?end=2026-6-1").status_code, 422)

    def test_note_answers_with_its_own_day(self):
        athlete = self.gym.client(self.gym.athlete_ids[0], "athlete")
        w_id = self.gym.workouts[7][0]
        res = athlete.post("/api/my/note", json={"workout_id": w_id, "note": "heavy today"})
        self.assertEqual(res.status_code, 200, res.text)
        self.assertEqual((res.json()["workout_id"], res.json()["athlete_note"]), (w_id, "heavy today"))


class IndexTests(unittest.TestCase):
    def test_lookup_columns_are_indexed(self):
        Base.metadata.create_all(bind=engine)
        ensure_schema_migrations()
        inspector = inspect(engine)
        for table, column in INDEXED_COLUMNS:
            columns = [ix["column_names"] for ix in inspector.get_indexes(table)]
            self.assertIn([column], columns, f"{table}.{column} has no index")

    def test_startup_adds_a_missing_index(self):
        Base.metadata.create_all(bind=engine)
        with engine.begin() as conn:
            conn.execute(text("DROP INDEX IF EXISTS ix_set_logs_session_id"))
        ensure_schema_migrations()
        names = {ix["name"] for ix in inspect(engine).get_indexes("set_logs")}
        self.assertIn("ix_set_logs_session_id", names)


if __name__ == "__main__":
    unittest.main()
