"""Round 22: getting athletes signed in. Temporary passwords, Forgot password, and calendar join codes."""
import os
import tempfile
import unittest
import uuid
from datetime import datetime, timedelta
from unittest import mock

_db = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_db.close()
os.environ["DATABASE_URL"] = f"sqlite:///{_db.name}"
os.environ["SEED_DATA_PATH"] = "/tmp/wourkout-no-seed.json"

from fastapi.testclient import TestClient  # noqa: E402

from app import crud, notify  # noqa: E402
from app.config import settings  # noqa: E402
from app.database import Base, SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Calendar, JoinCode, User, Workout, WorkoutAssignment  # noqa: E402


class _Base(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        Base.metadata.create_all(bind=engine)
        cls.client = TestClient(app)

    def setUp(self):
        self.stamp = uuid.uuid4().hex[:10]
        self.sent = []
        self.mail_works = True

        def send(to, subject, text, footer=True):
            if self.mail_works:
                self.sent.append((to, subject, text))
            return self.mail_works

        for patch in (
            mock.patch.multiple(settings, RESEND_API_KEY="key", NOTIFY_FROM_EMAIL="wourkout <hi@example.com>", APP_URL="https://wourkout.example.com"),
            mock.patch.object(notify, "send_email", side_effect=send),
        ):
            patch.start()
            self.addCleanup(patch.stop)

    def _register(self, name, role, password="Password123!"):
        email = f"{name.lower()}.{self.stamp}@example.com"
        res = self.client.post("/api/auth/register", json={
            "name": name, "email": email, "username": f"{name.lower()}_{self.stamp}", "password": password, "role": role})
        self.assertEqual(res.status_code, 201, res.text)
        return {"id": res.json()["user"]["id"], "email": email, "auth": {"Authorization": f"Bearer {res.json()['access_token']}"}}

    def _coach(self, name="Cass"):
        """A coach who leads one group in a gym of their own."""
        coach = self._register(name, "coach")
        self.assertEqual(self.client.post("/api/gyms", json={"name": f"Gym {name} {self.stamp}"}, headers=coach["auth"]).status_code, 201)
        with SessionLocal() as db:
            user = db.get(User, coach["id"])
            user.is_coach = True
            coach["gym"] = user.gym_id
            db.commit()
        coach["team"] = self._team(coach, f"Team {name}")
        return coach

    def _team(self, coach, name):
        res = self.client.post("/api/groups", json={"name": f"{name} {self.stamp}"}, headers=coach["auth"])
        self.assertEqual(res.status_code, 201, res.text)
        return res.json()["id"]

    def _calendar(self, coach, name="Block"):
        res = self.client.post("/api/calendars", json={"name": name}, headers=coach["auth"])
        self.assertEqual(res.status_code, 201, res.text)
        return res.json()["id"]

    def _login(self, email, password):
        return self.client.post("/api/auth/login", json={"identity": email, "password": password})

    def _emailed(self):
        """The password in the newest email, read the way a person would."""
        return self.sent[-1][2].split("Temporary password: ")[1].splitlines()[0]

    def _user(self, user_id):
        with SessionLocal() as db:
            user = db.get(User, user_id)
            db.expunge(user)
            return user


class TemporaryPasswordTests(_Base):

    def _add(self, coach, name="Ava", **more):
        email = f"{name.lower()}.{self.stamp}@example.com"
        res = self.client.post("/api/gym/athletes", json={"name": name, "email": email, "team_id": coach["team"], **more}, headers=coach["auth"])
        self.assertEqual(res.status_code, 201, res.text)
        return email, res.json()

    def test_the_emailed_password_signs_them_in_however_it_was_copied(self):
        coach = self._coach()
        email, _ = self._add(coach)
        password = self._emailed()
        self.assertEqual(self.sent[-1][0], email)
        self.assertRegex(password, r"^[A-Z0-9]{10}$")
        for typed in (password, f" {password} ", password.lower(), f"{password[:5]} {password[5:]}", f"{password}\n"):
            res = self._login(f" {email.upper()} ", typed)
            self.assertEqual(res.status_code, 200, repr(typed))
            self.assertTrue(res.json()["user"]["password_is_temporary"])
        self.assertEqual(self._login(email, password[:-1]).status_code, 401)

    def test_passwords_from_older_emails_work_too(self):
        coach = self._coach()
        email, made = self._add(coach)
        with SessionLocal() as db:
            db.get(User, made["user"]["id"]).password_hash = crud.hash_password("Join-ABCD2345")
            db.commit()
        # A double tap on "Join-ABCD2345" copies only the part after the dash.
        for typed in ("Join-ABCD2345", "ABCD2345", "join-abcd2345", "Join\u2013ABCD2345"):
            self.assertEqual(self._login(email, typed).status_code, 200, typed)

    def test_a_password_someone_chose_is_still_exact(self):
        me = self._register("Mo", "athlete", "Secret-Pass-1")
        self.assertEqual(self._login(me["email"], "Secret-Pass-1 ").status_code, 200)
        for typed in ("secret-pass-1", "SecretPass1"):
            self.assertEqual(self._login(me["email"], typed).status_code, 401)

    def test_an_underscore_in_an_address_finds_only_that_address(self):
        near = self._register("axb", "athlete", "Password-one")
        email = near["email"].replace("axb", "a_b")
        self.assertEqual(self._login(email, "Password-one").status_code, 401)

    def test_a_second_click_on_add_makes_nothing_more(self):
        coach = self._coach()
        email, first = self._add(coach, new_calendar=True)
        _, second = self._add(coach, new_calendar=True)
        self.assertEqual(first["user"]["id"], second["user"]["id"])
        self.assertEqual(first["user"]["calendar_id"], second["user"]["calendar_id"])
        self.assertIsNone(second["temporary_password"])
        self.assertEqual(second["invite_status"], "just_added")
        self.assertEqual(len(self.sent), 1)
        self.assertEqual(self._login(email, self._emailed()).status_code, 200)
        with SessionLocal() as db:
            self.assertEqual(db.query(Calendar).filter(Calendar.gym_id == coach["gym"]).count(), 1)

    def _minute_later(self, user_id):
        with SessionLocal() as db:
            db.get(User, user_id).welcome_sent_at -= timedelta(seconds=61)
            db.commit()

    def test_a_second_click_on_a_link_only_athlete_sends_one_link(self):
        coach = self._coach()
        _, first = self._add(coach, link_only=True)
        _, second = self._add(coach, link_only=True)
        self.assertEqual((first["invite_status"], second["invite_status"]), ("sent", "just_added"))
        self.assertEqual(len(self.sent), 1)

    def test_two_adds_at_the_same_moment_make_one_athlete(self):
        coach = self._coach()
        email, first = self._add(coach, new_calendar=True)
        # The second request looked before the first had saved, so it finds nobody the first time.
        real, looks = crud.get_user_by_email_or_username, []

        def look(db, identifier):
            if identifier == email and not looks:
                looks.append(identifier)
                return None
            return real(db, identifier)

        with mock.patch.object(crud, "get_user_by_email_or_username", side_effect=look):
            _, second = self._add(coach, new_calendar=True)
        self.assertEqual((second["user"]["id"], second["invite_status"]), (first["user"]["id"], "just_added"))
        self.assertEqual(len(self.sent), 1)
        with SessionLocal() as db:
            self.assertEqual(db.query(Calendar).filter(Calendar.gym_id == coach["gym"]).count(), 1)

    def test_a_second_click_on_send_invite_keeps_the_first_password_working(self):
        coach = self._coach()
        email, made = self._add(coach)
        invite = f"/api/gym/athletes/{made['user']['id']}/invite"
        self._minute_later(made["user"]["id"])
        self.assertEqual(self.client.post(invite, json={}, headers=coach["auth"]).json()["status"], "sent")
        again = self.client.post(invite, json={}, headers=coach["auth"]).json()
        self.assertEqual((again["status"], again["temporary_password"]), ("waiting", None))
        self.assertEqual(len(self.sent), 2)
        self.assertEqual(self._login(email, self._emailed()).status_code, 200)

        # An email that failed can be tried again straight away.
        self._minute_later(made["user"]["id"])
        self.mail_works = False
        self.assertEqual(self.client.post(invite, json={}, headers=coach["auth"]).json()["status"], "failed")
        self.mail_works = True
        self.assertEqual(self.client.post(invite, json={}, headers=coach["auth"]).json()["status"], "sent")

    def test_an_email_that_did_not_go_out_says_so(self):
        coach = self._coach()
        self.mail_works = False
        with mock.patch.object(crud, "send_login_invite") as supabase:
            _, made = self._add(coach)
        self.assertEqual(made["invite_status"], "failed")
        self.assertTrue(made["temporary_password"])
        supabase.assert_not_called()

    def test_send_invite_always_emails_a_password_that_works(self):
        coach = self._coach()
        email, made = self._add(coach)
        invite = f"/api/gym/athletes/{made['user']['id']}/invite"
        self._minute_later(made["user"]["id"])
        self.assertEqual(self.client.post(invite, json={}, headers=coach["auth"]).json()["temporary_password"], self._emailed())
        self.assertEqual(self._login(email, self._emailed()).status_code, 200)

        # Someone with a password of their own: emailed to them, not shown to the coach.
        with SessionLocal() as db:
            crud.set_own_password(db, db.get(User, made["user"]["id"]), "Chosen-one-1")
        res = self.client.post(invite, json={}, headers=coach["auth"]).json()
        self.assertEqual((res["status"], res["temporary_password"]), ("sent", None))
        self.assertNotIn(self._emailed(), str(res))
        self.assertEqual(self._login(email, "Chosen-one-1").status_code, 200)

    def test_a_new_coach_is_marked_as_on_a_temporary_password(self):
        admin = self._coach()
        email = f"new.{self.stamp}@example.com"
        self.client.post("/api/gym/coaches", json={"name": "New", "email": email}, headers=admin["auth"])
        self.assertTrue(self._login(email, self._emailed()).json()["user"]["password_is_temporary"])


class ForgotPasswordTests(_Base):

    def _forgot(self, email):
        return self.client.post("/api/auth/reset-password-request", json={"email": email})

    def _age(self, user_id, **by):
        with SessionLocal() as db:
            db.get(User, user_id).reset_sent_at = datetime.utcnow() - timedelta(**by)
            db.commit()

    def test_it_emails_a_password_that_signs_them_in(self):
        me = self._register("Jo", "athlete", "Original-1")
        res = self._forgot(f" {me['email'].upper()} ")
        self.assertEqual((res.status_code, set(res.json())), (200, {"message"}))
        self.assertEqual(self.sent[-1][0], me["email"])
        self.assertNotIn(self._emailed(), res.text)
        self.assertIn("https://wourkout.example.com", self.sent[-1][2])

        got = self._login(me["email"], self._emailed())
        self.assertEqual(got.status_code, 200, got.text)
        self.assertTrue(got.json()["user"]["password_is_temporary"])
        self.assertEqual(self._login(me["email"], "Original-1").status_code, 401, "using it replaces the old one")

        mine = {"Authorization": f"Bearer {got.json()['access_token']}"}
        done = self.client.post("/api/auth/change-password", json={"current_password": self._emailed().lower(), "new_password": "Brand-new-1"}, headers=mine)
        self.assertEqual(done.status_code, 200, done.text)
        self.assertEqual(self._login(me["email"], self._emailed()).status_code, 401)
        self.assertEqual(self._login(me["email"], "Brand-new-1").status_code, 200)

    def test_somebody_else_asking_locks_nobody_out(self):
        me = self._register("Jo", "athlete", "Original-1")
        self._forgot(me["email"])
        self.assertEqual(self._login(me["email"], "Original-1").status_code, 200)
        self.assertEqual(self._login(me["email"], self._emailed()).status_code, 401, "signing in the usual way ends it")

    def test_it_runs_out(self):
        me = self._register("Jo", "athlete", "Original-1")
        self._forgot(me["email"])
        self._age(me["id"], hours=25)
        self.assertEqual(self._login(me["email"], self._emailed()).status_code, 401)

    def test_an_inbox_cannot_be_flooded(self):
        me = self._register("Jo", "athlete")
        for _ in range(3):
            self.assertEqual(self._forgot(me["email"]).status_code, 200)
        self.assertEqual(len(self.sent), 1)
        for _ in range(8):
            self._age(me["id"], minutes=5)
            self._forgot(me["email"])
        self.assertEqual(len(self.sent), 5)

    def test_an_unknown_address_gets_the_same_answer_and_no_email(self):
        me = self._register("Jo", "athlete")
        known = self._forgot(me["email"]).json()["message"].replace(me["email"], "X")
        self.sent.clear()
        stranger = f"nobody.{self.stamp}@example.com"
        self.assertEqual(self._forgot(stranger).json()["message"].replace(stranger, "X"), known)
        self._forgot(f"jo_{self.stamp}")
        self.assertEqual(self.sent, [])

    def test_a_failed_email_is_reported_and_can_be_retried(self):
        me = self._register("Jo", "athlete")
        self.mail_works = False
        self.assertEqual(self._forgot(me["email"]).status_code, 502)
        self.mail_works = True
        self.assertEqual(self._forgot(me["email"]).status_code, 200)
        self.assertEqual(len(self.sent), 1)


class JoinCodeTests(_Base):

    def _code(self, coach, **body):
        return self.client.post("/api/join-codes", json=body, headers=coach["auth"])

    def _redeem(self, person, code):
        return self.client.post("/api/join-codes/redeem", json={"code": code}, headers=person["auth"])

    def test_a_calendar_code_puts_a_new_athlete_on_that_calendar(self):
        coach = self._coach()
        fall, spring = self._calendar(coach, "Fall"), self._calendar(coach, "Spring")
        codes = {}
        for calendar in (fall, spring):
            res = self._code(coach, kind="calendar", calendar_id=calendar)
            self.assertEqual(res.status_code, 201, res.text)
            self.assertEqual((res.json()["calendar_id"], res.json()["team_id"]), (calendar, coach["team"]))
            codes[calendar] = res.json()["code"]
        self.assertNotEqual(codes[fall], codes[spring])
        for name, calendar in (("Ann", fall), ("Ben", spring)):
            athlete = self._register(name, "athlete")
            code = codes[calendar]
            res = self._redeem(athlete, f" {code[:3].lower()} {code[3:]} ")
            self.assertEqual(res.status_code, 200, res.text)
            body = res.json()
            self.assertEqual((body["calendar_id"], body["team_id"], body["needs_onboarding"]), (calendar, coach["team"], False))
        listed = self.client.get("/api/gym/context", headers=coach["auth"]).json()["codes"]
        self.assertEqual([(c["calendar_id"], c["calendar_name"]) for c in listed if c["kind"] == "calendar"], [(fall, "Fall"), (spring, "Spring")])

    def test_a_team_code_leaves_them_on_no_calendar(self):
        coach = self._coach()
        self._calendar(coach)
        code = self._code(coach, kind="team", team_id=coach["team"]).json()["code"]
        athlete = self._register("Ann", "athlete")
        self.assertIsNone(self._redeem(athlete, code).json()["calendar_id"])

        # Nor does a day given to them, or a restart, make one behind the coach's back.
        with SessionLocal() as db:
            workout = Workout(title="Day", gym_id=coach["gym"], created_by_coach_id=coach["id"])
            db.add(workout)
            db.flush()
            db.add(WorkoutAssignment(workout_id=workout.id, user_id=athlete["id"], scheduled_date="2026-12-30"))
            db.commit()
            before = db.query(Calendar).count()
            crud.migrate_to_calendars(db, make_calendars=False)
            self.assertEqual(db.query(Calendar).count(), before)
        self.assertIsNone(self._user(athlete["id"]).calendar_id)

    def test_which_group_is_asked_when_there_are_several(self):
        coach = self._coach()
        calendar = self._calendar(coach)
        other = self._team(coach, "Second")
        self.assertEqual(self._code(coach, kind="calendar", calendar_id=calendar).status_code, 400)
        res = self._code(coach, kind="calendar", calendar_id=calendar, team_id=other)
        self.assertEqual((res.status_code, res.json()["team_id"]), (201, other))

        # An athlete already in a group stays in it. Only their calendar moves.
        athlete = self._register("Ann", "athlete")
        self._redeem(athlete, self._code(coach, kind="team", team_id=coach["team"]).json()["code"])
        moved = self._redeem(athlete, res.json()["code"]).json()
        self.assertEqual((moved["team_id"], moved["calendar_id"]), (coach["team"], calendar))

    def test_only_this_gyms_staff_make_or_remove_codes(self):
        coach, rival = self._coach(), self._coach("Riv")
        calendar = self._calendar(coach)
        self.assertEqual(self._code(rival, kind="calendar", calendar_id=calendar).status_code, 403)
        self.assertEqual(self._code(coach, kind="calendar", calendar_id=calendar, team_id=rival["team"]).status_code, 403)
        made = self._code(coach, kind="calendar", calendar_id=calendar).json()
        athlete = self._register("Ann", "athlete")
        self._redeem(athlete, made["code"])
        self.assertEqual(self._code(athlete, kind="calendar", calendar_id=calendar).status_code, 403)
        self.assertEqual(self._redeem(self._member_of(rival), made["code"]).status_code, 403)
        self.assertEqual(self.client.delete(f"/api/join-codes/{made['id']}", headers=rival["auth"]).status_code, 404)
        self.assertGreaterEqual(self.client.delete(f"/api/join-codes/{made['id']}", headers=athlete["auth"]).status_code, 400)
        self.assertEqual(self.client.delete(f"/api/join-codes/{made['id']}", headers=coach["auth"]).status_code, 200)

    def _member_of(self, coach):
        person = self._register("Zed", "athlete")
        self._redeem(person, self._code(coach, kind="team", team_id=coach["team"]).json()["code"])
        return person

    def test_deleting_the_calendar_ends_its_code(self):
        coach = self._coach()
        calendar = self._calendar(coach)
        code = self._code(coach, kind="calendar", calendar_id=calendar).json()["code"]
        self.assertEqual(self.client.delete(f"/api/calendars/{calendar}", headers=coach["auth"]).status_code, 200)
        with SessionLocal() as db:
            self.assertEqual(db.query(JoinCode).filter(JoinCode.code == code).count(), 0)
        self.assertEqual(self._redeem(self._register("Ann", "athlete"), code).status_code, 404)


if __name__ == "__main__":
    unittest.main()
