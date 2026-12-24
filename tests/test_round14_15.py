"""Rounds 14 and 15: saved programs, a patient's emailed sign-in link, and workout reminders."""
import unittest
import uuid
from datetime import datetime, timedelta, timezone
from unittest import mock
from zoneinfo import ZoneInfo

try:
    import test_round10 as r10
except ImportError:  # run as tests.test_round14_15
    from tests import test_round10 as r10

from app import crud, links, notify  # noqa: E402
from app.config import settings  # noqa: E402
from app.database import SessionLocal  # noqa: E402
from app.models import AccessLink, User  # noqa: E402

FakeResponse, FakeSupabase, configured = r10.FakeResponse, r10.FakeSupabase, r10.configured

_Helpers = type("_Helpers", (), {
    name: value for name, value in vars(r10.Round10Tests).items() if not name.startswith("test_")
})

EMAIL_ON = dict(RESEND_API_KEY="key", NOTIFY_FROM_EMAIL="wourkout <hi@example.com>", APP_URL="https://wourkout.example.com")
TORONTO = ZoneInfo("America/Toronto")


def at_local(hour, minute=0):
    """Today at this time in Toronto, as the UTC moment the scheduler would call at."""
    now = datetime.now(TORONTO)
    return now.replace(hour=hour, minute=minute, second=0, microsecond=0).astimezone(timezone.utc)


class _Base(_Helpers, unittest.TestCase):

    def _capture(self):
        sent = []
        patch = mock.patch.object(
            notify, "send_email",
            side_effect=lambda to, subject, text, footer=True: sent.append({"to": to, "subject": subject, "text": text}) or True,
        )
        return sent, patch

    def _athlete(self, auth, team_id, name="Pat", link_only=False, calendar=True):
        email = f"{name.lower()}.{self.stamp}@example.com"
        sent, patch = self._capture()
        with mock.patch.multiple(settings, **EMAIL_ON), patch, configured(), mock.patch("app.crud.httpx.Client", FakeSupabase({})):
            made = self.client.post("/api/gym/athletes", json={
                "name": name, "email": email, "team_id": team_id, "new_calendar": calendar, "link_only": link_only,
            }, headers=auth)
        self.assertEqual(made.status_code, 201, made.text)
        # Reminder mail needs both a yes to contact and the athlete's own email choice.
        db = SessionLocal()
        try:
            person = db.query(User).filter(User.id == made.json()["user"]["id"]).one()
            person.contact_consent_at = datetime.utcnow()
            notify.save_prefs(db, person, {"reminders": {"email": True}})
        finally:
            db.close()
        return made.json(), sent

    def _workout_on(self, auth, calendar_id, day, title="Knee day"):
        exercise = self.client.post("/api/exercises", json={"name": f"Lift {title} {uuid.uuid4().hex[:8]}", "category": "Strength"}, headers=auth)
        self.assertEqual(exercise.status_code, 201, exercise.text)
        workout = self.client.post("/api/workouts", json={
            "title": title, "program_name": "wourkout", "calendar_date": day, "scheduled_date": day,
            "exercises": [{"exercise_id": exercise.json()["id"], "prescribed_sets": 1, "target_reps": "1", "target_weight": ""}],
        }, headers=auth)
        self.assertEqual(workout.status_code, 201, workout.text)
        done = self.client.post("/api/assignments", json={"workout_id": workout.json()["id"], "calendar_id": calendar_id, "scheduled_date": day}, headers=auth)
        self.assertEqual(done.status_code, 201, done.text)
        return workout.json()

    def _token_from(self, text):
        return text.split("/?link=", 1)[1].split()[0].split("&")[0]


