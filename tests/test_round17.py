"""Round 17: questionnaires private to a gym, question settings, and closing the shared library."""
import json
import os
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from unittest import mock

try:
    import test_round14_15 as r14
except ImportError:  # run as tests.test_round17
    from tests import test_round14_15 as r14

from app import crud, questionnaires  # noqa: E402
from app.config import settings  # noqa: E402
from app.database import SessionLocal  # noqa: E402
from app.models import (  # noqa: E402
    Calendar, Exercise, Group, Gym, NotificationSetting, Question, QuestionnaireItem, SetLog, User, Workout, WorkoutExercise, WorkoutSession,
)


class _Base(r14._Base):

    def _question(self, auth, status=201, **body):
        body.setdefault("text", f"Sleep {self.stamp}?")
        res = self.client.post("/api/questions", json=body, headers=auth)
        self.assertEqual(res.status_code, status, res.text)
        return res.json()

    def _form(self, auth, name, questions, status=201):
        res = self.client.post("/api/questionnaires", json={"name": name, "question_ids": [q["id"] for q in questions]}, headers=auth)
        self.assertEqual(res.status_code, status, res.text)
        return res.json()

    def _names(self, auth):
        return [row["name"] for row in self.client.get("/api/exercises", headers=auth).json()]


class PrivateQuestionnaireTests(_Base):

    def test_another_gym_cannot_see_use_or_change_them(self):
        auth, _ = self._gym_coach("One")
        other, _ = self._gym_coach("Two")
        question = self._question(auth)
        name = f"Check-in {self.stamp}"
        form = self._form(auth, name, [question])
        self.assertIn(name, self._names(auth))

        self.assertNotIn(name, self._names(other))
        self.assertNotIn(question["id"], [q["id"] for q in self.client.get("/api/questions", headers=other).json()])
        self.assertEqual(self.client.put(f"/api/questions/{question['id']}", json={"text": "Mine now"}, headers=other).status_code, 404)
        self.assertEqual(self.client.delete(f"/api/questions/{question['id']}", headers=other).status_code, 404)
        self.assertEqual(self.client.put(f"/api/questionnaires/{form['id']}", json={"name": name, "question_ids": [question["id"]]}, headers=other).status_code, 404)
        self.assertEqual(self.client.put(f"/api/exercises/{form['id']}", json={"default_notes": "x"}, headers=other).status_code, 404)
        self.assertEqual(self.client.get(f"/api/exercises/{form['id']}/layers", headers=other).status_code, 404)
        self.assertEqual(self.client.post("/api/questionnaires", json={"name": "Taken", "question_ids": [question["id"]]}, headers=other).status_code, 400)
        day = {"title": "Day", "exercises": [{"exercise_id": form["id"]}]}
        self.assertEqual(self.client.post("/api/workouts", json=day, headers=other).status_code, 400)

        # The same words in another gym are its own question, and its own questionnaire.
        theirs = self._question(other)
        self.assertNotEqual(theirs["id"], question["id"])
        twin = self._form(other, name, [theirs])
        self.assertNotEqual(twin["id"], form["id"])
        self._form(other, name, [theirs], status=400)
        # A page still holding the other gym's id gets its own gym's questionnaire.
        made = self.client.post("/api/workouts", json=day, headers=other)
        self.assertEqual(made.status_code, 201, made.text)
        self.assertEqual(made.json()["exercises"][0]["exercise_id"], twin["id"])

    def test_one_made_the_plain_way_is_the_gyms_own_too(self):
        auth, _ = self._gym_coach("One")
        other, _ = self._gym_coach("Two")
        name = f"Plain {self.stamp}"
        made = self.client.post("/api/exercises", json={"name": name, "category": "Questionnaire"}, headers=auth).json()
        self.assertIsNotNone(made["gym_id"])
        self.assertEqual(len(made["questions"]), 4)
        self.assertNotIn(name, self._names(other))
        mine = {q["id"] for q in self.client.get("/api/questions", headers=auth).json()}
        self.assertTrue({q["id"] for q in made["questions"]} <= mine)
        turned = self.client.put(f"/api/exercises/{made['id']}", json={"category": "Strength"}, headers=auth)
        self.assertEqual(turned.status_code, 400)


