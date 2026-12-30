"""Round 21: any coach edits any library exercise, and progress dots for the workout entry calendar."""
import json
import unittest
import uuid
from datetime import datetime
from unittest import mock

try:
    import test_gym_library as tg
    import test_handouts as th
except ImportError:  # run as tests.test_round21
    from tests import test_gym_library as tg
    from tests import test_handouts as th

from app.config import settings  # noqa: E402

from app.database import SessionLocal  # noqa: E402
from app.models import (  # noqa: E402
    CoachExerciseDefault, CoachHiddenExercise, Exercise, ExerciseChain, ExerciseChainMember, ExerciseDescription,
    Group, Gym, PersonalRecord, SetLog, User, Workout, WorkoutAssignment, WorkoutExercise, WorkoutSession,
)

_Helpers = type("_Helpers", (), {
    name: value for name, value in vars(tg.GymLibraryTests).items() if not name.startswith("test_") and not name.startswith("__")
})


class SharedExerciseEditTests(_Helpers, unittest.TestCase):

    def _preloaded(self, name=None, category="Strength", **values):
        """An exercise that came with the system: on the shared list, added by nobody."""
        with SessionLocal() as db:
            row = Exercise(name=name or f"Preloaded {uuid.uuid4().hex[:10]}", category=category, default_sets=3, default_reps="8", **values)
            db.add(row)
            db.commit()
            return {"id": row.id, "name": row.name}

    def _names(self, person):
        return {row["name"]: row for row in self.client.get("/api/exercises", headers=person["auth"]).json()}

    def test_a_coach_renames_a_preloaded_exercise_for_their_gym_only(self):
        north, south = self._gym("North"), self._gym("South")
        sam, kim, lee = self._person(north, "Sam"), self._person(north, "Kim"), self._person(south, "Lee")
        lift = self._preloaded(video_url="https://youtu.be/lift")
        new = f"Renamed {self.stamp}"
        self.assertTrue(self._names(sam)[lift["name"]]["can_edit_name"])
        saved = self._save(sam, self._names(sam)[lift["name"]], name=new, category="Warm up")
        self.assertEqual((saved["name"], saved["category"], saved["gym_id"], saved["renamed_from"]), (new, "Warm up", north, lift["name"]))
        self.assertNotEqual(saved["id"], lift["id"])
        self.assertEqual(saved["video_url"], "https://youtu.be/lift")
        for coach in (sam, kim):
            names = self._names(coach)
            self.assertIn(new, names)
            self.assertNotIn(lift["name"], names, "the shared one is not listed beside the gym's")
        names = self._names(lee)
        self.assertIn(lift["name"], names)
        self.assertNotIn(new, names)
        self.assertEqual(names[lift["name"]]["category"], "Strength")
        # Another coach in the gym edits the same version, and it can go back to its first name.
        again = self._save(kim, self._names(kim)[new], name=lift["name"])
        self.assertEqual((again["id"], again["name"], again["renamed_from"]), (saved["id"], lift["name"], ""))

    def test_everything_the_gym_has_on_it_moves_along(self):
        north, south = self._gym("North"), self._gym("South")
        sam, lee = self._person(north, "Sam"), self._person(south, "Lee")
        lift = self._preloaded()
        with SessionLocal() as db:
            rows = {}
            for gym, coach in ((north, sam), (south, lee)):
                day = Workout(title="Day", gym_id=gym, created_by_coach_id=coach["id"])
                old = Workout(title="Old day", created_by_coach_id=coach["id"])
                chain = ExerciseChain(name=f"Chain {gym}", gym_id=gym)
                db.add_all([day, old, chain])
                db.flush()
                made = [
                    WorkoutExercise(workout_id=day.id, exercise_id=lift["id"]),
                    WorkoutExercise(workout_id=old.id, exercise_id=lift["id"]),
                    ExerciseChainMember(chain_id=chain.id, exercise_id=lift["id"]),
                    PersonalRecord(user_id=coach["id"], exercise_id=lift["id"], weight=100, reps=1),
                    CoachExerciseDefault(user_id=coach["id"], exercise_id=lift["id"], default_reps="4"),
                    ExerciseDescription(gym_id=gym, exercise_id=lift["id"], text="Stand tall."),
                    CoachHiddenExercise(user_id=coach["id"], exercise_id=lift["id"]),
                ]
                db.add_all(made)
                db.flush()
                rows[gym] = (made[0].id, made[1].id, made[2].id, made[3].id)
            db.commit()
        made = self._save(sam, self._names(sam)[lift["name"]], name=f"Ours {self.stamp}")
        self.assertEqual(made["default_reps"], "4", "the coach's own defaults come along")
        with SessionLocal() as db:
            for gym, coach, want in ((north, sam, made["id"]), (south, lee, lift["id"])):
                day, old, member, record = rows[gym]
                self.assertEqual(db.get(WorkoutExercise, day).exercise_id, want)
                self.assertEqual(db.get(WorkoutExercise, old).exercise_id, want)
                self.assertEqual(db.get(ExerciseChainMember, member).exercise_id, want)
                self.assertEqual(db.get(PersonalRecord, record).exercise_id, want)
                self.assertIsNotNone(db.get(CoachExerciseDefault, (coach["id"], want)))
                self.assertIsNotNone(db.get(CoachHiddenExercise, (coach["id"], want)))
                self.assertIsNotNone(db.get(ExerciseDescription, (gym, want)))

    def test_a_page_opened_before_the_rename_still_works(self):
        north = self._gym("North")
        sam = self._person(north, "Sam")
        lift = self._preloaded()
        stale = self._names(sam)[lift["name"]]
        made = self._save(sam, stale, name=f"Ours {self.stamp}")
        # The old id edits, places and lists the gym's version.
        self.assertEqual(self._save(sam, stale, name=made["name"], default_reps="5")["id"], made["id"])
        day = self.client.post("/api/workouts", json={"title": "Day", "exercises": [{"exercise_id": lift["id"]}]}, headers=sam["auth"])
        self.assertIn(day.status_code, (200, 201), day.text)
        with SessionLocal() as db:
            self.assertEqual([row.exercise_id for row in db.query(WorkoutExercise).filter_by(workout_id=day.json()["id"])], [made["id"]])

    def test_the_old_name_can_be_added_again(self):
        north, south = self._gym("North"), self._gym("South")
        sam, lee = self._person(north, "Sam"), self._person(south, "Lee")
        lift = self._preloaded()
        self._save(sam, self._names(sam)[lift["name"]], name=f"Ours {self.stamp}")
        made = self.client.post("/api/exercises", json={"name": lift["name"], "category": "Strength"}, headers=sam["auth"])
        self.assertEqual(made.status_code, 201, made.text)
        self.assertEqual(made.json()["gym_id"], north)
        self.assertEqual(self._names(lee)[lift["name"]]["id"], lift["id"])

    def test_names_stay_unique_and_athletes_stay_out(self):
        north = self._gym("North")
        sam = self._person(north, "Sam")
        kid = self._person(north, "Kid", coach=False, athlete=True)
        one, two = self._preloaded(), self._preloaded()
        self._save(sam, self._names(sam)[one["name"]], status=400, name=two["name"])
        self._save(kid, self._names(sam)[one["name"]], status=403, name="Mine")