class SavedProgramTests(_Base):

    DAYS = [
        {"offset": 0, "title": "Lower", "color": "#2f6fed", "items": [{"name": "Squat", "type": "lift", "sets": 3, "reps": ["5", "5", "5"]}]},
        {"offset": 2, "title": "Upper", "color": "", "items": [{"name": "Press", "type": "lift", "sets": 2, "reps": ["8", "8"]}]},
        {"offset": 4, "title": "Rest", "items": []},
    ]

    def test_a_coach_saves_opens_renames_and_deletes_a_program(self):
        auth, _ = self._gym_coach()
        made = self.client.post("/api/saved-programs", json={"title": "  ACL weeks 1-4 ", "notes": "Knee", "day_count": 7, "days": self.DAYS}, headers=auth)
        self.assertEqual(made.status_code, 201, made.text)
        body = made.json()
        self.assertEqual((body["title"], body["notes"], body["day_count"], body["workout_count"]), ("ACL weeks 1-4", "Knee", 7, 2))
        self.assertIsNone(body["days"], "the list leaves the days out")

        listed = self.client.get("/api/saved-programs", headers=auth).json()
        self.assertEqual([p["id"] for p in listed], [body["id"]])
        full = self.client.get(f"/api/saved-programs/{body['id']}", headers=auth).json()
        self.assertEqual([d["offset"] for d in full["days"]], [0, 2], "a day with nothing on it is not kept")
        self.assertEqual(full["days"][0]["items"][0]["reps"], ["5", "5", "5"])

        renamed = self.client.put(f"/api/saved-programs/{body['id']}", json={"title": "ACL block"}, headers=auth)
        self.assertEqual((renamed.json()["title"], renamed.json()["notes"]), ("ACL block", "Knee"))
        self.assertEqual(self.client.put(f"/api/saved-programs/{body['id']}", json={"title": "  "}, headers=auth).status_code, 400)

        self.assertEqual(self.client.delete(f"/api/saved-programs/{body['id']}", headers=auth).status_code, 204)
        self.assertEqual(self.client.get("/api/saved-programs", headers=auth).json(), [])

    def test_a_program_needs_a_title_and_a_workout(self):
        auth, _ = self._gym_coach()
        self.assertEqual(self.client.post("/api/saved-programs", json={"title": " ", "days": self.DAYS}, headers=auth).status_code, 400)
        empty = self.client.post("/api/saved-programs", json={"title": "Nothing", "days": [{"offset": 0, "items": []}]}, headers=auth)
        self.assertEqual(empty.status_code, 400)
        long = self.client.post("/api/saved-programs", json={"title": "Too long", "days": [{"offset": 400, "items": [{"name": "X"}]}]}, headers=auth)
        self.assertEqual(long.status_code, 400)

    def test_programs_belong_to_the_coach_who_saved_them(self):
        auth, team_id = self._gym_coach("Owner")
        made = self.client.post("/api/saved-programs", json={"title": "Mine", "days": self.DAYS}, headers=auth).json()
        other, _ = self._gym_coach("Other")
        self.assertEqual(self.client.get("/api/saved-programs", headers=other).json(), [])
        self.assertEqual(self.client.get(f"/api/saved-programs/{made['id']}", headers=other).status_code, 404)
        self.assertEqual(self.client.delete(f"/api/saved-programs/{made['id']}", headers=other).status_code, 404)

        athlete, _ = self._athlete(auth, team_id, "Al")
        login = self.client.post("/api/auth/login", json={"email_or_username": athlete["user"]["email"], "password": athlete["temporary_password"]})
        mine = self._auth(login.json()["access_token"])
        self.assertEqual(self.client.get("/api/saved-programs", headers=mine).status_code, 403)
        self.assertEqual(self.client.get("/api/saved-programs").status_code, 401)


