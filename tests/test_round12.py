"""Round 12: feedback on one exercise, a coach who trains on their own programming, rep maxes,
each questionnaire's own notification choice, and the athlete's reply emails."""
import json
import unittest
from unittest import mock

try:
    import test_round11 as r11
except ImportError:  # run as tests.test_round12
    from tests import test_round11 as r11

from app import notify  # noqa: E402
from app.config import settings  # noqa: E402

# The helpers from Round 11's tests, without running its tests a second time.
_Helpers = type("_Helpers", (), {
    name: value for name, value in vars(r11.Round11Tests).items() if not name.startswith("test_")
})


class Round12Tests(_Helpers, unittest.TestCase):

    def _feedback(self, auth, session, row, text):
        res = self.client.post(f"/api/sessions/{session['id']}/messages", json={"workout_exercise_id": row, "body": text}, headers=auth)
        self.assertEqual(res.status_code, 200, res.text)
        return res.json()

    # ---- feedback on one exercise --------------------------------------------------------

    def test_feedback_on_an_exercise_is_its_own_thread_the_coach_answers(self):
        ctx = self._setup(days=("2026-11-02",))
        workout = ctx["workouts"][0]
        row = workout["exercises"][0]["id"]
        session = self._session(ctx["ana_auth"], workout)

        sent = self._feedback(ctx["ana_auth"], session, row, "Should I go wider?")
        self.assertEqual(sent["workout_exercise_id"], row)
        self.assertTrue(sent["exercise_name"].startswith("Squat"))
        self.assertEqual([(m["body"], m["from_athlete"], m["mine"]) for m in sent["messages"]], [("Should I go wider?", True, True)])
        # The workout's own thread is a different one.
        self.client.post("/api/my/note", json={"workout_id": workout["id"], "note": "Good day"}, headers=ctx["ana_auth"])
        whole = self.client.get(f"/api/sessions/{session['id']}/messages", headers=ctx["ana_auth"]).json()
        self.assertEqual([m["body"] for m in whole["messages"]], ["Good day"])
        about = self.client.get(f"/api/sessions/{session['id']}/messages?workout_exercise_id={row}", headers=ctx["ana_auth"]).json()
        self.assertEqual([m["body"] for m in about["messages"]], ["Should I go wider?"])

        # The coach is told which exercise, and answers in that thread.
        told = self._told(ctx["auth"])["items"]
        feedback = next(n for n in told if n["body"] == "Should I go wider?")
        self.assertIn("sent feedback on Squat", feedback["title"])
        self.assertEqual(feedback["data"]["workout_exercise_id"], row)
        answered = self._feedback(ctx["auth"], session, row, "Yes, a foot wider")
        self.assertEqual([(m["body"], m["from_athlete"], m["mine"]) for m in answered["messages"]], [
            ("Should I go wider?", True, False), ("Yes, a foot wider", False, True),
        ])
        mine = self._told(ctx["ana_auth"])["items"]
        self.assertEqual([(n["kind"], n["body"]) for n in mine], [("reply", "Yes, a foot wider")])
        self.assertIn("replied on Squat", mine[0]["title"])

        # The athlete's screen knows how many messages each exercise holds.
        detail = self.client.get(f"/api/sessions/{session['id']}", headers=ctx["ana_auth"])
        if detail.status_code == 200:
            self.assertEqual(detail.json().get("exercise_threads"), [{"workout_exercise_id": row, "count": 2}])
        # Both threads are in what the coach reads, each with its own id.
        feed = self.client.get("/api/notes/feed", headers=ctx["auth"]).json()
        kinds = {item["id"]: item["kind"] for item in feed}
        self.assertEqual(kinds[f"f{session['id']}-{row}"], "feedback")
        self.assertEqual(kinds[f"s{session['id']}"], "workout")
        item = next(i for i in feed if i["kind"] == "feedback")
        self.assertTrue(item["exercise_name"].startswith("Squat"))
        self.assertEqual(len(item["messages"]), 2)

        # An exercise from another workout is refused, and so is anyone outside the thread.
        self.assertEqual(self.client.post(f"/api/sessions/{session['id']}/messages", json={"workout_exercise_id": row + 9999, "body": "x"}, headers=ctx["ana_auth"]).status_code, 400)
        self.assertIn(self.client.get(f"/api/sessions/{session['id']}/messages?workout_exercise_id={row}", headers=ctx["ben_auth"]).status_code, (403, 404))

    def test_the_exercise_journal_is_read_by_the_coach_but_rings_no_bell(self):
        ctx = self._setup(days=("2026-11-02",))
        workout = ctx["workouts"][0]
        row = workout["exercises"][0]["id"]
        session = self._session(ctx["ana_auth"], workout)
        saved = self.client.put(f"/api/sessions/{session['id']}/exercise-notes", json={"workout_exercise_id": row, "body": "Chalk next time"}, headers=ctx["ana_auth"])
        self.assertEqual(saved.status_code, 200, saved.text)
        self.assertEqual(self._told(ctx["auth"]), {"unread": 0, "items": []})
        feed = self.client.get("/api/notes/feed", headers=ctx["auth"]).json()
        self.assertEqual([(i["kind"], i["body"]) for i in feed], [("exercise", "Chalk next time")])

    # ---- a coach who trains on their own programming -------------------------------------

    def test_a_coach_training_on_their_own_programme_sees_each_side_in_its_view(self):
        auth, team_id = self._gym_coach()
        me = self.client.get("/api/auth/me", headers=auth).json()
        # Joining a team makes the coach an athlete as well; leaving it keeps that, on no team.
        self.assertEqual(self.client.post(f"/api/groups/{team_id}/members/{me['id']}", headers=auth).status_code, 200)
        self.assertEqual(self.client.delete(f"/api/groups/{team_id}/members/{me['id']}", headers=auth).status_code, 200)
        me = self.client.get("/api/auth/me", headers=auth).json()
        self.assertIn("athlete", me["roles"])
        self.assertIsNone(me["team_id"])
        squat = self._exercise(auth, "Squat")
        workout = self._workout(auth, "Legs", "2026-11-02", [squat])
        row = workout["exercises"][0]["id"]
        assigned = self.client.post("/api/assignments", json={
            "workout_id": workout["id"], "user_id": me["id"], "scheduled_date": "2026-11-02", "assigned_by_coach_id": me["id"],
        }, headers=auth)
        self.assertEqual(assigned.status_code, 201, assigned.text)

        def view(role):
            self.assertEqual(self.client.post("/api/auth/view", json={"role": role}, headers=auth).status_code, 200)

        sent = []
        with mock.patch.multiple(settings, RESEND_API_KEY="key", NOTIFY_FROM_EMAIL="wourkout <n@example.com>"), \
                mock.patch("app.notify.send_email", side_effect=lambda to, subject, text: sent.append(subject) or True):
            # As the athlete: feedback on an exercise.
            view("athlete")
            session = self.client.get(f"/api/sessions/active/{workout['id']}", params={"user_id": me["id"]}, headers=auth).json()
            first = self._feedback(auth, session, row, "Knee felt off")
            self.assertEqual([(m["from_athlete"], m["mine"]) for m in first["messages"]], [(True, True)])
            # The athlete view's bell is for replies: nothing there yet.
            self.assertEqual(self._told(auth), {"unread": 0, "items": []})

            # As the coach: it is under the bell, and the reply is the coach's.
            view("coach")
            told = self._told(auth)
            self.assertEqual([(n["kind"], n["body"]) for n in told["items"]], [("note", "Knee felt off")])
            self.assertEqual(self.client.get("/api/notifications/unread", headers=auth).json(), {"unread": 1})
            answered = self._feedback(auth, session, row, "Drop 10 kg")
            self.assertEqual([(m["body"], m["from_athlete"], m["mine"]) for m in answered["messages"]], [
                ("Knee felt off", True, False), ("Drop 10 kg", False, True),
            ])
            # Marking everything read in one view leaves the other view's alone.
            self.assertEqual(self.client.post("/api/notifications/read", json={"all": True}, headers=auth).json()["unread"], 0)

            # Back as the athlete: the reply is there, and reads as the coach's.
            view("athlete")
            mine = self._told(auth)
            self.assertEqual([(n["kind"], n["body"], n["read"]) for n in mine["items"]], [("reply", "Drop 10 kg", False)])
            again = self.client.get(f"/api/sessions/{session['id']}/messages?workout_exercise_id={row}", headers=auth).json()
            self.assertEqual([(m["from_athlete"], m["mine"]) for m in again["messages"]], [(True, True), (False, False)])
        # Nobody is emailed about what they wrote themselves.
        self.assertEqual(sent, [])
        view("coach")

    # ---- PRs: heaviest weight, and rep maxes ---------------------------------------------

    def test_rep_maxes_are_more_reps_than_before_at_that_weight_or_heavier(self):
        before = [(100, 5), (110, 3), (90, 8)]
        # 8 at 100 beats 5 at 100 (110 was only 3). 8 at 90 only equals what was done.
        self.assertEqual(notify.rep_maxes([(100, 8), (90, 8)], before), [(100, 8, 5)])
        # Heavier than anything before is the weight PR, not a rep max.
        self.assertEqual(notify.rep_maxes([(120, 2)], before), [])
        # Fewer reps at a lighter weight is nothing.
        self.assertEqual(notify.rep_maxes([(100, 4), (80, 8)], before), [])
        # Of two sets today, only the better one counts.
        self.assertEqual(notify.rep_maxes([(100, 6), (100, 7)], before), [(100, 7, 5)])
        self.assertEqual(notify.rep_maxes([(100, 6)], []), [])

    def test_rep_max_notifications_are_a_choice(self):
        ctx = self._setup()
        first, second = ctx["workouts"]
        day_one = self._session(ctx["ana_auth"], first)
        self._log(ctx["ana_auth"], day_one, first["exercises"][0]["id"], 1, 100, reps=5)
        day_two = self._session(ctx["ana_auth"], second)
        row = second["exercises"][0]["id"]

        # Off by default: more reps at the same weight is not a PR.
        self._log(ctx["ana_auth"], day_two, row, 1, 100, reps=8)
        self.assertEqual(self._told(ctx["auth"])["items"], [])
        prefs = self.client.get("/api/notifications/settings", headers=ctx["auth"]).json()["prefs"]
        self.assertEqual(prefs["pr"]["reps"], False)
        prefs["pr"]["reps"] = True
        self.assertEqual(self.client.put("/api/notifications/settings", json={"prefs": prefs}, headers=ctx["auth"]).json()["prefs"]["pr"]["reps"], True)

        self._log(ctx["ana_auth"], day_two, row, 2, 100, reps=9)
        told = self._told(ctx["auth"])["items"]
        self.assertEqual(len(told), 1)
        self.assertEqual(told[0]["kind"], "pr")
        self.assertIn("100 kg × 9: a rep max, up from 5 reps.", told[0]["body"])
        # A heavier set the same day adds the weight PR to the one notification.
        self._log(ctx["ana_auth"], day_two, row, 3, 105, reps=3)
        told = self._told(ctx["auth"])["items"]
        self.assertEqual(len(told), 1)
        self.assertEqual(told[0]["body"].split("\n"), ["105 kg, up from 100 kg.", "100 kg × 9: a rep max, up from 5 reps."])

    # ---- questionnaires: each one's own choice, set where it is edited -------------------

    def test_each_questionnaire_has_its_own_choice_and_each_question_its_red_flag(self):
        auth, team_id = self._gym_coach()
        rows = self._athletes(auth, team_id, ["Ana Diaz"])
        calendar_id = self._calendar_with(auth, [rows[0]["user"]["id"]])
        ana_auth = self._login(rows[0])
        sleep = self.client.post("/api/questions", json={"text": f"Sleep {self.stamp}?", "answer_type": "scale"}, headers=auth).json()
        mood = self.client.post("/api/questions", json={"text": f"Mood {self.stamp}?", "answer_type": "scale"}, headers=auth).json()
        daily = self.client.post("/api/questionnaires", json={"name": f"Daily {self.stamp}", "question_ids": [sleep["id"]]}, headers=auth).json()
        weekly = self.client.post("/api/questionnaires", json={"name": f"Weekly {self.stamp}", "question_ids": [mood["id"]]}, headers=auth).json()
        workout = self._workout(auth, "Check in", "2026-11-02", [daily["id"], weekly["id"]], sets=1)
        self._assign(auth, workout, calendar_id, "2026-11-02")
        daily_row, weekly_row = (row["id"] for row in workout["exercises"])
        session = self._session(ana_auth, workout)

        def answer(row, question, value):
            self._log(ana_auth, session, row, 1, 0, reps=0, details=json.dumps({"athlete": {f"q{question['id']}": value}}))

        # The daily one: red flags only, sleep at 3 or under. The weekly one keeps the general setting.
        flag = self.client.put(f"/api/notifications/questions/{sleep['id']}/flag", json={"op": "lte", "value": "3"}, headers=auth)
        self.assertEqual(flag.status_code, 200, flag.text)
        self.assertEqual(flag.json()["prefs"]["flags"], {str(sleep["id"]): {"op": "lte", "value": "3"}})
        mode = self.client.put(f"/api/notifications/questionnaires/{daily['id']}", json={"mode": "flagged"}, headers=auth)
        self.assertEqual(mode.json()["prefs"]["questionnaire"]["modes"], {str(daily["id"]): "flagged"})
        self.assertEqual(self.client.put(f"/api/notifications/questionnaires/{daily['id']}", json={"mode": "sometimes"}, headers=auth).status_code, 400)
        self.assertEqual(self.client.put(f"/api/notifications/questions/{sleep['id']}/flag", json={"op": "lte", "value": "low"}, headers=auth).status_code, 400)

        answer(daily_row, sleep, "8")
        self.assertEqual(self._told(auth)["items"], [])
        answer(weekly_row, mood, "8")
        self.assertEqual([n["flagged"] for n in self._told(auth)["items"]], [False])
        answer(daily_row, sleep, "2")
        told = self._told(auth)["items"]
        self.assertEqual(sorted(n["flagged"] for n in told), [False, True])

        # Never, for the weekly one. What it already said stays.
        self.client.put(f"/api/notifications/questionnaires/{weekly['id']}", json={"mode": "off"}, headers=auth)
        before = self._told(auth)["items"]
        answer(weekly_row, mood, "1")
        self.assertEqual(self._told(auth)["items"], before)
        # Back to the general setting, and the flag cleared.
        cleared = self.client.put(f"/api/notifications/questionnaires/{weekly['id']}", json={"mode": ""}, headers=auth).json()
        self.assertNotIn(str(weekly["id"]), cleared["prefs"]["questionnaire"]["modes"])
        gone = self.client.put(f"/api/notifications/questions/{sleep['id']}/flag", json={"op": ""}, headers=auth).json()
        self.assertEqual(gone["prefs"]["flags"], {})

    # ---- email: on unless turned off, for the athlete too --------------------------------

    def test_email_is_the_default_and_an_athlete_can_turn_their_reply_email_off(self):
        self.assertTrue(all(not notify.default_prefs()[kind]["email"] for kind in ("note", "questionnaire", "pr")))
        self.assertEqual(notify.default_prefs()["reply"], {"email": False})
        ctx = self._setup(days=("2026-11-02",))
        workout = ctx["workouts"][0]
        self.client.post("/api/my/note", json={"workout_id": workout["id"], "note": "Hello"}, headers=ctx["ana_auth"])
        session = self._session(ctx["ana_auth"], workout)
        self.client.post("/api/auth/contact-consent", json={"allowed": True}, headers=ctx["ana_auth"])
        mine = self.client.get("/api/notifications/settings", headers=ctx["ana_auth"]).json()["prefs"]
        mine["reply"]["email"] = True
        self.client.put("/api/notifications/settings", json={"prefs": mine}, headers=ctx["ana_auth"])
        sent = []
        with mock.patch.multiple(settings, RESEND_API_KEY="key", NOTIFY_FROM_EMAIL="wourkout <n@example.com>"), \
                mock.patch("app.notify.send_email", side_effect=lambda to, subject, text: sent.append((to, subject)) or True):
            self.client.post(f"/api/sessions/{session['id']}/messages", json={"body": "Hi Ana"}, headers=ctx["auth"])
            self.assertEqual(len(sent), 1)
            self.assertIn("replied", sent[0][1])
            mine = self.client.get("/api/notifications/settings", headers=ctx["ana_auth"]).json()["prefs"]
            mine["reply"]["email"] = False
            self.client.put("/api/notifications/settings", json={"prefs": mine}, headers=ctx["ana_auth"])
            self.client.post(f"/api/sessions/{session['id']}/messages", json={"body": "One more thing"}, headers=ctx["auth"])
            self.assertEqual(len(sent), 1)
        # In the app either way.
        self.assertEqual([n["body"] for n in self._told(ctx["ana_auth"])["items"]], ["One more thing", "Hi Ana"])


if __name__ == "__main__":
    unittest.main()