class QuestionSettingTests(_Base):

    def test_a_note_a_scale_and_an_optional_answer(self):
        auth, _ = self._gym_coach()
        plain = self._question(auth)
        self.assertEqual((plain["scale_min"], plain["scale_max"], plain["required"], plain["note"]), (1, 10, True, ""))
        own = self._question(auth, note=" Count naps ", scale_min=0, scale_max=5, scale_low="Awful", scale_high="Great")
        self.assertNotEqual(own["id"], plain["id"], "asked differently, it is another question")
        self.assertEqual((own["note"], own["scale_min"], own["scale_max"], own["scale_low"], own["scale_high"]), ("Count naps", 0, 5, "Awful", "Great"))
        self.assertEqual(self._question(auth, note="Count naps", scale_min=0, scale_max=5, scale_low="Awful", scale_high="Great")["id"], own["id"])
        for low, high in ((5, 5), (6, 2), (0, 5000)):
            self._question(auth, status=400, scale_min=low, scale_max=high)

        text = self._question(auth, text=f"Else {self.stamp}?", answer_type="text", required=False)
        self.assertFalse(text["required"])
        self.assertTrue(self._question(auth, text=f"Pain {self.stamp}?", answer_type="yes_no", required=False)["required"])

        # An older page that sends only the words leaves the rest as it was.
        kept = self.client.put(f"/api/questions/{own['id']}", json={"text": "Slept?", "answer_type": "scale"}, headers=auth).json()
        self.assertEqual((kept["text"], kept["scale_max"], kept["note"]), ("Slept?", 5, "Count naps"))
        form = self._form(auth, f"Form {self.stamp}", [kept, text])
        self.assertEqual([(q["scale_max"], q["required"]) for q in form["questions"]], [(5, True), (10, False)])


class SharedLibrarySwitchTests(_Base):

    def test_closing_it_keeps_new_exercises_in_the_gym_that_adds_them(self):
        auth, _ = self._gym_coach("One")
        other, _ = self._gym_coach("Two")
        shared = f"Shared lift {self.stamp}"
        made = self.client.post("/api/exercises", json={"name": shared}, headers=auth).json()
        self.assertIsNone(made["gym_id"])
        self.assertIn(shared, self._names(other))

        with mock.patch.object(settings, "SHARED_LIBRARY_OPEN", False):
            # What is already shared stays, with each coach's own defaults. A new name stays in the gym that gives it.
            self.assertIn(shared, self._names(other))
            self.assertEqual(self.client.put(f"/api/exercises/{made['id']}", json={"default_reps": "8"}, headers=auth).status_code, 200)
            renamed = self.client.put(f"/api/exercises/{made['id']}", json={"name": shared + " b"}, headers=auth)
            self.assertEqual(renamed.status_code, 200, renamed.text)
            self.assertIsNotNone(renamed.json()["gym_id"])
            self.assertIn(shared + " b", self._names(auth))
            self.assertNotIn(shared, self._names(auth))
            self.assertIn(shared, self._names(other))
            self.assertNotIn(shared + " b", self._names(other))
            self.assertEqual(self.client.post("/api/exercises", json={"name": shared}, headers=other).status_code, 400)

            own = f"Gym lift {self.stamp}"
            mine = self.client.post("/api/exercises", json={"name": own}, headers=auth).json()
            self.assertIsNotNone(mine["gym_id"])
            self.assertTrue(mine["can_edit_name"])
            self.assertIn(own, self._names(auth))
            self.assertNotIn(own, self._names(other))
            theirs = self.client.post("/api/exercises", json={"name": own}, headers=other)
            self.assertEqual(theirs.status_code, 201, theirs.text)
            rows = self.client.post("/api/exercises/bulk", json={"rows": [{"name": f"Imported {self.stamp}"}]}, headers=auth)
            self.assertEqual(rows.json()["created"], 1)
            self.assertNotIn(f"Imported {self.stamp}", self._names(other))

            # The app owner still adds to the shared list. A gym with that name keeps its own.
            me = self.client.get("/api/auth/me", headers=other).json()
            with mock.patch.object(settings, "SUPER_ADMIN_EMAILS", frozenset({me["email"].lower()})):
                added = self.client.post("/api/exercises", json={"name": f"Owner lift {self.stamp}"}, headers=other).json()
            self.assertIsNone(added["gym_id"])
            self.assertIn(f"Owner lift {self.stamp}", self._names(auth))

        db = SessionLocal()
        try:
            db.add(Exercise(name=own, category="Strength"))
            db.commit()
        finally:
            db.close()
        self.assertEqual(self._names(auth).count(own), 1, "its own one covers a shared one of the same name")