class ProgressTests(_Helpers, unittest.TestCase):

    def test_each_day_says_how_far_along_it_is(self):
        gym, other = self._gym("North"), self._gym("South")
        sam, lee = self._person(gym, "Sam"), self._person(other, "Lee")
        kid, mate = (self._person(gym, name, coach=False, athlete=True) for name in ("Kid", "Mate"))
        with SessionLocal() as db:
            team = Group(name=f"Team {self.stamp}", gym_id=gym, coach_id=sam["id"])
            db.add(team)
            db.flush()
            db.get(User, kid["id"]).team_id = team.id
            lift = Exercise(name=f"Lift {self.stamp}", category="Strength")
            form = Exercise(name=f"Form {self.stamp}", category="Questionnaire", gym_id=gym)
            db.add_all([lift, form])
            db.flush()

            def day(date, exercises, ticks):
                workout = Workout(title=date, gym_id=gym, created_by_coach_id=sam["id"])
                db.add(workout)
                db.flush()
                rows = [WorkoutExercise(workout_id=workout.id, exercise_id=ex.id, prescribed_sets=1, order_index=i) for i, ex in enumerate(exercises)]
                db.add_all(rows)
                db.add(WorkoutAssignment(workout_id=workout.id, user_id=kid["id"], scheduled_date=date))
                session = WorkoutSession(workout_id=workout.id, user_id=kid["id"], start_time=datetime(2026, 5, 1))
                db.add(session)
                db.flush()
                for row in rows[:ticks]:
                    db.add(SetLog(session_id=session.id, workout_exercise_id=row.id, set_number=1, completed=True))

            day("2026-05-01", [lift, lift], 2)
            day("2026-05-02", [lift, lift], 1)
            day("2026-05-03", [lift, lift], 0)
            day("2026-05-04", [form], 0)
            day("2026-06-01", [lift], 1)
            db.commit()
        url = f"/api/athletes/{kid['id']}/progress?start=2026-05-01&end=2026-05-31"
        for who in (sam, kid):
            res = self.client.get(url, headers=who["auth"])
            self.assertEqual(res.status_code, 200, res.text)
            self.assertEqual([(d["date"][-2:], d["items_done"], d["items_total"], d["started"], d["questions_only"]) for d in res.json()], [
                ("01", 2, 2, True, False), ("02", 1, 2, True, False), ("03", 0, 2, False, False), ("04", 0, 1, False, True)])
        for who in (lee, mate):
            self.assertEqual(self.client.get(url, headers=who["auth"]).status_code, 403)
        self.assertEqual(self.client.get(url).status_code, 401)