class PatientLinkTests(_Base):

    def _send(self, auth, user_id, note=""):
        sent, patch = self._capture()
        with mock.patch.multiple(settings, **EMAIL_ON), patch:
            res = self.client.post(f"/api/gym/athletes/{user_id}/program-link", json={"note": note}, headers=auth)
        return res, sent

    def test_a_patient_is_added_with_a_link_and_no_password_email(self):
        auth, team_id = self._gym_coach()
        made, sent = self._athlete(auth, team_id, "Pat", link_only=True)
        self.assertIsNone(made["temporary_password"])
        self.assertEqual(made["invite_status"], "sent")
        self.assertTrue(made["user"]["link_sign_in"])
        self.assertEqual(len(sent), 1)
        # The link comes back too, so the coach has something to copy when no email goes out.
        self.assertTrue(made["invite_link"].startswith("https://wourkout.example.com/?link="))
        self.assertIn(made["invite_link"], sent[0]["text"])
        self.assertIn("https://wourkout.example.com/?link=", sent[0]["text"])
        self.assertNotIn("password:", sent[0]["text"].lower())
        self.assertIn("Hi Pat,", sent[0]["text"])
        context = self.client.get("/api/gym/context", headers=auth).json()
        self.assertTrue(next(a for a in context["athletes"] if a["id"] == made["user"]["id"])["link_sign_in"])

    def test_the_link_opens_their_workouts_and_lets_them_log(self):
        auth, team_id = self._gym_coach()
        made, _ = self._athlete(auth, team_id, "Pia")
        today = datetime.now(TORONTO).date().isoformat()
        workout = self._workout_on(auth, made["user"]["calendar_id"], today)
        res, sent = self._send(auth, made["user"]["id"], note="Ice after.")
        self.assertEqual(res.status_code, 200, res.text)
        self.assertEqual(res.json()["status"], "sent")
        self.assertIn("Knee day (1 exercise)", sent[0]["text"])
        self.assertIn("Ice after.", sent[0]["text"])
        token = self._token_from(sent[0]["text"])
        self.assertTrue(res.json()["link"].endswith("/?link=" + token))

        # Only a hash of the token is stored.
        db = SessionLocal()
        try:
            rows = db.query(AccessLink).filter(AccessLink.user_id == made["user"]["id"]).all()
            self.assertEqual(len(rows), 1)
            self.assertNotIn(token, (rows[0].token_hash,))
            self.assertEqual(len(rows[0].token_hash), 64)
            hours = (rows[0].expires_at - rows[0].created_at).total_seconds() / 3600
            self.assertAlmostEqual(hours, 72, places=2)
        finally:
            db.close()

        signed = self.client.post("/api/auth/link", json={"token": token})
        self.assertEqual(signed.status_code, 200, signed.text)
        mine = self._auth(signed.json()["access_token"])
        self.assertEqual(signed.json()["user"]["id"], made["user"]["id"])
        schedule = self.client.get("/api/my/schedule", headers=mine).json()
        self.assertEqual([row["workout_id"] for row in schedule], [workout["id"]])
        session = self.client.get(f"/api/sessions/active/{workout['id']}", headers=mine)
        self.assertEqual(session.status_code, 200, session.text)
        # No coach tools from a link.
        self.assertEqual(self.client.get("/api/saved-programs", headers=mine).status_code, 403)

    def test_a_link_session_cannot_outlive_the_link_or_set_a_password(self):
        auth, team_id = self._gym_coach()
        made, _ = self._athlete(auth, team_id, "Quin")
        res, sent = self._send(auth, made["user"]["id"])
        token = self._token_from(sent[0]["text"])
        session = self.client.post("/api/auth/link", json={"token": token}).json()["access_token"]
        mine = self._auth(session)

        payload = crud.decode_access_token(session)
        self.assertTrue(payload["link"])
        refreshed = self.client.post("/api/auth/refresh", headers=mine).json()["access_token"]
        self.assertEqual(crud.decode_access_token(refreshed)["exp"], payload["exp"], "a refresh does not stretch it")

        changed = self.client.post("/api/auth/change-password", json={"current_password": "", "new_password": "Take-over-1"}, headers=mine)
        self.assertEqual(changed.status_code, 403)
        reset = self.client.post("/api/auth/reset-password", json={"token": session, "new_password": "Take-over-1"})
        self.assertEqual(reset.status_code, 400)

        # The link runs out: the session it opened stops with it, and the link no longer signs in.
        db = SessionLocal()
        try:
            db.query(AccessLink).filter(AccessLink.user_id == made["user"]["id"]).update({"expires_at": datetime.utcnow() - timedelta(minutes=1)})
            db.commit()
        finally:
            db.close()
        self.assertEqual(self.client.get("/api/auth/me", headers=mine).status_code, 401)
        gone = self.client.post("/api/auth/link", json={"token": token})
        self.assertEqual(gone.status_code, 410)
        self.assertEqual(self.client.post("/api/auth/link", json={"token": "not-a-link"}).status_code, 404)

    def test_an_expired_link_can_ask_for_a_new_one_by_email_only(self):
        auth, team_id = self._gym_coach()
        made, _ = self._athlete(auth, team_id, "Rae")
        _, sent = self._send(auth, made["user"]["id"])
        token = self._token_from(sent[0]["text"])
        db = SessionLocal()
        try:
            db.query(AccessLink).filter(AccessLink.user_id == made["user"]["id"]).update({"expires_at": datetime.utcnow() - timedelta(hours=1)})
            db.commit()
        finally:
            db.close()

        again, patch = self._capture()
        with mock.patch.multiple(settings, **EMAIL_ON), patch:
            first = self.client.post("/api/auth/link/renew", json={"token": token})
            second = self.client.post("/api/auth/link/renew", json={"token": token})
            unknown = self.client.post("/api/auth/link/renew", json={"token": "nobody"})
        self.assertEqual(first.status_code, 200)
        self.assertEqual(first.json(), second.json())
        self.assertEqual(first.json(), unknown.json(), "the answer says nothing about who holds an account")
        self.assertNotIn("link=", str(first.json()), "the new link is only ever emailed")
        self.assertEqual(len(again), 1, "one email, however often it is asked for")
        self.assertEqual(again[0]["to"], made["user"]["email"])
        fresh = self._token_from(again[0]["text"])
        self.assertEqual(self.client.post("/api/auth/link", json={"token": fresh}).status_code, 200)

    def test_a_coach_turns_links_off(self):
        auth, team_id = self._gym_coach()
        made, _ = self._athlete(auth, team_id, "Sol")
        _, sent = self._send(auth, made["user"]["id"])
        token = self._token_from(sent[0]["text"])
        mine = self._auth(self.client.post("/api/auth/link", json={"token": token}).json()["access_token"])
        self.assertEqual(self.client.get("/api/auth/me", headers=mine).status_code, 200)

        off = self.client.delete(f"/api/gym/athletes/{made['user']['id']}/program-link", headers=auth)
        self.assertEqual(off.status_code, 200, off.text)
        self.assertEqual(off.json()["revoked"], 1)
        self.assertEqual(self.client.get("/api/auth/me", headers=mine).status_code, 401)
        self.assertEqual(self.client.post("/api/auth/link", json={"token": token}).status_code, 404)

    def test_links_are_for_a_coachs_own_athletes_and_never_for_a_coach(self):
        auth, team_id = self._gym_coach("Mine")
        made, _ = self._athlete(auth, team_id, "Tay")
        other, _ = self._gym_coach("Stranger")
        res, _ = self._send(other, made["user"]["id"])
        self.assertEqual(res.status_code, 404)

        me = self.client.get("/api/auth/me", headers=auth).json()
        own, sent = self._send(auth, me["id"])
        self.assertIn(own.status_code, (400, 403))
        self.assertEqual(sent, [])

    def test_without_email_the_coach_still_gets_the_link(self):
        auth, team_id = self._gym_coach()
        made, _ = self._athlete(auth, team_id, "Uma")
        with mock.patch.multiple(settings, RESEND_API_KEY="", NOTIFY_FROM_EMAIL="", APP_URL=""):
            res = self.client.post(f"/api/gym/athletes/{made['user']['id']}/program-link", json={"redirect_to": "https://app.example.com/somewhere"}, headers=auth)
        self.assertEqual(res.status_code, 200, res.text)
        self.assertEqual(res.json()["status"], "not_configured")
        self.assertTrue(res.json()["link"].startswith("https://app.example.com/?link="))