class PeekTests(_Base):

    def test_looking_does_not_start_a_workout(self):
        auth, team_id = self._gym_coach()
        athlete, _ = self._athlete(auth, team_id, "Ada")
        workout = self._workout_on(auth, athlete["user"]["calendar_id"], "2027-04-05")
        url = f"/api/sessions/active/{workout['id']}?user_id={athlete['user']['id']}"
        seen = self.client.get(url + "&peek=true", headers=auth)
        self.assertEqual((seen.status_code, seen.json()), (200, None))
        db = SessionLocal()
        try:
            self.assertEqual(db.query(WorkoutSession).filter(WorkoutSession.workout_id == workout["id"]).count(), 0)
        finally:
            db.close()
        started = self.client.get(url, headers=auth).json()
        self.assertEqual(self.client.get(url + "&peek=true", headers=auth).json()["id"], started["id"])
        stranger, _ = self._gym_coach("Other")
        self.assertEqual(self.client.get(url + "&peek=true", headers=stranger).status_code, 403)


class PermissionTests(_Base):
    """Signed in is not enough: each of these once worked for anyone who knew an id."""

    def setUp(self):
        super().setUp()
        self.coach, self.team = self._gym_coach("Own")
        person, _ = self._athlete(self.coach, self.team, "Ada")
        self.ada = person["user"]
        self.athlete = self._auth(crud.create_access_token(self.ada["id"], "athlete"))
        other, _ = self._athlete(self.coach, self.team, "Bea")
        self.bea = other["user"]
        self.rival, self.rival_team = self._gym_coach("Rival")
        self.workout = self._workout_on(self.coach, self.ada["calendar_id"], "2027-04-05")
        self.day = {"title": "Changed"}

    def _all(self, method, url, status, who, **kw):
        for name, auth in who.items():
            res = getattr(self.client, method)(url, headers=auth, **kw)
            self.assertEqual(res.status_code, status, f"{name} {method} {url}: {res.text}")

    def test_workouts(self):
        url = f"/api/workouts/{self.workout['id']}"
        out = {"rival": self.rival, "athlete": self.athlete}
        self._all("put", url, 403, out, json=self.day)
        self._all("delete", url, 403, out)
        self._all("post", url + "/reschedule", 403, out, json={"calendar_date": "2027-04-06"})
        rows = self.client.get(f"/api/assignments?calendar_id={self.ada['calendar_id']}", headers=self.coach).json()
        self._all("delete", f"/api/assignments/{rows[0]['id']}", 403, out)
        self._all("put", url, 200, {"coach": self.coach}, json=self.day)
        self._all("delete", f"/api/assignments/{rows[0]['id']}", 200, {"coach": self.coach})
        self._all("delete", url, 200, {"coach": self.coach})

    def test_a_coach_on_a_shared_calendar_may_change_a_day_another_coach_wrote(self):
        db = SessionLocal()
        try:
            gym = db.get(User, self.ada["id"]).gym_id
            second = User(name="Second", email=f"second.{self.stamp}@example.com", role="coach", is_coach=True, gym_id=gym)
            db.add(second)
            db.commit()
            token = self._auth(crud.create_access_token(second.id, "coach"))
            url = f"/api/workouts/{self.workout['id']}"
            # Coaches in the gym share calendars, so the second coach can change the day.
            self._all("put", url, 200, {"second": token}, json=self.day)
            calendar = db.query(Calendar).filter(Calendar.id == self.ada["calendar_id"]).one()
            calendar.hidden_from_coaches = True
            db.commit()
            self._all("put", url, 403, {"second": token}, json={"title": "Hidden"})
        finally:
            db.close()

    def test_sessions(self):
        mine = self.client.get(f"/api/sessions/active/{self.workout['id']}", headers=self.athlete).json()
        out = {"rival": self.rival}
        self._all("get", f"/api/sessions/{mine['id']}", 403, out)
        self._all("post", f"/api/sessions/{mine['id']}/complete", 403, out)
        self._all("get", f"/api/sessions/active/{self.workout['id']}", 403, out)
        self.assertNotIn(mine["id"], [s["id"] for s in self.client.get("/api/sessions", headers=self.rival).json()])
        self._all("get", f"/api/sessions/{mine['id']}", 200, {"coach": self.coach, "athlete": self.athlete})
        present = {"user_id": self.ada["id"], "workout_id": self.workout["id"], "date": "2027-04-05"}
        self._all("post", "/api/coach/remediate/mark-present", 403, {"rival": self.rival, "athlete": self.athlete}, json=present)
        self._all("post", "/api/coach/remediate/mark-present", 200, {"coach": self.coach}, json=present)

    def test_people(self):
        url = f"/api/users/{self.ada['id']}"
        self._all("put", url, 403, {"athlete": self.athlete}, json={"role": "admin"})
        self._all("put", url, 403, {"athlete": self.athlete}, json={"calendar_id": self.bea["calendar_id"]})
        self._all("put", url, 403, {"rival": self.rival}, json={"email": "taken@example.com"})
        self._all("put", f"/api/users/{self.bea['id']}", 403, {"athlete": self.athlete}, json={"email": "taken@example.com"})
        self._all("post", "/api/users", 403, {"athlete": self.athlete}, json={"name": "X", "email": f"x.{self.stamp}@example.com"})
        self._all("post", "/api/users", 403, {"coach": self.coach}, json={"name": "X", "email": f"x.{self.stamp}@example.com", "role": "admin"})
        self._all("put", url, 200, {"athlete": self.athlete}, json={"load_unit": "lbs"})
        self._all("put", url, 200, {"coach": self.coach}, json={"name": "Ada B", "calendar_id": self.ada["calendar_id"]})

    def test_teams_and_records(self):
        team = f"/api/groups/{self.team}"
        out = {"rival": self.rival, "athlete": self.athlete}
        self._all("get", team, 403, out)
        self._all("put", team, 403, out, json={"name": "Mine"})
        self._all("post", team + "/members/batch", 403, out, json={"user_ids": [self.bea["id"]]})
        self._all("post", f"/api/groups/{self.rival_team}/members/{self.ada['id']}", 403, {"rival": self.rival})
        self._all("put", team, 200, {"coach": self.coach}, json={"name": "Renamed"})

        lift = self.client.get("/api/exercises", headers=self.coach).json()[0]["id"]
        body = {"exercise_id": lift, "weight": 100, "user_id": self.ada["id"]}
        self._all("post", "/api/records", 403, {"rival": self.rival}, json=body)
        record = self.client.post("/api/records", json=body, headers=self.coach).json()["id"]
        self._all("put", f"/api/records/{record}", 403, {"rival": self.rival}, json={"weight": 1})
        self._all("delete", f"/api/records/{record}", 403, {"rival": self.rival})
        self._all("get", f"/api/records?user_id={self.ada['id']}", 403, {"rival": self.rival})
        self._all("delete", f"/api/records/{record}", 200, {"athlete": self.athlete})


