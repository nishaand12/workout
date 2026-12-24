"""Round 20: contact consent, several reminder times, gym sharing, and coach transfer."""
import os
import tempfile
import unittest
import uuid
from datetime import datetime

_db = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_db.close()
os.environ["DATABASE_URL"] = f"sqlite:///{_db.name}"
os.environ["SEED_DATA_PATH"] = "/tmp/wourkout-no-seed.json"

from fastapi.testclient import TestClient  # noqa: E402

from app.database import Base, SessionLocal, engine
from app.main import app
from app.models import Calendar, Group, User
from app import notify


class Round20Tests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        Base.metadata.create_all(bind=engine)
        cls.client = TestClient(app)

    def setUp(self):
        self.stamp = uuid.uuid4().hex[:8]

    def _auth(self, token):
        return {"Authorization": f"Bearer {token}"}

    def _register(self, label):
        email = f"{label}.{self.stamp}@example.com"
        made = self.client.post("/api/auth/register", json={
            "name": label, "email": email, "username": f"{label}{self.stamp}", "password": "Password123!",
        })
        self.assertEqual(made.status_code, 201, made.text)
        return made.json()

    def _gym(self):
        admin = self._register("admin")
        auth = self._auth(admin["access_token"])
        gym = self.client.post("/api/gyms", json={"name": f"Gym {self.stamp}"}, headers=auth)
        self.assertEqual(gym.status_code, 201, gym.text)
        return auth

    def _coach(self, admin_auth, label):
        made = self.client.post("/api/gym/coaches", json={
            "name": label, "email": f"{label}.{self.stamp}@example.com",
        }, headers=admin_auth)
        self.assertEqual(made.status_code, 201, made.text)
        login = self.client.post("/api/auth/login", json={
            "username": made.json()["user"]["email"], "password": made.json()["temporary_password"],
        })
        self.assertEqual(login.status_code, 200, login.text)
        return made.json()["user"], self._auth(login.json()["access_token"])

    def test_first_sign_in_asks_for_contact_consent_and_stores_the_time(self):
        made = self._register("pat")
        self.assertTrue(made["user"]["needs_contact_consent"])
        self.assertIsNone(made["user"]["contact_consent_at"])
        auth = self._auth(made["access_token"])
        prefs = self.client.get("/api/notifications/settings", headers=auth).json()["prefs"]
        self.assertFalse(prefs["reminders"]["email"])
        self.assertFalse(prefs["reply"]["email"])
        answered = self.client.post("/api/auth/contact-consent", json={"allowed": True}, headers=auth)
        self.assertEqual(answered.status_code, 200, answered.text)
        self.assertFalse(answered.json()["needs_contact_consent"])
        self.assertTrue(answered.json()["contact_consent_at"])
        again = self.client.get("/api/auth/me", headers=auth).json()
        self.assertEqual(again["contact_consent_at"], answered.json()["contact_consent_at"])
        prefs = self.client.get("/api/notifications/settings", headers=auth).json()["prefs"]
        self.assertFalse(prefs["reminders"]["email"], "consent does not turn email notifications on")

    def test_declining_contact_is_stored_and_does_not_ask_again(self):
        made = self._register("nope")
        auth = self._auth(made["access_token"])
        answered = self.client.post("/api/auth/contact-consent", json={"allowed": False}, headers=auth)
        self.assertEqual(answered.status_code, 200, answered.text)
        self.assertFalse(answered.json()["needs_contact_consent"])
        self.assertIsNone(answered.json()["contact_consent_at"])
        db = SessionLocal()
        try:
            person = db.query(User).filter(User.id == made["user"]["id"]).one()
            self.assertIsNotNone(person.contact_declined_at)
        finally:
            db.close()

    def test_a_coach_can_save_several_reminder_times(self):
        auth = self._gym()
        prefs = self.client.get("/api/notifications/settings", headers=auth).json()["prefs"]
        prefs["reminder"].update(on=True, times=["20:00", "08:00", "14:00"], tz="America/Toronto")
        saved = self.client.put("/api/notifications/settings", json={"prefs": prefs}, headers=auth)
        self.assertEqual(saved.status_code, 200, saved.text)
        reminder = saved.json()["prefs"]["reminder"]
        self.assertEqual(reminder["times"], ["08:00", "14:00", "20:00"])
        self.assertEqual(reminder["time"], "08:00")

    def test_coaches_share_athletes_until_one_is_hidden_and_admins_still_see_them(self):
        admin = self._gym()
        coach_a, auth_a = self._coach(admin, "ada")
        coach_b, auth_b = self._coach(admin, "bev")
        team = self.client.post("/api/groups", json={"name": f"Team {self.stamp}"}, headers=auth_a)
        self.assertEqual(team.status_code, 201, team.text)
        athlete = self.client.post("/api/gym/athletes", json={
            "name": "Cam", "email": f"cam.{self.stamp}@example.com", "team_id": team.json()["id"], "new_calendar": True,
        }, headers=auth_a)
        self.assertEqual(athlete.status_code, 201, athlete.text)
        athlete_id = athlete.json()["user"]["id"]
        seen = self.client.get("/api/gym/context", headers=auth_b).json()
        self.assertIn(athlete_id, [row["id"] for row in seen["athletes"]])
        self.assertTrue(seen["calendars"])

        hidden = self.client.put(f"/api/gym/athletes/{athlete_id}/sharing", json={"hidden_from_coaches": True}, headers=auth_a)
        self.assertEqual(hidden.status_code, 200, hidden.text)
        seen = self.client.get("/api/gym/context", headers=auth_b).json()
        self.assertNotIn(athlete_id, [row["id"] for row in seen["athletes"]])
        calendar_id = athlete.json()["user"]["calendar_id"]
        shared_calendar = next(row for row in seen["calendars"] if row["id"] == calendar_id)
        self.assertNotIn(athlete_id, shared_calendar["athlete_ids"])
        self.assertNotIn("Cam", shared_calendar["athlete_names"])
        own = self.client.get("/api/gym/context", headers=auth_a).json()
        self.assertIn(athlete_id, [row["id"] for row in own["athletes"]])
        admin_seen = self.client.get("/api/gym/context", headers=admin).json()
        self.assertIn(athlete_id, [row["id"] for row in admin_seen["athletes"]])

        refused = self.client.put(f"/api/gym/athletes/{athlete_id}/sharing", json={"hidden_from_coaches": False}, headers=auth_b)
        self.assertEqual(refused.status_code, 403, refused.text)

    def test_a_hidden_calendar_stays_visible_to_its_coach_and_the_admin(self):
        admin = self._gym()
        _, auth_a = self._coach(admin, "cal")
        _, auth_b = self._coach(admin, "dee")
        made = self.client.post("/api/calendars", json={"name": "Private block"}, headers=auth_a)
        self.assertEqual(made.status_code, 201, made.text)
        calendar_id = made.json()["id"]
        self.assertIn(calendar_id, [row["id"] for row in self.client.get("/api/calendars", headers=auth_b).json()])
        hidden = self.client.put(f"/api/calendars/{calendar_id}/sharing", json={"hidden_from_coaches": True}, headers=auth_a)
        self.assertEqual(hidden.status_code, 200, hidden.text)
        self.assertNotIn(calendar_id, [row["id"] for row in self.client.get("/api/calendars", headers=auth_b).json()])
        self.assertIn(calendar_id, [row["id"] for row in self.client.get("/api/calendars", headers=auth_a).json()])
        self.assertIn(calendar_id, [row["id"] for row in self.client.get("/api/calendars", headers=admin).json()])
        self.assertEqual(self.client.get(f"/api/calendar/schedule?calendar_id={calendar_id}", headers=auth_b).status_code, 403)

    def test_removing_a_coach_transfers_their_team_and_calendar(self):
        admin = self._gym()
        leaving, auth_a = self._coach(admin, "eli")
        staying, _ = self._coach(admin, "flo")
        team = self.client.post("/api/groups", json={"name": f"Squad {self.stamp}"}, headers=auth_a)
        self.assertEqual(team.status_code, 201, team.text)
        calendar = self.client.post("/api/calendars", json={"name": "Eli block"}, headers=auth_a)
        self.assertEqual(calendar.status_code, 201, calendar.text)
        blocked = self.client.delete(f"/api/gym/coaches/{leaving['id']}", headers=admin)
        self.assertEqual(blocked.status_code, 409, blocked.text)
        moved = self.client.delete(
            f"/api/gym/coaches/{leaving['id']}?transfer_to={staying['id']}", headers=admin,
        )
        self.assertEqual(moved.status_code, 200, moved.text)
        db = SessionLocal()
        try:
            self.assertEqual(db.query(Group).filter(Group.id == team.json()["id"]).one().coach_id, staying["id"])
            self.assertEqual(db.query(Calendar).filter(Calendar.id == calendar.json()["id"]).one().coach_id, staying["id"])
        finally:
            db.close()


if __name__ == "__main__":
    unittest.main()