class CalendarChangeTests(_Helpers, unittest.TestCase):

    def setUp(self):
        super().setUp()
        gym = self._gym("North")
        self.sam = self._person(gym, "Sam")
        with SessionLocal() as db:
            db.get(Gym, gym).quick_add_enabled = True
            db.commit()

    def _ask(self, reply, text="do it", **body):
        fake = th.FakeOpenAI(reply=json.dumps(reply))
        ask = {"text": text, "date": "2027-05-03", "today": "2027-05-01", "start": "2027-05-02", "end": "2027-05-08", "days": [
            {"date": "2027-05-03", "title": "Lower", "items": [
                {"ref": "i1", "letter": "A", "name": "Box Jump", "dose": "3 x 5"}, {"ref": "i2", "letter": "B", "name": "Back Squat"}]},
            {"date": "2027-05-04", "title": "Upper", "items": [{"ref": "i3", "letter": "A", "name": "Row"}]},
        ], "phases": [{"name": "Hypertrophy", "start": "2027-04-25", "end": "2027-05-29"}]}
        ask.update(body)
        with mock.patch.multiple(settings, OPENAI_API_KEY="sk-test"), mock.patch("app.quick_add.httpx.Client", fake):
            res = self.client.post("/api/build/quick-add", json=ask, headers=self.sam["auth"])
        return res, fake

    def _ops(self, *changes):
        res, _ = self._ask({"items": [], "changes": list(changes)})
        self.assertEqual(res.status_code, 200, res.text)
        body = res.json()
        return [{key: value for key, value in row.items() if value} for row in body["changes"]], body["question"]

    def test_the_model_is_shown_the_calendar(self):
        _, fake = self._ask({"items": []})
        system, asked = (m["content"] for m in fake.calls[0]["json"]["messages"])
        self.assertIn("shift_blocks", system)
        for line in ("Open day: 2027-05-03 (Mon)", "Today: 2027-05-01 (Sat)", "Showing: 2027-05-02 (Sun) to 2027-05-08 (Sat)", "- Hypertrophy: 2027-04-25 to 2027-05-29",
                     "2027-05-04 (Tue) Upper", "[i1] A Box Jump: 3 x 5", "[i2] B Back Squat"):
            self.assertIn(line, asked)

    def test_good_changes_come_back(self):
        ops, question = self._ops(
            {"op": "shift_blocks", "date": "2027-05-03", "letter": "B", "by": 1},
            {"op": "move_day", "date": "2027-05-04", "to": "2027-05-05"},
            {"op": "repeat_day", "date": "2027-05-05", "until": "2027-05-29"},
            {"op": "repeat_day", "date": "2027-05-03", "weeks": "3"},
            {"op": "edit_item", "ref": "[i2]", "note": "Last two sets at 9-10 RPE"},
            {"op": "move_item", "ref": "i1", "letter": "c"},
            {"op": "remove_item", "ref": "i3"},
        )
        self.assertEqual(question, "")
        self.assertEqual(ops, [
            {"op": "shift_blocks", "date": "2027-05-03", "letter": "B", "by": 1},
            {"op": "move_day", "date": "2027-05-04", "to": "2027-05-05"},
            {"op": "repeat_day", "date": "2027-05-05", "until": "2027-05-29"},
            {"op": "repeat_day", "date": "2027-05-03", "weeks": 3},
            {"op": "edit_item", "ref": "i2", "date": "2027-05-03", "note": "Last two sets at 9-10 RPE"},
            {"op": "move_item", "ref": "i1", "date": "2027-05-03", "letter": "C"},
            {"op": "remove_item", "ref": "i3", "date": "2027-05-04"},
        ])

    def test_a_change_that_points_nowhere_is_dropped_and_said(self):
        for bad in (
            {"op": "remove_item", "ref": "i9"}, {"op": "move_day", "date": "2027-05-09", "to": "2027-05-05"},
            {"op": "move_day", "date": "2027-05-03", "to": "2031-05-05"}, {"op": "move_day", "date": "2027-05-03", "to": "wednesday"},
            {"op": "edit_item", "ref": "i2"}, {"op": "repeat_day", "date": "2027-05-03", "weeks": 0},
            {"op": "rename_day", "date": "2027-05-12", "title": "Out of range"}, {"op": "delete_everything", "date": "2027-05-03"}, "junk",
        ):
            ops, question = self._ops(bad)
            self.assertEqual(ops, [], bad)
            self.assertIn("could not be matched", question)

    def test_a_chain_is_one_thing_with_a_name(self):
        days = [{"date": "2027-05-03", "title": "Lower", "chains": [{"ref": "c1", "letter": "A", "name": "Hip Prep", "kind": "Warm up"}], "items": [
            {"ref": "i1", "letter": "A", "name": "Box Jump", "dose": "3 x 5", "chain": "c1"}, {"ref": "i2", "letter": "A", "name": "Lunge", "chain": "c1"},
            {"ref": "i3", "letter": "B", "name": "Back Squat"}]}]

        def ops(*changes):
            res, fake = self._ask({"items": [], "changes": list(changes)}, days=days)
            body = res.json()
            self.assertEqual(body["question"], "")
            return [(row["op"], row["ref"], row["to"]) for row in body["changes"]], fake

        moved, fake = ops({"op": "move_item", "ref": "c1", "to": "2027-05-06"})
        self.assertEqual(moved, [("move_item", "c1", "2027-05-06")])
        asked = fake.calls[0]["json"]["messages"][1]["content"]
        self.assertIn('  [c1] A Chain "Hip Prep" (Warm up)\n    [i1] Box Jump: 3 x 5\n    [i2] Lunge\n  [i3] B Back Squat', asked)
        # Spelled out for each exercise, it is still one move.
        to = "2027-05-06"
        self.assertEqual(ops({"op": "move_item", "ref": "i1", "to": to}, {"op": "move_item", "ref": "i2", "to": to}, {"op": "move_item", "ref": "i3", "to": to})[0],
                         [("move_item", "i1", to), ("move_item", "i3", to)])
        self.assertEqual(ops({"op": "remove_item", "ref": "c1"}, {"op": "remove_item", "ref": "i1"})[0], [("remove_item", "c1", "")])
        self.assertEqual(len(ops({"op": "remove_item", "ref": "i1"}, {"op": "remove_item", "ref": "i2"})[0]), 2)

    def test_an_older_page_that_sends_only_text_still_adds(self):
        res, fake = self._ask({"items": [], "changes": [{"op": "remove_item", "ref": "i1"}]}, date=None, days=[], phases=[])
        self.assertEqual((res.status_code, res.json()["changes"], res.json()["question"]), (200, [], ""))
        self.assertNotIn("shift_blocks", fake.calls[0]["json"]["messages"][0]["content"])


if __name__ == "__main__":
    unittest.main()