class ExistingCoachTests(_Base):
    """Someone who already has an account is made a coach: they are told, and so is the admin."""

    def _add(self, auth, email, email_works=True):
        sent, patch = self._capture()
        if not email_works:  # the real sender, with email not set up on the server
            patch = mock.patch.multiple(settings, RESEND_API_KEY="", NOTIFY_FROM_EMAIL="")
        with mock.patch.multiple(settings, **r14.EMAIL_ON), patch:
            made = self.client.post("/api/gym/coaches", json={"name": "Pat", "email": email}, headers=auth)
        self.assertEqual(made.status_code, 201, made.text)
        return made.json(), sent

    def test_an_athlete_made_a_coach_gets_an_email(self):
        auth, team = self._gym_coach("One")
        athlete, _ = self._athlete(auth, team)
        email = athlete["user"]["email"]

        made, sent = self._add(auth, email)
        self.assertIsNone(made["temporary_password"])
        self.assertEqual(made["invite_status"], "sent")
        self.assertIn("already had an account", made["invite_message"])
        self.assertIn(email, made["invite_message"])
        self.assertEqual([m["to"] for m in sent], [email])
        self.assertIn("coach", sent[0]["subject"])
        self.assertIn("made you a coach", sent[0]["text"])
        self.assertIn(r14.EMAIL_ON["APP_URL"], sent[0]["text"])
        self.assertNotIn("emporary password", sent[0]["text"])

        # Adding them again changes nothing and sends nothing.
        again, sent = self._add(auth, email)
        self.assertEqual(again["invite_status"], "already_coach")
        self.assertIn("already a coach", again["invite_message"])
        self.assertEqual(sent, [])

    def test_the_admin_is_told_when_no_email_could_go(self):
        auth, team = self._gym_coach("One")
        athlete, _ = self._athlete(auth, team)
        made, sent = self._add(auth, athlete["user"]["email"], email_works=False)
        self.assertEqual(made["invite_status"], "not_sent")
        self.assertIn("please let them know", made["invite_message"])

    def test_a_new_coach_still_gets_a_password(self):
        auth, _ = self._gym_coach("One")
        made, sent = self._add(auth, f"new.coach.{self.stamp}@example.com")
        self.assertTrue(made["temporary_password"])
        self.assertEqual(len(sent), 1)
        self.assertIn("emporary password", sent[0]["text"])


