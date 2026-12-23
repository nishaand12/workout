"""Round 11: exercise history and notes, the note thread, the shared journal, three boxes for
phases and weeks, and notifications."""
import json
import os
import tempfile
import unittest
import uuid
from unittest import mock

_db = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_db.close()
os.environ["DATABASE_URL"] = f"sqlite:///{_db.name}"
os.environ["SEED_DATA_PATH"] = "/tmp/wourkout-no-seed.json"

from fastapi.testclient import TestClient  # noqa: E402

from app import notify  # noqa: E402
from app.config import settings  # noqa: E402
from app.database import Base, SessionLocal, engine  # noqa: E402
from app.models import User  # noqa: E402
from app.main import app  # noqa: E402


class Round11Tests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        Base.metadata.create_all(bind=engine)
        cls.client = TestClient(app)

    def setUp(self):
        self.stamp = uuid.uuid4().hex[:10]

    def _auth(self, token):
        return {"Authorization": f"Bearer {token}"}

    def _gym_coach(self, label="Coach"):
        reg = self.client.post("/api/auth/register", json={
            "name": f"{label} {self.stamp}",
            "email": f"{label.lower()}.{self.stamp}@example.com",
            "username": f"{label.lower()}_{self.stamp}",
            "password": "Password123!",
            "role": "coach",
        })
        self.assertEqual(reg.status_code, 201, reg.text)
        auth = self._auth(reg.json()["access_token"])
        self.assertEqual(self.client.post("/api/gyms", json={"name": f"Gym {self.stamp}"}, headers=auth).status_code, 201)
        team = self.client.post("/api/groups", json={"name": f"Team {self.stamp}"}, headers=auth)
        self.assertEqual(team.status_code, 201, team.text)
        return auth, team.json()["id"]

    def _athletes(self, auth, team_id, names):
        res = self.client.post("/api/gym/athletes/bulk", json={
            "team_id": team_id, "athletes": [{"name": n} for n in names],
        }, headers=auth)
        self.assertEqual(res.status_code, 201, res.text)
        return res.json()["users"]

    def _login(self, row):
        res = self.client.post("/api/auth/login", json={
            "email_or_username": row["user"]["email"], "password": row["temporary_password"],
        })
        self.assertEqual(res.status_code, 200, res.text)
        return self._auth(res.json()["access_token"])

    def _exercise(self, auth, name, category="Strength"):
        res = self.client.post("/api/exercises", json={"name": f"{name} {self.stamp}", "category": category}, headers=auth)
        self.assertEqual(res.status_code, 201, res.text)
        return res.json()["id"]

    def _workout(self, auth, title, day, exercise_ids, sets=3):
        res = self.client.post("/api/workouts", json={
            "title": title, "program_name": "wourkout", "calendar_date": day, "scheduled_date": day,
            "exercises": [
                {"exercise_id": eid, "prescribed_sets": sets, "target_reps": "5", "target_weight": ""}
                for eid in exercise_ids
            ],
        }, headers=auth)
        self.assertEqual(res.status_code, 201, res.text)
        return res.json()

    def _calendar_with(self, auth, athlete_ids, name="Fall block"):
        made = self.client.post("/api/calendars", json={"name": name}, headers=auth)
        self.assertEqual(made.status_code, 201, made.text)
        calendar_id = made.json()["id"]
        put = self.client.put(f"/api/calendars/{calendar_id}", json={"athlete_ids": athlete_ids}, headers=auth)
        self.assertEqual(put.status_code, 200, put.text)
        return calendar_id

    def _assign(self, auth, workout, calendar_id, day):
        res = self.client.post("/api/assignments", json={
            "workout_id": workout["id"], "calendar_id": calendar_id, "scheduled_date": day,
        }, headers=auth)
        self.assertEqual(res.status_code, 201, res.text)

    def _session(self, athlete_auth, workout):
        res = self.client.get(f"/api/sessions/active/{workout['id']}", headers=athlete_auth)
        self.assertEqual(res.status_code, 200, res.text)
        return res.json()

    def _log(self, athlete_auth, session, row_id, n, weight, reps=5, details=None, completed=True):
        params = {
            "workout_exercise_id": row_id, "set_number": n, "weight": weight, "reps": reps,
            "completed": "true" if completed else "false",
        }
        if details is not None:
            params["details"] = details
        res = self.client.post(f"/api/sessions/{session['id']}/sets", params=params, headers=athlete_auth)
        self.assertEqual(res.status_code, 200, res.text)
        return res.json()

    def _setup(self, days=("2026-11-02", "2026-11-09")):
        """A coach, two athletes on the coach's calendar, and one squat day per date."""
        auth, team_id = self._gym_coach()
        rows = self._athletes(auth, team_id, ["Ana Diaz", "Ben Fox"])
        ana, ben = (r["user"]["id"] for r in rows)
        calendar_id = self._calendar_with(auth, [ana, ben])
        squat = self._exercise(auth, "Squat")
        workouts = []
        for day in days:
            workout = self._workout(auth, f"Legs {day}", day, [squat])
            self._assign(auth, workout, calendar_id, day)
            workouts.append(workout)
        return {
            "auth": auth, "team_id": team_id, "ana": ana, "ben": ben, "calendar_id": calendar_id,
            "squat": squat, "workouts": workouts, "ana_auth": self._login(rows[0]), "ben_auth": self._login(rows[1]),
        }

    # ---- three boxes ---------------------------------------------------------------------

    def test_phase_has_goals_schedule_and_notes_and_a_week_has_one_box(self):
        auth, team_id = self._gym_coach()
        rows = self._athletes(auth, team_id, ["Ana Diaz"])
        calendar_id = self._calendar_with(auth, [rows[0]["user"]["id"]])
        week = {"calendar_id": calendar_id, "week_start": "2026-11-01"}

        saved = self.client.put("/api/calendar/week-notes", json=dict(week, body="Deload"), headers=auth)
        self.assertEqual(saved.status_code, 200, saved.text)
        self.assertEqual(saved.json(), {"week_start": "2026-11-01", "goals": "", "schedule": "", "body": "Deload"})

        # A page opened while a week still had goals and schedule boxes sends them: the text is
        # kept, as part of the week's one notes box.
        older = self.client.put("/api/calendar/week-notes", json=dict(week, goals="Hit depth", schedule="Mon / Wed / Fri", body="Deload"), headers=auth)
        self.assertEqual(older.json(), {
            "week_start": "2026-11-01", "goals": "", "schedule": "",
            "body": "Goals:\nHit depth\n\nSchedule:\nMon / Wed / Fri\n\nDeload",
        })
        listed = self.client.get(f"/api/calendar/week-notes?calendar_id={calendar_id}", headers=auth).json()
        self.assertEqual(listed, [older.json()])
        # Saving the box again does not repeat that text, and emptying it removes the note.
        again = self.client.put("/api/calendar/week-notes", json=dict(week, body="Deload week"), headers=auth)
        self.assertEqual(again.json()["body"], "Deload week")
        self.client.put("/api/calendar/week-notes", json=dict(week, body=""), headers=auth)
        self.assertEqual(self.client.get(f"/api/calendar/week-notes?calendar_id={calendar_id}", headers=auth).json(), [])

        phase = self.client.post("/api/calendar/phases", json={
            "calendar_id": calendar_id, "name": "Strength", "start_date": "2026-11-01", "end_date": "2026-11-28",
            "goals": "Add 10 kg", "schedule": "4 days a week", "notes": "Watch knees",
        }, headers=auth)
        self.assertEqual(phase.status_code, 201, phase.text)
        self.assertEqual((phase.json()["goals"], phase.json()["schedule"], phase.json()["notes"]), ("Add 10 kg", "4 days a week", "Watch knees"))
        changed = self.client.put(f"/api/calendar/phases/{phase.json()['id']}", json={
            "calendar_id": calendar_id, "name": "Strength", "start_date": "2026-11-01", "end_date": "2026-11-28",
            "goals": "Add 15 kg", "schedule": "", "notes": "Watch knees",
        }, headers=auth)
        self.assertEqual((changed.json()["goals"], changed.json()["schedule"]), ("Add 15 kg", ""))

    # ---- exercise history and notes ------------------------------------------------------

    def test_history_lists_each_day_with_its_sets_and_note(self):
        ctx = self._setup()
        first, second = ctx["workouts"]
        row1, row2 = first["exercises"][0]["id"], second["exercises"][0]["id"]

        s1 = self._session(ctx["ana_auth"], first)
        self._log(ctx["ana_auth"], s1, row1, 1, 100)
        self._log(ctx["ana_auth"], s1, row1, 2, 105, reps=4)
        noted = self.client.put(f"/api/sessions/{s1['id']}/exercise-notes", json={"workout_exercise_id": row1, "body": "  Left knee caved on set 2  "}, headers=ctx["ana_auth"])
        self.assertEqual(noted.status_code, 200, noted.text)
        self.assertEqual(noted.json(), {"workout_exercise_id": row1, "body": "Left knee caved on set 2"})

        s2 = self._session(ctx["ana_auth"], second)
        self._log(ctx["ana_auth"], s2, row2, 1, 110)

        history = self.client.get(f"/api/exercise-history?exercise_id={ctx['squat']}", headers=ctx["ana_auth"])
        self.assertEqual(history.status_code, 200, history.text)
        body = history.json()
        self.assertEqual([e["date"] for e in body["entries"]], ["2026-11-09", "2026-11-02"])
        older = body["entries"][1]
        self.assertEqual([(s["set_number"], s["weight"], s["reps"]) for s in older["sets"]], [(1, 100, 5), (2, 105, 4)])
        self.assertEqual(older["note"], "Left knee caved on set 2")
        self.assertEqual(body["entries"][0]["note"], "")

        # The session carries the day's notes back, so the box shows what was written.
        again = self._session(ctx["ana_auth"], first)
        self.assertEqual(again["exercise_notes"], [{"workout_exercise_id": row1, "body": "Left knee caved on set 2"}])

        # The coach reads the same history. Another athlete does not.
        for_coach = self.client.get(f"/api/exercise-history?exercise_id={ctx['squat']}&user_id={ctx['ana']}", headers=ctx["auth"])
        self.assertEqual(len(for_coach.json()["entries"]), 2)
        self.assertEqual(self.client.get(f"/api/exercise-history?exercise_id={ctx['squat']}&user_id={ctx['ana']}", headers=ctx["ben_auth"]).status_code, 403)
        self.assertEqual(self.client.get(f"/api/exercise-history?exercise_id={ctx['squat']}", headers=ctx["ben_auth"]).json()["entries"], [])
        # Nobody writes a note on someone else's session.
        denied = self.client.put(f"/api/sessions/{s1['id']}/exercise-notes", json={"workout_exercise_id": row1, "body": "hi"}, headers=ctx["ben_auth"])
        self.assertEqual(denied.status_code, 403)

        # Clearing the text removes the note.
        self.client.put(f"/api/sessions/{s1['id']}/exercise-notes", json={"workout_exercise_id": row1, "body": " "}, headers=ctx["ana_auth"])
        cleared = self.client.get(f"/api/exercise-history?exercise_id={ctx['squat']}", headers=ctx["ana_auth"]).json()
        self.assertEqual(cleared["entries"][1]["note"], "")

    # ---- thread and feed -----------------------------------------------------------------

    def test_note_to_coach_is_a_thread_the_coach_replies_in(self):
        ctx = self._setup(days=("2026-11-02",))
        workout = ctx["workouts"][0]
        sent = self.client.post("/api/my/note", json={"workout_id": workout["id"], "note": "Felt heavy"}, headers=ctx["ana_auth"])
        self.assertEqual(sent.status_code, 200, sent.text)
        self.assertEqual(sent.json()["athlete_note"], "Felt heavy")

        feed = self.client.get(f"/api/notes/feed?calendar_id={ctx['calendar_id']}", headers=ctx["auth"]).json()
        self.assertEqual([(i["kind"], i["user_id"], i["body"]) for i in feed], [("workout", ctx["ana"], "Felt heavy")])
        session_id = feed[0]["session_id"]

        replied = self.client.post(f"/api/sessions/{session_id}/messages", json={"body": "Drop 5 kg next week"}, headers=ctx["auth"])
        self.assertEqual(replied.status_code, 200, replied.text)
        self.assertEqual([(m["from_athlete"], m["body"]) for m in replied.json()["messages"]], [(True, "Felt heavy"), (False, "Drop 5 kg next week")])

        # The athlete sees the reply, and answers in the same thread.
        mine = self.client.get("/api/notes/feed?mine=true", headers=ctx["ana_auth"]).json()
        self.assertEqual([m["body"] for m in mine[0]["messages"]], ["Felt heavy", "Drop 5 kg next week"])
        self.assertEqual([m["mine"] for m in mine[0]["messages"]], [True, False])
        self.client.post("/api/my/note", json={"workout_id": workout["id"], "note": "Will do"}, headers=ctx["ana_auth"])
        thread = self.client.get(f"/api/notes/feed?user_id={ctx['ana']}", headers=ctx["auth"]).json()[0]["messages"]
        self.assertEqual([m["body"] for m in thread], ["Felt heavy", "Drop 5 kg next week", "Will do"])

        # Ben is on the calendar but is not in Ana's thread, and cannot write in it.
        self.assertEqual(self.client.get("/api/notes/feed?mine=true", headers=ctx["ben_auth"]).json(), [])
        self.assertEqual(self.client.post(f"/api/sessions/{session_id}/messages", json={"body": "hi"}, headers=ctx["ben_auth"]).status_code, 403)
        self.assertEqual(self.client.post(f"/api/sessions/{session_id}/messages", json={"body": "  "}, headers=ctx["auth"]).status_code, 400)

        # The athlete is told about the reply, in the app.
        told = self.client.get("/api/notifications", headers=ctx["ana_auth"]).json()
        self.assertEqual([(n["kind"], n["body"]) for n in told["items"]], [("reply", "Drop 5 kg next week")])

    def test_feed_shows_exercise_notes_and_shared_journal_entries(self):
        ctx = self._setup(days=("2026-11-02",))
        workout = ctx["workouts"][0]
        row = workout["exercises"][0]["id"]
        session = self._session(ctx["ana_auth"], workout)
        self.client.put(f"/api/sessions/{session['id']}/exercise-notes", json={"workout_exercise_id": row, "body": "Grip slipped"}, headers=ctx["ana_auth"])
        old = self.client.post("/api/gym/items", json={"kind": "journal", "body": {"title": "Old", "body": "Written before sharing"}}, headers=ctx["ana_auth"])
        self.assertEqual(old.status_code, 201, old.text)
        new = self.client.post("/api/gym/items", json={"kind": "journal", "body": {"title": "Sleep", "body": "Five hours", "shared": True}}, headers=ctx["ana_auth"])
        self.assertEqual(new.status_code, 201, new.text)

        coach_feed = self.client.get("/api/notes/feed", headers=ctx["auth"]).json()
        seen = {(i["kind"], i.get("title") or i.get("exercise_name") or "") for i in coach_feed}
        self.assertIn(("journal", "Sleep"), seen)
        # An entry from before the journal was shared reads the same as a new one.
        self.assertIn(("journal", "Old"), seen)
        self.assertTrue(any(i["kind"] == "exercise" and i["body"] == "Grip slipped" for i in coach_feed))

        own = self.client.get("/api/notes/feed?mine=true", headers=ctx["ana_auth"]).json()
        self.assertEqual(sorted(i["title"] for i in own if i["kind"] == "journal"), ["Old", "Sleep"])
        self.assertEqual({i["title"]: i["shared"] for i in own if i["kind"] == "journal"}, {"Old": True, "Sleep": True})
        # A coach's own journal stays theirs, and writing in it tells nobody.
        before = self.client.get("/api/notifications", headers=ctx["auth"]).json()["items"]
        mine = self.client.post("/api/gym/items", json={"kind": "journal", "body": {"title": "Plan", "body": "Coach only"}}, headers=ctx["auth"])
        self.assertEqual(mine.status_code, 201, mine.text)
        kept = self.client.get("/api/notes/feed?mine=true", headers=ctx["auth"]).json()
        self.assertEqual({i["title"]: i["shared"] for i in kept if i["kind"] == "journal"}, {"Plan": False})
        self.assertEqual(len(self.client.get("/api/notifications", headers=ctx["auth"]).json()["items"]), len(before))
        # Another coach's gym sees none of it.
        self.stamp = uuid.uuid4().hex[:10]
        other_auth, _ = self._gym_coach("Other")
        self.assertEqual(self.client.get("/api/notes/feed", headers=other_auth).json(), [])
        self.assertEqual(self.client.get(f"/api/notes/feed?user_id={ctx['ana']}", headers=other_auth).status_code, 403)

    def test_a_coach_who_also_trains_sees_their_own_notes_on_the_notes_page(self):
        # Their own feedback notifies them as the coach, and the notification opens this page.
        ctx = self._setup(days=("2026-11-02",))
        workout = ctx["workouts"][0]
        row = workout["exercises"][0]["id"]
        me = self.client.get("/api/auth/me", headers=ctx["auth"]).json()
        self.assertEqual(self.client.get("/api/notes/feed", headers=ctx["auth"]).json(), [])
        with SessionLocal() as db:
            db.query(User).filter(User.id == me["id"]).update({"is_athlete": True})
            db.commit()
        session = self.client.get(f"/api/sessions/active/{workout['id']}?user_id={me['id']}", headers=ctx["auth"]).json()
        sent = self.client.post(f"/api/sessions/{session['id']}/messages", json={"body": "Is there a progression for this?", "workout_exercise_id": row}, headers=ctx["auth"])
        self.assertEqual(sent.status_code, 200, sent.text)
        feed = self.client.get("/api/notes/feed", headers=ctx["auth"]).json()
        self.assertEqual([(i["kind"], i["user_id"], i["body"]) for i in feed], [("feedback", me["id"], "Is there a progression for this?")])
        # Their athletes' notes are still there beside their own.
        theirs = self._session(ctx["ana_auth"], workout)
        self.client.put(f"/api/sessions/{theirs['id']}/exercise-notes", json={"workout_exercise_id": row, "body": "Grip slipped"}, headers=ctx["ana_auth"])
        both = self.client.get("/api/notes/feed", headers=ctx["auth"]).json()
        self.assertEqual(sorted(i["user_id"] for i in both), sorted([me["id"], ctx["ana"]]))

    # ---- notifications -------------------------------------------------------------------

    def _told(self, auth):
        return self.client.get("/api/notifications", headers=auth).json()

    def test_notes_tell_the_calendar_owner_and_email_when_set_up(self):
        ctx = self._setup(days=("2026-11-02",))
        workout = ctx["workouts"][0]
        row = workout["exercises"][0]["id"]
        sent = []
        prefs = self.client.get("/api/notifications/settings", headers=ctx["auth"]).json()["prefs"]
        prefs["note"]["email"] = True
        self.client.put("/api/notifications/settings", json={"prefs": prefs}, headers=ctx["auth"])
        self.client.post("/api/auth/contact-consent", json={"allowed": True}, headers=ctx["auth"])
        with mock.patch.multiple(settings, RESEND_API_KEY="key", NOTIFY_FROM_EMAIL="wourkout <n@example.com>"), \
                mock.patch("app.notify.send_email", side_effect=lambda to, subject, text: sent.append((to, subject, text)) or True):
            self.client.post("/api/my/note", json={"workout_id": workout["id"], "note": "Felt heavy"}, headers=ctx["ana_auth"])
            session = self._session(ctx["ana_auth"], workout)
            sent_feedback = self.client.post(f"/api/sessions/{session['id']}/messages", json={"workout_exercise_id": row, "body": "Grip slipped"}, headers=ctx["ana_auth"])
            self.assertEqual(sent_feedback.status_code, 200, sent_feedback.text)
            # The exercise journal is the athlete's own: the coach can read it but is not told.
            self.client.put(f"/api/sessions/{session['id']}/exercise-notes", json={"workout_exercise_id": row, "body": "Chalk next time"}, headers=ctx["ana_auth"])

        told = self._told(ctx["auth"])
        self.assertEqual(told["unread"], 2)
        self.assertEqual(sorted(n["body"] for n in told["items"]), ["Felt heavy", "Grip slipped"])
        self.assertTrue(all(n["kind"] == "note" and n["athlete_id"] == ctx["ana"] for n in told["items"]))
        self.assertEqual(len(sent), 2)
        self.assertTrue(sent[0][0].startswith("coach."))
        self.assertIn("Ana Diaz left a note", sent[0][1])

        one = told["items"][0]["id"]
        after = self.client.post("/api/notifications/read", json={"ids": [one]}, headers=ctx["auth"]).json()
        self.assertEqual(after["unread"], 1)
        self.assertEqual(self.client.post("/api/notifications/read", json={"all": True}, headers=ctx["auth"]).json()["unread"], 0)
        self.assertEqual(self.client.get("/api/notifications/unread", headers=ctx["auth"]).json(), {"unread": 0})
        # Nobody reads or clears another person's notifications.
        self.assertEqual(self._told(ctx["ben_auth"]), {"unread": 0, "items": []})

    def test_settings_choose_kinds_athletes_and_groups(self):
        ctx = self._setup(days=("2026-11-02",))
        workout = ctx["workouts"][0]
        start = self.client.get("/api/notifications/settings", headers=ctx["auth"]).json()
        self.assertEqual(start["prefs"]["note"], {"on": True, "email": False, "scope": "all", "athlete_ids": [], "group_ids": []})
        self.assertFalse(start["email_ready"])

        prefs = start["prefs"]
        prefs["note"].update(scope="some", athlete_ids=[ctx["ben"]], group_ids=[])
        saved = self.client.put("/api/notifications/settings", json={"prefs": prefs}, headers=ctx["auth"])
        self.assertEqual(saved.status_code, 200, saved.text)
        self.client.post("/api/my/note", json={"workout_id": workout["id"], "note": "From Ana"}, headers=ctx["ana_auth"])
        self.client.post("/api/my/note", json={"workout_id": workout["id"], "note": "From Ben"}, headers=ctx["ben_auth"])
        self.assertEqual([n["body"] for n in self._told(ctx["auth"])["items"]], ["From Ben"])

        # A group covers everyone on it.
        prefs["note"].update(scope="some", athlete_ids=[], group_ids=[ctx["team_id"]])
        self.client.put("/api/notifications/settings", json={"prefs": prefs}, headers=ctx["auth"])
        self.client.post("/api/my/note", json={"workout_id": workout["id"], "note": "Ana again"}, headers=ctx["ana_auth"])
        self.assertIn("Ana again", [n["body"] for n in self._told(ctx["auth"])["items"]])

        # Off is off.
        prefs["note"]["on"] = False
        self.client.put("/api/notifications/settings", json={"prefs": prefs}, headers=ctx["auth"])
        self.client.post("/api/my/note", json={"workout_id": workout["id"], "note": "Unheard"}, headers=ctx["ana_auth"])
        self.assertNotIn("Unheard", [n["body"] for n in self._told(ctx["auth"])["items"]])
        # An athlete has their own choice: whether a coach's reply is emailed too.
        mine = self.client.get("/api/notifications/settings", headers=ctx["ana_auth"]).json()["prefs"]
        self.assertEqual(mine["reply"], {"email": False})
        mine["reply"]["email"] = False
        kept = self.client.put("/api/notifications/settings", json={"prefs": mine}, headers=ctx["ana_auth"])
        self.assertEqual(kept.status_code, 200, kept.text)
        self.assertEqual(kept.json()["prefs"]["reply"], {"email": False})
        # What a questionnaire tells a coach is a coach's choice.
        self.assertEqual(self.client.put("/api/notifications/questionnaires/1", json={"mode": "off"}, headers=ctx["ana_auth"]).status_code, 403)
        self.assertEqual(self.client.put("/api/notifications/questions/1/flag", json={"op": "any"}, headers=ctx["ana_auth"]).status_code, 403)

    def test_only_the_calendar_owner_is_told(self):
        ctx = self._setup(days=("2026-11-02",))
        # A second coach in the same gym owns a different calendar and moves Ben onto it.
        gym_code = self.client.post("/api/join-codes", json={"kind": "gym"}, headers=ctx["auth"])
        self.assertEqual(gym_code.status_code, 201, gym_code.text)
        reg = self.client.post("/api/auth/register", json={
            "name": "Second Coach", "email": f"second.{self.stamp}@example.com", "username": f"second_{self.stamp}",
            "password": "Password123!", "role": "coach",
        })
        second = self._auth(reg.json()["access_token"])
        joined = self.client.post("/api/join-codes/redeem", json={"code": gym_code.json()["code"]}, headers=second)
        self.assertEqual(joined.status_code, 200, joined.text)

        self.client.post("/api/my/note", json={"workout_id": ctx["workouts"][0]["id"], "note": "For my coach"}, headers=ctx["ana_auth"])
        self.assertEqual(self._told(ctx["auth"])["unread"], 1)
        self.assertEqual(self._told(second)["unread"], 0)

    def test_pr_is_a_heavier_set_than_any_day_before(self):
        ctx = self._setup()
        first, second = ctx["workouts"]
        row1, row2 = first["exercises"][0]["id"], second["exercises"][0]["id"]

        s1 = self._session(ctx["ana_auth"], first)
        self._log(ctx["ana_auth"], s1, row1, 1, 100)
        self._log(ctx["ana_auth"], s1, row1, 2, 110)
        # The first day is nothing to beat.
        self.assertEqual(self._told(ctx["auth"])["items"], [])

        s2 = self._session(ctx["ana_auth"], second)
        self._log(ctx["ana_auth"], s2, row2, 1, 105)
        self.assertEqual(self._told(ctx["auth"])["items"], [])
        self._log(ctx["ana_auth"], s2, row2, 2, 115)
        told = self._told(ctx["auth"])["items"]
        self.assertEqual([(n["kind"], n["body"]) for n in told], [("pr", "115 kg, up from 110 kg.")])
        self.assertIn("Ana Diaz hit a PR on Squat", told[0]["title"])

        # A heavier set the same day updates that one notification.
        self._log(ctx["ana_auth"], s2, row2, 3, 120)
        told = self._told(ctx["auth"])["items"]
        self.assertEqual([n["body"] for n in told], ["120 kg, up from 110 kg."])
        # A typo that is corrected takes the PR back.
        self._log(ctx["ana_auth"], s2, row2, 3, 100)
        self._log(ctx["ana_auth"], s2, row2, 2, 100)
        self.assertEqual(self._told(ctx["auth"])["items"], [])
        # A coach entering numbers for the athlete tells nobody.
        self._log(ctx["auth"], s2, row2, 2, 130)
        self.assertEqual(self._told(ctx["auth"])["items"], [])

    def test_questionnaire_tells_all_or_only_red_flags(self):
        auth, team_id = self._gym_coach()
        rows = self._athletes(auth, team_id, ["Ana Diaz"])
        ana = rows[0]["user"]["id"]
        calendar_id = self._calendar_with(auth, [ana])
        ana_auth = self._login(rows[0])
        sleep = self.client.post("/api/questions", json={"text": f"Sleep quality {self.stamp}?", "answer_type": "scale"}, headers=auth).json()
        pain = self.client.post("/api/questions", json={"text": f"Any pain {self.stamp}?", "answer_type": "yes_no"}, headers=auth).json()
        made = self.client.post("/api/questionnaires", json={"name": f"Readiness {self.stamp}", "question_ids": [sleep["id"], pain["id"]]}, headers=auth)
        self.assertEqual(made.status_code, 201, made.text)
        workout = self._workout(auth, "Check in", "2026-11-02", [made.json()["id"]], sets=1)
        self._assign(auth, workout, calendar_id, "2026-11-02")
        row = workout["exercises"][0]["id"]
        session = self._session(ana_auth, workout)

        def answer(sleep_value, pain_value, completed=True):
            details = json.dumps({"athlete": {f"q{sleep['id']}": sleep_value, f"q{pain['id']}": pain_value}})
            self._log(ana_auth, session, row, 1, 0, reps=0, details=details, completed=completed)

        # Half answered: nothing yet.
        answer("7", "", completed=False)
        self.assertEqual(self._told(auth)["items"], [])
        answer("7", "No")
        told = self._told(auth)["items"]
        self.assertEqual(len(told), 1)
        self.assertEqual((told[0]["kind"], told[0]["flagged"]), ("questionnaire", False))
        self.assertIn("7", told[0]["body"])

        # Only red flags: sleep at 3 or under, or pain = Yes.
        prefs = self.client.get("/api/notifications/settings", headers=auth).json()["prefs"]
        prefs["questionnaire"]["which"] = "flagged"
        prefs["flags"] = {str(sleep["id"]): {"op": "lte", "value": "3"}, str(pain["id"]): {"op": "eq", "value": "yes"}, "junk": {"op": "nope"}}
        saved = self.client.put("/api/notifications/settings", json={"prefs": prefs}, headers=auth).json()
        self.assertEqual(saved["prefs"]["flags"], {str(sleep["id"]): {"op": "lte", "value": "3"}, str(pain["id"]): {"op": "eq", "value": "Yes"}})
        self.client.post("/api/notifications/read", json={"all": True}, headers=auth)

        answer("8", "No")
        self.assertEqual(self._told(auth)["items"], [])  # the earlier alert is withdrawn: nothing is flagged
        answer("2", "No")
        told = self._told(auth)["items"]
        self.assertEqual([(n["flagged"], n["read"]) for n in told], [(True, False)])
        self.assertIn("Sleep quality", told[0]["body"])
        self.assertNotIn("Any pain", told[0]["body"])
        answer("2", "Yes")
        self.assertIn("Any pain", self._told(auth)["items"][0]["body"])

        # Only some questionnaires.
        prefs["questionnaire"].update(which="all", questionnaire_ids=[made.json()["id"] + 9999])
        self.client.put("/api/notifications/settings", json={"prefs": prefs}, headers=auth)
        before = self._told(auth)["items"]
        answer("9", "No")
        self.assertEqual(self._told(auth)["items"], before)

    def test_email_is_skipped_quietly_when_not_set_up(self):
        self.assertFalse(notify.send_email("coach@example.com", "Hi", "Body"))
        with mock.patch.multiple(settings, RESEND_API_KEY="key", NOTIFY_FROM_EMAIL="wourkout <n@example.com>", APP_URL="https://app.example.com"):
            self.assertFalse(notify.send_email("x@gym3.wourkout.app", "Hi", "Body"))
            calls = []

            class Fake:
                def __init__(self, *a, **k): pass
                def __enter__(self): return self
                def __exit__(self, *exc): return False
                def post(self, url, headers=None, json=None):
                    calls.append((url, headers, json))
                    return type("R", (), {"status_code": 200, "text": ""})()

            with mock.patch("app.notify.httpx.Client", Fake):
                self.assertTrue(notify.send_email("coach@example.com", "Hi", "Body"))
            self.assertEqual(calls[0][0], "https://api.resend.com/emails")
            self.assertEqual(calls[0][2]["to"], ["coach@example.com"])
            self.assertIn("https://app.example.com", calls[0][2]["text"])

            class Broken(Fake):
                def post(self, *a, **k):
                    raise RuntimeError("network down")

            with mock.patch("app.notify.httpx.Client", Broken):
                self.assertFalse(notify.send_email("coach@example.com", "Hi", "Body"))


if __name__ == "__main__":
    unittest.main()