class ReminderTests(_Base):

    def _reminders_on(self, auth, time="09:00", **extra):
        prefs = self.client.get("/api/notifications/settings", headers=auth).json()["prefs"]
        prefs["reminder"] = {"on": True, "time": time, "tz": "America/Toronto", "scope": "all", "athlete_ids": [], "group_ids": [], **extra}
        saved = self.client.put("/api/notifications/settings", json={"prefs": prefs}, headers=auth)
        self.assertEqual(saved.status_code, 200, saved.text)
        return saved.json()["prefs"]["reminder"]

    def _run(self, when):
        sent, patch = self._capture()
        db = SessionLocal()
        try:
            with mock.patch.multiple(settings, **EMAIL_ON), patch:
                result = links.run_reminders(db, when)
        finally:
            db.close()
        mine = [m for m in sent if self.stamp in m["to"]]
        return result, mine

    def test_reminders_are_off_until_the_coach_turns_them_on_and_default_to_nine(self):
        auth, _ = self._gym_coach()
        prefs = self.client.get("/api/notifications/settings", headers=auth).json()["prefs"]
        self.assertEqual((prefs["reminder"]["on"], prefs["reminder"]["time"]), (False, "09:00"))
        self.assertFalse(prefs["reminders"]["email"])
        saved = self._reminders_on(auth, time="7:30", tz="Not/AZone")
        self.assertEqual((saved["time"], saved["tz"]), ("07:30", "America/Toronto"))
        self.assertEqual(self._reminders_on(auth, time="25:99")["time"], "09:00")

    def test_one_reminder_goes_out_at_the_coachs_time_on_a_workout_day(self):
        auth, team_id = self._gym_coach()
        patient, _ = self._athlete(auth, team_id, "Vic", link_only=True)
        member, _ = self._athlete(auth, team_id, "Wes")
        rested, _ = self._athlete(auth, team_id, "Xan")
        today = datetime.now(TORONTO).date().isoformat()
        self._workout_on(auth, patient["user"]["calendar_id"], today, "Knee day")
        self._workout_on(auth, member["user"]["calendar_id"], today, "Leg day")
        self._reminders_on(auth, time="09:00")

        _, early = self._run(at_local(8, 45))
        self.assertEqual(early, [], "not before the time")
        _, sent = self._run(at_local(9, 5))
        self.assertEqual(sorted(m["to"] for m in sent), sorted([patient["user"]["email"], member["user"]["email"]]))
        self.assertNotIn(rested["user"]["email"], [m["to"] for m in sent], "nothing on a rest day")
        by_to = {m["to"]: m for m in sent}
        mail = by_to[patient["user"]["email"]]
        self.assertEqual(mail["subject"], "Today's workout: Knee day")
        self.assertIn("/reminders/stop?u=", mail["text"])
        # A patient's reminder carries a link that signs them in. An athlete with a password gets the plain address.
        token = self._token_from(mail["text"])
        self.assertEqual(self.client.post("/api/auth/link", json={"token": token}).status_code, 200)
        # It names today, so the app opens on this workout; a program link names no day.
        self.assertIn(f"/?link={token}&day={today}", mail["text"])
        self.assertNotIn("?link=", by_to[member["user"]["email"]]["text"])

        _, again = self._run(at_local(9, 20))
        self.assertEqual(again, [], "once a day")
        _, late = self._run(at_local(13, 0))
        self.assertEqual(late, [])

    def test_a_late_scheduler_does_not_send_the_morning_reminder_at_night(self):
        auth, team_id = self._gym_coach()
        made, _ = self._athlete(auth, team_id, "Yan")
        self._workout_on(auth, made["user"]["calendar_id"], datetime.now(TORONTO).date().isoformat())
        self._reminders_on(auth, time="09:00")
        _, sent = self._run(at_local(12, 30))
        self.assertEqual(sent, [])

    def test_the_coach_picks_who_and_the_athlete_can_stop_them(self):
        auth, team_id = self._gym_coach()
        picked, _ = self._athlete(auth, team_id, "Zed")
        left_out, _ = self._athlete(auth, team_id, "Abe")
        stopper, _ = self._athlete(auth, team_id, "Cal")
        today = datetime.now(TORONTO).date().isoformat()
        for person in (picked, left_out, stopper):
            self._workout_on(auth, person["user"]["calendar_id"], today)
        self._reminders_on(auth, time="06:15", scope="some", athlete_ids=[picked["user"]["id"], stopper["user"]["id"]])

        # The stop page asks first (mail scanners open links), and only the button stops them.
        db = SessionLocal()
        try:
            user = db.query(User).filter(User.id == stopper["user"]["id"]).one()
            path = links.stop_url("", user) or links.stop_url("https://x", user).replace("https://x", "")
        finally:
            db.close()
        page = self.client.get(path, headers={"Authorization": ""})
        self.assertEqual(page.status_code, 200)
        self.assertIn("Stop workout reminders?", page.text)
        _, still = self._run(at_local(5, 0))
        self.assertEqual(still, [])
        self.assertEqual(self.client.get(path.replace("k=", "k=x"), headers={"Authorization": ""}).text.count("does not work"), 1)
        done = self.client.post(path, headers={"Authorization": ""})
        self.assertIn("Reminders are off", done.text)

        _, sent = self._run(at_local(6, 20))
        self.assertEqual([m["to"] for m in sent], [picked["user"]["email"]])

    def test_the_scheduler_route_needs_its_key(self):
        with mock.patch.object(settings, "CRON_SECRET", ""):
            self.assertEqual(self.client.post("/api/cron/reminders").status_code, 404)
        with mock.patch.object(settings, "CRON_SECRET", "s3cret"):
            self.assertEqual(self.client.post("/api/cron/reminders").status_code, 403)
            self.assertEqual(self.client.post("/api/cron/reminders", headers={"X-Cron-Key": "wrong"}).status_code, 403)
            ok = self.client.post("/api/cron/reminders", headers={"X-Cron-Key": "s3cret"})
            self.assertEqual(ok.status_code, 200, ok.text)
            self.assertIn("sent", ok.json())


if __name__ == "__main__":
    unittest.main()