class RecurringTests(_Base):

    def setUp(self):
        super().setUp()
        self.coach, self.team = self._gym_coach("Rec")
        person, _ = self._athlete(self.coach, self.team, "Ada")
        self.ada = person["user"]
        self.athlete = self._auth(crud.create_access_token(self.ada["id"], "athlete"))
        self.calendar = self.ada["calendar_id"]
        self.form = self._form(self.coach, f"Check-in {self.stamp}", [self._question(self.coach)])
        self.today = datetime.now(timezone.utc).date()
        self.lift = next(e for e in self.client.get("/api/exercises", headers=self.coach).json() if e["category"] == "Strength" or "question" not in e["category"].lower())

    def _on(self, days):
        return (self.today + timedelta(days=days)).isoformat()

    def _repeat(self, status=201, auth=None, **body):
        body = {"exercise_id": self.form["id"], "frequency": "daily", "start_date": self._on(0), "end_date": self._on(9), **body}
        res = self.client.post(f"/api/calendars/{self.calendar}/recurring", json=body, headers=auth or self.coach)
        self.assertEqual(res.status_code, status, res.text)
        return res.json()

    def _days(self):
        """{day offset: [exercise names in order]}"""
        rows = self.client.get(f"/api/calendar/schedule?calendar_id={self.calendar}", headers=self.coach).json()
        return {
            (datetime.strptime(r["scheduled_date"], "%Y-%m-%d").date() - self.today).days:
            [e["exercise"]["name"] for e in sorted(r["workout"]["exercises"], key=lambda e: e["order_index"])] for r in rows
        }

    def _calendar_row(self):
        return next(c for c in self.client.get("/api/calendars", headers=self.coach).json() if c["id"] == self.calendar)

    def _train(self, offset, workout=None):
        rows = [{"exercise_id": self.lift["id"]}]
        if workout:
            res = self.client.put(f"/api/workouts/{workout}", json={"exercises": rows}, headers=self.coach)
        else:
            res = self.client.post("/api/workouts", json={"title": "Lift", "exercises": rows}, headers=self.coach)
            self.client.post("/api/assignments", json={"workout_id": res.json()["id"], "calendar_id": self.calendar, "scheduled_date": self._on(offset)}, headers=self.coach)
        return res.json()

    def test_every_day_includes_rest_days_and_they_are_not_workouts(self):
        self._train(2)
        self.assertEqual(self._repeat()["days"], 10)
        form, lift = self.form["name"], self.lift["name"]
        self.assertEqual(self._days(), {n: [form, lift] if n == 2 else [form] for n in range(10)})
        calendar = self._calendar_row()
        self.assertEqual(calendar["programmed_days"], 1, "a questionnaire on a rest day is not a programmed workout")
        self.assertEqual([r["name"] for r in calendar["recurring"]], [form])
        report = lambda n: self.client.get(f"/api/coach/compliance?date={self._on(n)}", headers=self.coach).json()["total_athletes"]
        self.assertEqual((report(1), report(2)), (0, 1), "nor a missed one")
        kpis = self.client.get("/api/gym/activity", headers=self.coach).json()["kpis"]
        self.assertEqual(kpis["programmed_days"], 1)
        self._repeat(status=400)  # already repeating in those dates

    def test_every_workout_day_follows_the_programming(self):
        first = self._train(1)
        self._repeat(frequency="workouts", placement="end")
        form, lift = self.form["name"], self.lift["name"]
        self.assertEqual(self._days(), {1: [lift, form]})
        self._train(3)
        self.assertEqual(self._days(), {1: [lift, form], 3: [lift, form]}, "a workout programmed later has it")
        self._train(12)
        self.assertEqual(self._days()[12], [lift], "not past the end date")
        self._train(1, first["id"])
        self.assertEqual(self._days()[1], [lift], "a coach can take it off one day")
        rest = self.client.post("/api/workouts", json={"title": "Rest", "exercises": []}, headers=self.coach).json()
        self.client.post("/api/assignments", json={"workout_id": rest["id"], "calendar_id": self.calendar, "scheduled_date": self._on(5)}, headers=self.coach)
        self.assertEqual(self._days()[5], [])
        self._train(5, rest["id"])
        self.assertEqual(self._days()[5], [lift, form], "a rest day turned into a workout has it")

    def test_weekly(self):
        day = self.today + timedelta(days=2)
        self._repeat(frequency="weekly", weekday=day.isoweekday() % 7, end_date=self._on(16))
        self.assertEqual(sorted(self._days()), [2, 9, 16])

    def test_stopping_or_changing_keeps_what_was_answered(self):
        self._train(2)
        rule = self._repeat()
        url = f"/api/sessions/active/{self.client.get('/api/my/schedule', headers=self.athlete).json()[0]['workout_id']}"
        session = self.client.get(url, headers=self.athlete).json()
        row = session["set_logs"][0]["workout_exercise_id"] if session["set_logs"] else None
        if row is None:
            db = SessionLocal()
            row = db.query(WorkoutExercise).filter_by(workout_id=session["workout_id"]).one().id
            db.close()
        answer = json.dumps({"athlete": {f"q{self.form['questions'][0]['id']}": "7"}})
        saved = self.client.post(f"/api/sessions/{session['id']}/sets", params=dict(workout_exercise_id=row, set_number=1, completed=True, details=answer), headers=self.athlete)
        self.assertEqual(saved.status_code, 200, saved.text)
        # Opening a day without answering does not pin it there.
        tomorrow = self.client.get("/api/my/schedule", headers=self.athlete).json()[1]["workout_id"]
        self.client.get(f"/api/sessions/active/{tomorrow}", headers=self.athlete)

        body = {"exercise_id": self.form["id"], "frequency": "daily", "start_date": self._on(0), "end_date": self._on(3)}
        changed = self.client.put(f"/api/recurring/{rule['id']}", json=body, headers=self.coach)
        self.assertEqual(changed.status_code, 200, changed.text)
        self.assertEqual(sorted(self._days()), [0, 1, 2, 3])
        bad = self.client.put(f"/api/recurring/{rule['id']}", json={**body, "end_date": "2020-01-01"}, headers=self.coach)
        self.assertEqual(bad.status_code, 400)
        self.assertEqual(sorted(self._days()), [0, 1, 2, 3], "a change that is refused changes nothing")

        stopped = self.client.delete(f"/api/recurring/{rule['id']}", headers=self.coach)
        self.assertEqual(stopped.json(), {"days": 3})
        self.assertEqual(self._days(), {0: [self.form["name"]], 2: [self.lift["name"]]})
        self.assertEqual(self._calendar_row()["recurring"], [])

    def test_one_placed_by_hand_is_left_alone(self):
        made = self.client.post("/api/workouts", json={"title": "Mine", "exercises": [{"exercise_id": self.form["id"]}]}, headers=self.coach).json()
        self.client.post("/api/assignments", json={"workout_id": made["id"], "calendar_id": self.calendar, "scheduled_date": self._on(1)}, headers=self.coach)
        rule = self._repeat(end_date=self._on(2))
        self.assertEqual(rule["days"], 2, "it is not asked twice on one day")
        # The app saves a day by sending its rows back with their ids. They stay the repeat's.
        day = self.client.get(f"/api/calendar/schedule?calendar_id={self.calendar}", headers=self.coach).json()[2]["workout"]
        rows = [{"id": e["id"], "exercise_id": e["exercise_id"]} for e in day["exercises"]]
        self.client.put(f"/api/workouts/{day['id']}", json={"title": day["title"], "exercises": rows}, headers=self.coach)
        self.client.delete(f"/api/recurring/{rule['id']}", headers=self.coach)
        self.assertEqual(self._days(), {1: [self.form["name"]]})

    def test_what_is_refused(self):
        rival, _ = self._gym_coach("Rival")
        self._repeat(status=403, auth=rival)
        self._repeat(status=403, auth=self.athlete)
        self._repeat(status=422, end_date=None)
        self._repeat(status=400, end_date="")
        self._repeat(status=400, end_date=self._on(-1))
        self._repeat(status=400, end_date=self._on(400))
        self._repeat(status=400, frequency="weekly")
        self._repeat(status=400, exercise_id=self.lift["id"])
        self.assertEqual(self._days(), {})
        rule = self._repeat()
        self.assertEqual(self.client.delete(f"/api/recurring/{rule['id']}", headers=rival).status_code, 403)
        self.assertEqual(self.client.delete(f"/api/calendars/{self.calendar}", headers=self.coach).status_code, 200)
        self.assertEqual(self.client.delete(f"/api/recurring/{rule['id']}", headers=self.coach).status_code, 404)


