"""Printed handouts: the per-gym switch, a gym's exercise descriptions, AI drafts and their daily cap."""
import unittest
import uuid
from unittest import mock

try:
    import test_round10 as r10
except ImportError:  # run as tests.test_handouts
    from tests import test_round10 as r10

from app import handouts  # noqa: E402
from app.config import settings  # noqa: E402
from app.database import SessionLocal  # noqa: E402
from app.models import Gym  # noqa: E402

_Helpers = type("_Helpers", (), {
    name: value for name, value in vars(r10.Round10Tests).items() if not name.startswith("test_")
})

STEPS = "1. Stand tall.\n2. Sit back and down.\n3. Stand up.\nKeep in mind: keep your chest up."


class FakeOpenAI:
    """Stands in for httpx.Client and records what was sent to the model."""

    def __init__(self, reply=STEPS, status=200):
        self.reply, self.status, self.calls = reply, status, []

    def __call__(self, *args, **kwargs):
        return self

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def post(self, url, headers=None, json=None):
        self.calls.append({"url": url, "headers": headers, "json": json})
        if self.status != 200:
            return r10.FakeResponse(self.status, {"error": {"message": "nope"}})
        return r10.FakeResponse(200, {"choices": [{"message": {"content": self.reply}}]})


class HandoutTests(_Helpers, unittest.TestCase):

    def _gym_id(self, auth):
        return self.client.get("/api/gym/context", headers=auth).json()["gym_id"]

    def _enable(self, auth, on=True):
        with SessionLocal() as db:
            db.query(Gym).filter(Gym.id == self._gym_id(auth)).update({"handouts_enabled": on})
            db.commit()

    def _exercise(self, auth, name="Goblet Squat", **extra):
        made = self.client.post("/api/exercises", json={"name": f"{name} {uuid.uuid4().hex[:8]}", "category": "Strength", **extra}, headers=auth)
        self.assertEqual(made.status_code, 201, made.text)
        return made.json()

    def _draft(self, auth, exercise_id, fake=None, **config):
        fake = fake or FakeOpenAI()
        with mock.patch.multiple(settings, OPENAI_API_KEY="sk-test", **config), mock.patch("app.handouts.httpx.Client", fake):
            return self.client.post(f"/api/handouts/descriptions/{exercise_id}/draft", headers=auth), fake

    # ---- the switch ------------------------------------------------------------------------

    def test_handouts_are_off_until_the_app_owner_turns_them_on(self):
        auth, _ = self._gym_coach()
        exercise = self._exercise(auth)
        context = self.client.get("/api/gym/context", headers=auth).json()
        self.assertEqual((context["handouts_enabled"], context["can_manage_features"]), (False, False))
        self.assertEqual(self.client.get("/api/handouts/descriptions", headers=auth).status_code, 403)
        self.assertEqual(self.client.put(f"/api/handouts/descriptions/{exercise['id']}", json={"text": "x"}, headers=auth).status_code, 403)
        res, fake = self._draft(auth, exercise["id"])
        self.assertEqual(res.status_code, 403)
        self.assertEqual(fake.calls, [], "nothing is sent to the model for a gym without the feature")
        # A coach cannot turn it on for their own gym.
        gym_id = context["gym_id"]
        self.assertEqual(self.client.get("/api/admin/gym-features", headers=auth).status_code, 403)
        self.assertEqual(self.client.put(f"/api/admin/gym-features/{gym_id}", json={"handouts_enabled": True}, headers=auth).status_code, 403)

    def test_the_app_owner_turns_it_on_for_one_gym(self):
        auth, _ = self._gym_coach()
        other, _ = self._gym_coach("Other")
        owner_email = f"coach.{self.stamp}@example.com"
        gym_id = self._gym_id(auth)
        with mock.patch.object(settings, "SUPER_ADMIN_EMAILS", frozenset({owner_email})):
            self.assertTrue(self.client.get("/api/gym/context", headers=auth).json()["can_manage_features"])
            listed = self.client.get("/api/admin/gym-features", headers=auth)
            self.assertEqual(listed.status_code, 200, listed.text)
            self.assertIn(gym_id, [row["id"] for row in listed.json()])
            on = self.client.put(f"/api/admin/gym-features/{gym_id}", json={"handouts_enabled": True}, headers=auth)
            self.assertEqual((on.status_code, on.json()["handouts_enabled"]), (200, True))
            self.assertEqual(self.client.put("/api/admin/gym-features/999999", json={"handouts_enabled": True}, headers=auth).status_code, 404)
        self.assertTrue(self.client.get("/api/gym/context", headers=auth).json()["handouts_enabled"])
        self.assertFalse(self.client.get("/api/gym/context", headers=other).json()["handouts_enabled"], "other gyms are untouched")

    # ---- descriptions ----------------------------------------------------------------------

    def test_a_coach_saves_a_description_and_another_gym_does_not_see_it(self):
        auth, _ = self._gym_coach()
        other, _ = self._gym_coach("Other")
        self._enable(auth)
        self._enable(other)
        exercise = self._exercise(auth)
        saved = self.client.put(f"/api/handouts/descriptions/{exercise['id']}", json={
            "text": "  Stand tall.\r\nSit back.  ", "image_url": "https://example.com/squat.jpg",
        }, headers=auth)
        self.assertEqual(saved.status_code, 200, saved.text)
        self.assertEqual(saved.json()["text"], "Stand tall.\nSit back.")
        self.assertIsNotNone(saved.json()["approved_at"])
        mine = self.client.get("/api/handouts/descriptions", headers=auth).json()
        self.assertEqual([(row["exercise_id"], row["image_url"]) for row in mine["rows"]], [(exercise["id"], "https://example.com/squat.jpg")])
        # The exercise list is shared; each gym words its own handouts.
        self.assertEqual(self.client.get("/api/handouts/descriptions", headers=other).json()["rows"], [])

        self.assertEqual(self.client.put(f"/api/handouts/descriptions/{exercise['id']}", json={"image_url": "javascript:alert(1)"}, headers=auth).status_code, 400)
        self.assertEqual(self.client.put(f"/api/handouts/descriptions/{exercise['id']}", json={"text": "x" * 1300}, headers=auth).status_code, 400)
        self.assertEqual(self.client.put("/api/handouts/descriptions/999999", json={"text": "x"}, headers=auth).status_code, 404)
        # Leaving a field out keeps it; an empty text removes the description.
        kept = self.client.put(f"/api/handouts/descriptions/{exercise['id']}", json={"image_url": ""}, headers=auth).json()
        self.assertEqual((kept["text"], kept["image_url"]), ("Stand tall.\nSit back.", ""))
        cleared = self.client.put(f"/api/handouts/descriptions/{exercise['id']}", json={"text": ""}, headers=auth).json()
        self.assertEqual((cleared["text"], cleared["approved_at"]), ("", None))

    def test_an_athlete_cannot_read_or_write_descriptions(self):
        auth, team_id = self._gym_coach()
        self._enable(auth)
        exercise = self._exercise(auth)
        reg = self.client.post("/api/auth/register", json={
            "name": "Ann", "email": f"ann.{self.stamp}@example.com", "username": f"ann_{self.stamp}", "password": "Password123!", "role": "athlete",
        })
        athlete = self._auth(reg.json()["access_token"])
        self.assertEqual(self.client.get("/api/handouts/descriptions", headers=athlete).status_code, 403)
        self.assertEqual(self.client.put(f"/api/handouts/descriptions/{exercise['id']}", json={"text": "x"}, headers=athlete).status_code, 403)

    # ---- AI drafts -------------------------------------------------------------------------

    def test_a_draft_waits_for_a_coach_and_saving_approves_it(self):
        auth, _ = self._gym_coach()
        self._enable(auth)
        exercise = self._exercise(auth, default_notes="Elbows inside knees")
        res, fake = self._draft(auth, exercise["id"])
        self.assertEqual(res.status_code, 200, res.text)
        row = res.json()
        self.assertEqual((row["draft"], row["text"], row["approved_at"]), (STEPS, "", None), "a draft is not the text that prints")
        self.assertEqual((row["drafts_used"], row["drafts_cap"]), (1, settings.AI_DRAFTS_PER_DAY))
        sent = fake.calls[0]
        self.assertEqual(sent["url"], "https://api.openai.com/v1/chat/completions")
        self.assertEqual(sent["headers"]["Authorization"], "Bearer sk-test")
        self.assertEqual(sent["json"]["model"], settings.OPENAI_MODEL)
        asked = sent["json"]["messages"][1]["content"]
        self.assertIn(exercise["name"], asked)
        self.assertIn("Elbows inside knees", asked, "the coach's cues go with it")
        self.assertNotIn("@", asked, "no email address or anything about a person")

        listed = self.client.get("/api/handouts/descriptions", headers=auth).json()
        self.assertEqual((listed["ai_ready"], listed["rows"][0]["draft"]), (False, STEPS))
        # The coach edits it and saves: that is the approval, and the draft is done with.
        saved = self.client.put(f"/api/handouts/descriptions/{exercise['id']}", json={"text": STEPS + " Slow down."}, headers=auth).json()
        self.assertEqual((saved["text"], saved["draft"]), (STEPS + " Slow down.", ""))
        self.assertIsNotNone(saved["approved_at"])

        # A later draft does not touch the approved text, and can be thrown away.
        self._draft(auth, exercise["id"], FakeOpenAI("1. Another way."))
        again = self.client.get("/api/handouts/descriptions", headers=auth).json()["rows"][0]
        self.assertEqual((again["text"], again["draft"]), (STEPS + " Slow down.", "1. Another way."))
        dropped = self.client.put(f"/api/handouts/descriptions/{exercise['id']}", json={"discard_draft": True}, headers=auth).json()
        self.assertEqual((dropped["text"], dropped["draft"]), (STEPS + " Slow down.", ""))

    def test_no_key_no_drafts(self):
        auth, _ = self._gym_coach()
        self._enable(auth)
        exercise = self._exercise(auth)
        with mock.patch.object(settings, "OPENAI_API_KEY", ""):
            res = self.client.post(f"/api/handouts/descriptions/{exercise['id']}/draft", headers=auth)
            self.assertEqual(res.status_code, 503)
            self.assertFalse(self.client.get("/api/gym/context", headers=auth).json()["ai_drafts_ready"])
            # Writing by hand needs no key.
            self.assertEqual(self.client.put(f"/api/handouts/descriptions/{exercise['id']}", json={"text": "By hand."}, headers=auth).status_code, 200)

    def test_a_gym_gets_so_many_drafts_a_day_and_failures_count(self):
        auth, _ = self._gym_coach()
        other, _ = self._gym_coach("Other")
        self._enable(auth)
        self._enable(other)
        exercise = self._exercise(auth)
        first, _ = self._draft(auth, exercise["id"], AI_DRAFTS_PER_DAY=2)
        self.assertEqual(first.status_code, 200)
        # The model's service failing still spends one: a fault cannot loop for free.
        failed, _ = self._draft(auth, exercise["id"], FakeOpenAI(status=500), AI_DRAFTS_PER_DAY=2)
        self.assertEqual(failed.status_code, 502)
        self.assertNotIn("nope", failed.text, "the service's own words are not passed on")
        third, fake = self._draft(auth, exercise["id"], AI_DRAFTS_PER_DAY=2)
        self.assertEqual(third.status_code, 429)
        self.assertIn("tomorrow", third.json()["detail"])
        self.assertEqual(fake.calls, [], "past the cap nothing is sent")
        # Another gym has its own count.
        theirs, _ = self._draft(other, exercise["id"], AI_DRAFTS_PER_DAY=2)
        self.assertEqual(theirs.status_code, 200)
        # A new day starts the count again.
        with mock.patch.object(handouts, "_today", return_value="2999-01-01"):
            fresh, _ = self._draft(auth, exercise["id"], AI_DRAFTS_PER_DAY=2)
        self.assertEqual((fresh.status_code, fresh.json()["drafts_used"]), (200, 1))

    def test_an_unsure_model_writes_nothing(self):
        auth, _ = self._gym_coach()
        self._enable(auth)
        exercise = self._exercise(auth, "General Dynamic Mobility - Nish")
        res, _ = self._draft(auth, exercise["id"], FakeOpenAI("UNSURE"))
        self.assertEqual(res.status_code, 422)
        self.assertIn("could not tell", res.json()["detail"])
        self.assertEqual(self.client.get("/api/handouts/descriptions", headers=auth).json()["rows"], [])
        note = self.client.post("/api/exercises", json={"name": f"Reminder {uuid.uuid4().hex[:8]}", "category": "Notes"}, headers=auth).json()
        refused, fake = self._draft(auth, note["id"])
        self.assertEqual(refused.status_code, 400)
        self.assertEqual(fake.calls, [])


if __name__ == "__main__":
    unittest.main()
