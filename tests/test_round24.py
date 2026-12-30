"""Round 24: Apple Health from the iPhone app, deleting your own account, and the privacy page."""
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

from app.config import settings  # noqa: E402
from app.database import Base, SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.models import HealthConnection, HealthDay, HealthWorkout, LinkedSignIn, User  # noqa: E402

TODAY = datetime.utcnow().date()


def day(back):
    return (TODAY - timedelta(days=back)).isoformat()


class Round24Tests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        Base.metadata.create_all(bind=engine)
        cls.client = TestClient(app)

    def setUp(self):
        self.stamp = uuid.uuid4().hex[:10]
        patch = mock.patch.multiple(settings, SUPABASE_URL="", RESEND_API_KEY="")
        patch.start()
        self.addCleanup(patch.stop)
        self.coach = self._register("Coach", "coach")
        self.call("POST", "/api/gyms", self.coach, 201, json={"name": f"Gym {self.stamp}"})
        self.athlete = self._register("Ava", "athlete")
        with SessionLocal() as db:
            coach = db.get(User, self.coach["id"])
            db.get(User, self.athlete["id"]).gym_id = coach.gym_id
            db.commit()

    def _register(self, name, role):
        res = self.client.post("/api/auth/register", json={
            "name": name, "email": f"{name.lower()}.{self.stamp}@example.com", "username": f"{name.lower()}_{self.stamp}",
            "password": "Password123!", "role": role})
        self.assertEqual(res.status_code, 201, res.text)
        return {"id": res.json()["user"]["id"], "token": res.json()["access_token"]}

    def call(self, method, url, who, status=200, **kw):
        token = who["token"] if isinstance(who, dict) else who
        res = self.client.request(method, url, headers={"Authorization": f"Bearer {token}"}, **kw)
        self.assertEqual(res.status_code, status, res.text)
        return res.json()

    def connect(self, *shared):
        return self.call("POST", "/api/health-data/connect", self.athlete, json={"shared": list(shared)})["token"]

    def send(self, key, status=200, **body):
        return self.call("POST", "/api/health-data/upload", key, status, json=body)

    def mine(self):
        return self.call("GET", "/api/health-data/me", self.athlete)

    def seen(self, status=200):
        return self.call("GET", f"/api/health-data/users/{self.athlete['id']}", self.coach, status)

    def shares(self):
        people = self.call("GET", "/api/gym/context", self.coach)["athletes"]
        return next(p for p in people if p["id"] == self.athlete["id"])["shares_health"]

    def test_a_coach_sees_only_what_the_athlete_picked(self):
        key = self.connect()
        self.send(key, days=[{"date": day(1), "sleep_minutes": 440, "resting_hr": 52, "hrv_ms": 64, "steps": 8412}],
                  workouts_from=day(3), workouts=[{"source_id": "a", "date": day(1), "started": "07:30", "name": "Run", "minutes": 42}])
        self.assertEqual(self.mine()["days"][0]["sleep_minutes"], 440)
        self.assertEqual(self.mine()["workouts"][0]["name"], "Run")
        # Nothing is ticked: not the figures, and not that anything is connected.
        self.assertEqual(self.seen(), {"connected": False, "shared": [], "last_upload_at": None, "days": [], "workouts": []})
        self.assertFalse(self.shares())
        self.call("PUT", "/api/health-data/sharing", self.athlete, json={"shared": ["sleep"]})
        self.assertEqual(self.seen()["days"], [{"date": day(1), "sleep_minutes": 440}])
        self.assertEqual(self.seen()["workouts"], [])
        self.assertTrue(self.shares())
        self.call("PUT", "/api/health-data/sharing", self.athlete, 400, json={"shared": ["weight"]})

    def test_other_people_see_nothing(self):
        self.connect("sleep", "workouts")
        url = f"/api/health-data/users/{self.athlete['id']}"
        outsider = self._register("Other", "coach")
        self.call("POST", "/api/gyms", outsider, 201, json={"name": f"Else {self.stamp}"})
        self.call("GET", url, outsider, 403)
        teammate = self._register("Ben", "athlete")
        with SessionLocal() as db:
            db.get(User, teammate["id"]).gym_id = db.get(User, self.coach["id"]).gym_id
            db.commit()
        self.call("GET", url, teammate, 403)

    def test_a_forwarded_link_does_not_open_health(self):
        with mock.patch("app.main._link_session", return_value=object()):
            self.call("GET", "/api/health-data/me", self.athlete, 403)
            self.call("POST", "/api/auth/delete-account", self.athlete, 403, json={"confirm": "DELETE"})

    def test_the_upload_key_only_uploads_and_a_sign_in_does_not(self):
        key = self.connect("sleep")
        self.call("GET", "/api/health-data/me", key, 401)
        self.call("GET", "/api/auth/me", key, 401)
        self.send(self.athlete["token"], 401, days=[])
        self.assertEqual(self.client.post("/api/health-data/upload", json={}).status_code, 401)
        with SessionLocal() as db:
            self.assertNotEqual(db.get(HealthConnection, self.athlete["id"]).token_hash, key)
        # Connecting another phone retires the first one.
        second = self.connect("sleep")
        self.send(key, 401, days=[])
        self.send(second, days=[])

    def test_left_out_is_kept_null_is_cleared_and_deleted_workouts_go(self):
        key = self.connect()
        run = {"source_id": "a", "date": day(1), "started": "07:30", "name": "Run", "minutes": 42}
        old = {"source_id": "b", "date": day(9), "started": "18:00", "name": "Yoga", "minutes": 30}
        self.send(key, days=[{"date": day(1), "sleep_minutes": 440, "steps": 100}], workouts_from=day(30), workouts=[run, old, run])
        self.send(key, days=[{"date": day(1), "steps": 900}, {"date": day(1), "resting_hr": 50}])
        got = self.mine()["days"]
        self.assertEqual((len(got), got[0]["sleep_minutes"], got[0]["steps"], got[0]["resting_hr"]), (1, 440, 900, 50))
        self.assertEqual(len(self.mine()["workouts"]), 2)
        self.send(key, days=[{"date": day(1), "sleep_minutes": None}], workouts_from=day(3), workouts=[])
        self.assertIsNone(self.mine()["days"][0]["sleep_minutes"])
        self.assertEqual([w["name"] for w in self.mine()["workouts"]], ["Yoga"])

    def test_nonsense_is_refused_or_ignored(self):
        key = self.connect()
        self.send(key, 422, days=[{"date": "yesterday"}])
        self.send(key, 422, days=[{"date": day(1), "sleep_minutes": 5000}])
        self.send(key, days=[{"date": "2001-01-01", "steps": 5}, {"date": "2999-01-01", "steps": 5}])
        self.assertEqual(self.mine()["days"], [])

    def test_disconnect_deletes_everything(self):
        key = self.connect("sleep", "steps")
        self.send(key, days=[{"date": day(1), "steps": 9}], workouts_from=day(3),
                  workouts=[{"source_id": "a", "date": day(1), "started": "07:30", "name": "Run", "minutes": 42}])
        self.call("DELETE", "/api/health-data/me", self.athlete)
        self.assertFalse(self.mine()["connected"])
        self.send(key, 401, days=[])
        self._nothing_left()

    def _nothing_left(self):
        with SessionLocal() as db:
            for model in (HealthConnection, HealthDay, HealthWorkout):
                self.assertEqual(db.query(model).filter(model.user_id == self.athlete["id"]).count(), 0)

    def test_deleting_your_own_account(self):
        self.send(self.connect("steps"), days=[{"date": day(1), "steps": 9}])
        self.call("POST", "/api/auth/delete-account", self.athlete, 400, json={"confirm": "yes"})
        self.call("POST", "/api/auth/delete-account", self.athlete, json={"confirm": "delete"})
        self._nothing_left()
        self.call("GET", "/api/auth/me", self.athlete, 401)

    def test_the_only_admin_cannot_leave_a_gym_without_one(self):
        with SessionLocal() as db:
            db.get(User, self.coach["id"]).is_admin = True
            db.commit()
        res = self.call("POST", "/api/auth/delete-account", self.coach, 409, json={"confirm": "DELETE"})
        self.assertIn("admin", res["detail"])

    # ---- Google or Apple logins that match no account ----
    def outside(self, uid, email):
        async def verify(token):
            return {"id": uid, "email": email} if token == "good" else None
        patch = mock.patch("app.crud.verify_supabase_token", side_effect=verify)
        patch.start()
        self.addCleanup(patch.stop)

    def post(self, url, status, **body):
        res = self.client.post(url, json=body)
        self.assertEqual(res.status_code, status, res.text)
        return res.json()

    def test_an_unknown_login_is_asked_about_then_connected(self):
        uid, email = f"apple-{self.stamp}", f"{self.stamp}@privaterelay.example.com"
        ava = f"ava.{self.stamp}@example.com"
        self.outside(uid, email)
        with SessionLocal() as db:
            db.get(User, self.athlete["id"]).supabase_uid = f"google-{self.stamp}"
            db.commit()
        self.assertIn(email, self.post("/api/auth/sync-supabase", 409, access_token="good", ask_first=True)["detail"])
        with SessionLocal() as db:
            self.assertEqual(db.query(User).filter(User.email == email).count(), 0)
        # It takes both the password and a login that is really theirs.
        self.post("/api/auth/link-supabase", 400, access_token="good", identifier=ava, password="wrong")
        self.post("/api/auth/link-supabase", 410, access_token="bad", identifier=ava, password="Password123!")
        self.assertEqual(self.post("/api/auth/link-supabase", 200, access_token="good", identifier=ava, password="Password123!")["user"]["id"], self.athlete["id"])
        # From now on it opens her account, and the login she had before still does.
        self.assertEqual(self.post("/api/auth/sync-supabase", 200, access_token="good", ask_first=True)["user"]["id"], self.athlete["id"])
        with SessionLocal() as db:
            self.assertEqual(db.get(User, self.athlete["id"]).supabase_uid, f"google-{self.stamp}")
        # Nobody else can take it.
        self.post("/api/auth/link-supabase", 409, access_token="good", identifier=f"coach.{self.stamp}@example.com", password="Password123!")
        # Deleting the account removes every outside login with it.
        with mock.patch("app.crud.delete_supabase_login") as gone:
            self.call("POST", "/api/auth/delete-account", self.athlete, json={"confirm": "DELETE"})
        self.assertEqual({c.args[0] for c in gone.call_args_list}, {uid, f"google-{self.stamp}"})
        with SessionLocal() as db:
            self.assertEqual(db.query(LinkedSignIn).filter(LinkedSignIn.supabase_uid == uid).count(), 0)

    def test_someone_new_still_gets_an_account(self):
        email = f"new.{self.stamp}@example.com"
        self.outside(f"new-{self.stamp}", email)
        self.post("/api/auth/sync-supabase", 409, access_token="good", ask_first=True)
        self.assertEqual(self.post("/api/auth/sync-supabase", 200, access_token="good")["user"]["email"], email)

    def test_privacy_page_is_public_and_names_the_contact(self):
        with mock.patch.object(settings, "PRIVACY_CONTACT_EMAIL", "privacy@example.com"):
            page = self.client.get("/privacy")
        self.assertEqual(page.status_code, 200)
        self.assertIn("mailto:privacy@example.com", page.text)
        self.assertIn("cannot guarantee that AI providers will not use that data to train", page.text)
        self.assertIn("not responsible for what a coach chooses to send", page.text)
        self.assertNotIn("{{", self.client.get("/privacy").text)


if __name__ == "__main__":
    unittest.main()