class SplitByGymTests(unittest.TestCase):
    """Questionnaires every gym shared are split once, with nobody's answers or choices lost."""

    def setUp(self):
        self.db = SessionLocal()
        self.addCleanup(self.db.close)
        db = self.db
        tag = self.tag = crud.secrets.token_hex(5)
        self.gyms = [Gym(name=f"G{i} {tag}") for i in range(3)]
        db.add_all(self.gyms)
        db.flush()
        self.coaches = [User(name=f"C{i}", email=f"c{i}.{tag}@example.com", role="coach", is_coach=True, gym_id=gym.id) for i, gym in enumerate(self.gyms)]
        db.add_all(self.coaches)
        db.flush()
        self.sleep = Question(text=f"Sleep {tag}", answer_type="scale")
        self.mood = Question(text=f"Mood {tag}", answer_type="text", created_by=self.coaches[0].id)
        self.form = Exercise(name=f"Daily {tag}", category="Questionnaire", created_by=self.coaches[0].id)
        self.unused = Exercise(name=f"Unused {tag}", category="Questionnaire")
        db.add_all([self.sleep, self.mood, self.form, self.unused])
        db.flush()
        for form in (self.form, self.unused):
            db.add_all([QuestionnaireItem(exercise_id=form.id, question_id=q.id, order_index=i) for i, q in enumerate((self.sleep, self.mood))])
        # Gym 1 uses it most, so it keeps the original. Gym 0 wrote it. Gym 2 never touched it.
        self.days = {gym: [self._day(gym, n) for n in range(uses)] for gym, uses in ((0, 1), (1, 2))}
        for coach in self.coaches[:2]:
            db.add(NotificationSetting(user_id=coach.id, prefs=json.dumps({
                "flags": {str(self.sleep.id): {"op": "lte", "value": "3"}},
                "questionnaire": {"modes": {str(self.form.id): "flagged"}, "questionnaire_ids": [self.form.id]},
            })))
        db.commit()

    def _day(self, gym, n):
        # One day has no gym of its own, as older days do. It counts as its coach's.
        workout = Workout(title="Day", gym_id=None if n else self.gyms[gym].id, created_by_coach_id=self.coaches[gym].id)
        self.db.add(workout)
        self.db.flush()
        row = WorkoutExercise(workout_id=workout.id, exercise_id=self.form.id)
        session = WorkoutSession(workout_id=workout.id, user_id=self.coaches[gym].id)
        self.db.add_all([row, session])
        self.db.flush()
        log = SetLog(session_id=session.id, workout_exercise_id=row.id, set_number=1, completed=True, details=json.dumps(
            {"athlete": {f"q{self.sleep.id}": str(gym + 4), f"q{self.mood.id}": "ok"}}))
        self.db.add(log)
        self.db.flush()
        return row.id, log.id

    def _forms(self, gym, name):
        return self.db.query(Exercise).filter(Exercise.gym_id == self.gyms[gym].id, Exercise.name == f"{name} {self.tag}").all()

    def test_each_gym_keeps_its_days_answers_and_choices(self):
        original = self.form.id
        questionnaires.assign_to_gyms(self.db)
        self.assertEqual([len(self._forms(gym, "Daily")) for gym in range(3)], [1, 1, 0])
        self.assertEqual([len(self._forms(gym, "Unused")) for gym in range(3)], [1, 1, 1], "nobody's, so every gym keeps it")
        self.assertEqual(self._forms(1, "Daily")[0].id, original)
        self.assertEqual(self._forms(0, "Daily")[0].created_by, self.coaches[0].id)
        self.assertIsNone(self._forms(1, "Daily")[0].gym_id and self.db.query(Exercise).filter(Exercise.gym_id.is_(None), Exercise.category == "Questionnaire").first())

        for gym in (0, 1):
            form = self._forms(gym, "Daily")[0]
            self.assertEqual([q.text for q in form.questions], [f"Sleep {self.tag}", f"Mood {self.tag}"])
            self.assertEqual({q.gym_id for q in form.questions}, {self.gyms[gym].id})
            for row_id, log_id in self.days[gym]:
                self.assertEqual(self.db.get(WorkoutExercise, row_id).exercise_id, form.id)
                answers = json.loads(self.db.get(SetLog, log_id).details)["athlete"]
                self.assertEqual([answers[f"q{q.id}"] for q in form.questions], [str(gym + 4), "ok"])
            prefs = json.loads(self.db.query(NotificationSetting).filter_by(user_id=self.coaches[gym].id).one().prefs)
            self.assertEqual(prefs["flags"], {str(form.questions[0].id): {"op": "lte", "value": "3"}})
            self.assertEqual(prefs["questionnaire"], {"modes": {str(form.id): "flagged"}, "questionnaire_ids": [form.id]})

        self.assertEqual(questionnaires.assign_to_gyms(self.db), 0, "once is enough")

    def test_a_failure_changes_nothing(self):
        with mock.patch.object(questionnaires._Split, "move_choices", side_effect=RuntimeError("stop")):
            with self.assertRaises(RuntimeError):
                questionnaires.assign_to_gyms(self.db)
        self.db.expire_all()
        self.assertIsNone(self.db.get(Exercise, self.form.id).gym_id)
        self.assertEqual(self.db.query(Exercise).filter(Exercise.name == f"Daily {self.tag}").count(), 1)
        questionnaires.assign_to_gyms(self.db)


class OldDatabaseTests(unittest.TestCase):

    def test_a_database_from_before_this_starts_and_takes_a_name_twice(self):
        """The old unique index on the name is dropped, or a second gym could not have its own copy."""
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        script = """
import sqlite3, sys
db = sqlite3.connect(sys.argv[1])
db.executescript('''
CREATE TABLE exercises (id INTEGER PRIMARY KEY, name VARCHAR(255) NOT NULL, category VARCHAR(100), default_notes TEXT, video_url VARCHAR(500), created_at DATETIME);
CREATE UNIQUE INDEX ix_exercises_name ON exercises (name);
CREATE TABLE questions (id INTEGER PRIMARY KEY, text TEXT NOT NULL, answer_type VARCHAR(16) NOT NULL, created_by INTEGER, created_at DATETIME);
CREATE TABLE questionnaire_items (id INTEGER PRIMARY KEY, exercise_id INTEGER NOT NULL, question_id INTEGER NOT NULL, order_index INTEGER NOT NULL);
CREATE TABLE gyms (id INTEGER PRIMARY KEY, name VARCHAR(255) NOT NULL, created_at DATETIME);
INSERT INTO gyms (id, name) VALUES (1, 'A'), (2, 'B');
INSERT INTO exercises (id, name, category) VALUES (1, 'Daily', 'Questionnaire'), (2, 'Squat', 'Strength');
INSERT INTO questions (id, text, answer_type) VALUES (1, 'Sleep?', 'scale');
INSERT INTO questionnaire_items VALUES (1, 1, 1, 0);
''')
db.commit(); db.close()
from fastapi.testclient import TestClient
from app.main import app
for _ in range(2):
    with TestClient(app):
        pass
db = sqlite3.connect(sys.argv[1])
assert db.execute("SELECT gym_id FROM exercises WHERE name = 'Daily' ORDER BY gym_id").fetchall()[:2] == [(1,), (2,)]
assert not db.execute("SELECT 1 FROM exercises WHERE name = 'Daily' AND gym_id IS NULL").fetchall()
assert not db.execute("SELECT 1 FROM exercises GROUP BY gym_id, name HAVING COUNT(*) > 1").fetchall()
assert db.execute("SELECT gym_id, scale_min, scale_max, required FROM questions WHERE text = 'Sleep?' ORDER BY gym_id").fetchall()[:2] == [(1, 1, 10, 1), (2, 1, 10, 1)]
try:
    db.execute("INSERT INTO exercises (name) VALUES ('Squat')")
except sqlite3.IntegrityError:
    print("ok")
"""
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, "old.db")
            env = dict(os.environ, DATABASE_URL=f"sqlite:///{path}", SUPABASE_URL="", PYTHONPATH=root)
            result = subprocess.run([sys.executable, "-W", "ignore", "-c", script, path], cwd=root, env=env, capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("ok", result.stdout)


del _Base  # unittest would collect the shared helpers as a test case of their own

if __name__ == "__main__":
    unittest.main()
