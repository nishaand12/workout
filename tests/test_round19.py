"""Round 19: three picture links on a handout description, and quick add (say or type exercises)."""
import json
import unittest
import uuid
from unittest import mock

try:
    import test_handouts as th
except ImportError:  # run as tests.test_round19
    from tests import test_handouts as th

from app import quick_add  # noqa: E402
from app.config import settings  # noqa: E402
from app.database import SessionLocal  # noqa: E402
from app.models import Gym  # noqa: E402


# The handout tests' helpers (a gym with handouts on, an exercise), without their tests.
_HandoutHelpers = type("_HandoutHelpers", (th._Helpers,), {
    name: value for name, value in vars(th.HandoutTests).items() if not name.startswith("test_")
})


class PictureLinkTests(_HandoutHelpers, unittest.TestCase):

    def test_a_description_keeps_three_picture_links(self):
        auth, _ = self._gym_coach()
        self._enable(auth)
        exercise = self._exercise(auth)
        url = f"/api/handouts/descriptions/{exercise['id']}"
        saved = self.client.put(url, json={
            "text": "Sit back.", "image_url": "https://example.com/start.jpg",
            "image_mid_url": "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view?usp=sharing",
            "image_end_url": "https://example.com/end.jpg",
        }, headers=auth)
        self.assertEqual(saved.status_code, 200, saved.text)
        row = self.client.get("/api/handouts/descriptions", headers=auth).json()["rows"][0]
        self.assertEqual(
            (row["image_url"], row["image_mid_url"], row["image_end_url"]),
            ("https://example.com/start.jpg", "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view?usp=sharing", "https://example.com/end.jpg"),
        )
        # A field left out is not changed; an empty one is cleared.
        kept = self.client.put(url, json={"image_mid_url": ""}, headers=auth).json()
        self.assertEqual((kept["text"], kept["image_url"], kept["image_mid_url"], kept["image_end_url"]),
                         ("Sit back.", "https://example.com/start.jpg", "", "https://example.com/end.jpg"))
        for field in ("image_mid_url", "image_end_url"):
            self.assertEqual(self.client.put(url, json={field: "http://example.com/a.jpg"}, headers=auth).status_code, 400)

    def test_a_row_with_only_a_later_picture_is_listed(self):
        auth, _ = self._gym_coach()
        self._enable(auth)
        exercise = self._exercise(auth)
        self.client.put(f"/api/handouts/descriptions/{exercise['id']}", json={"image_end_url": "https://example.com/end.jpg"}, headers=auth)
        rows = self.client.get("/api/handouts/descriptions", headers=auth).json()["rows"]
        self.assertEqual([(row["exercise_id"], row["image_end_url"]) for row in rows], [(exercise["id"], "https://example.com/end.jpg")])


def _blank(**values):
    row = {"exercise": "", "said": "", "sets": "", "reps": "", "load": "", "rest": "", "time": "", "distance": "",
           "intensity": "", "intensity_kind": "", "tempo": "", "note": ""}
    row.update(values)
    return row


class QuickAddTests(th._Helpers, unittest.TestCase):

    def _exercise(self, auth, name, category="Strength"):
        made = self.client.post("/api/exercises", json={"name": name, "category": category}, headers=auth)
        self.assertEqual(made.status_code, 201, made.text)
        return made.json()

    def _gym_coach(self, label="Coach", quick_add=True):
        auth, team = super()._gym_coach(label)
        if quick_add:
            gym_id = self.client.get("/api/gym/context", headers=auth).json()["gym_id"]
            with SessionLocal() as db:
                db.query(Gym).filter(Gym.id == gym_id).update({"quick_add_enabled": True})
                db.commit()
        return auth, team

    def test_quick_add_is_off_until_the_app_owner_turns_it_on(self):
        auth, _ = self._gym_coach(quick_add=False)
        gym_id = self.client.get("/api/gym/context", headers=auth).json()["gym_id"]
        res, fake = self._ask(auth, "squat")
        self.assertEqual((res.status_code, len(fake.calls)), (403, 0))
        self.assertEqual(self.client.put(f"/api/admin/gym-features/{gym_id}", json={"quick_add_enabled": True}, headers=auth).status_code, 403)
        me = self.client.get("/api/auth/me", headers=auth).json()
        with mock.patch.multiple(settings, SUPER_ADMIN_EMAILS=frozenset({me["email"].lower()}), OPENAI_API_KEY="sk-test"):
            self.assertFalse(self.client.get("/api/gym/context", headers=auth).json()["quick_add_enabled"])
            on = self.client.put(f"/api/admin/gym-features/{gym_id}", json={"quick_add_enabled": True}, headers=auth)
            self.assertEqual(on.status_code, 200, on.text)
            # The other switch is left as it was.
            self.assertEqual((on.json()["quick_add_enabled"], on.json()["handouts_enabled"]), (True, False))
            self.assertTrue(self.client.get("/api/gym/context", headers=auth).json()["quick_add_enabled"])
            off = self.client.put(f"/api/admin/gym-features/{gym_id}", json={"handouts_enabled": True}, headers=auth).json()
            self.assertEqual((off["quick_add_enabled"], off["handouts_enabled"]), (True, True))
        res, _ = self._ask(auth, "squat")
        self.assertEqual(res.status_code, 200, res.text)
        mine = [g for g in self._features(auth, me["email"]) if g["id"] == gym_id][0]
        self.assertEqual(mine["quick_adds_used"], 1)
        # On for the gym but with no AI service, the build screen does not show it.
        with mock.patch.object(settings, "OPENAI_API_KEY", ""):
            self.assertFalse(self.client.get("/api/gym/context", headers=auth).json()["quick_add_enabled"])

    def _features(self, auth, email):
        with mock.patch.object(settings, "SUPER_ADMIN_EMAILS", frozenset({email.lower()})):
            return self.client.get("/api/admin/gym-features", headers=auth).json()

    def _ask(self, auth, text, reply=None, fake=None, **config):
        fake = fake or th.FakeOpenAI(reply=json.dumps(reply if reply is not None else {"items": []}))
        with mock.patch.multiple(settings, OPENAI_API_KEY="sk-test", **config), mock.patch("app.quick_add.httpx.Client", fake):
            return self.client.post("/api/build/quick-add", json={"text": text}, headers=auth), fake

    def test_what_was_said_comes_back_as_library_exercises(self):
        auth, _ = self._gym_coach()
        tag = uuid.uuid4().hex[:8]
        squat = self._exercise(auth, f"Back Squat {tag}")["name"]
        self._exercise(auth, f"Check in {tag}", category="Questionnaire")
        res, fake = self._ask(auth, "  back squat five by five\n at 100, and a zercher carry ", {"items": [
            _blank(exercise=squat.upper(), said="back squat", sets="5", reps="5", load="100", rest="90 seconds", intensity="8", intensity_kind="RPE", note="Belt on"),
            _blank(exercise="Deadlift That Is Not There", said="zercher carry", sets="lots", distance="20 m", intensity_kind="rpe"),
            _blank(),
            "junk",
        ]})
        self.assertEqual(res.status_code, 200, res.text)
        body = res.json()
        first, second = body["items"]
        self.assertEqual((first["name"], first["known"], first["sets"], first["reps"], first["load"], first["rest"]), (squat, True, "5", "5", "100", "90"))
        self.assertEqual((first["intensity"], first["intensity_kind"], first["note"]), ("8", "rpe", "Belt on"))
        # A name the library does not hold is never passed off as one that it does.
        self.assertEqual((second["name"], second["known"], second["sets"], second["distance"], second["intensity_kind"]), ("zercher carry", False, "", "20 m", ""))
        self.assertEqual((body["used"], body["cap"]), (1, settings.AI_QUICK_ADDS_PER_DAY))
        # The model is sent the coach's words and the library's exercise names, and no questionnaire.
        sent = fake.calls[0]["json"]
        asked = sent["messages"][1]["content"]
        self.assertIn("back squat five by five at 100, and a zercher carry", asked)
        self.assertIn(squat, asked)
        self.assertNotIn(f"Check in {tag}", asked)
        self.assertEqual(sent["response_format"], {"type": "json_object"})

    def test_another_gyms_exercise_is_not_offered(self):
        mine, _ = self._gym_coach()
        theirs, _ = self._gym_coach("Other")
        with mock.patch.object(settings, "SHARED_LIBRARY_OPEN", False):
            private = self._exercise(theirs, f"Their Secret Lift {uuid.uuid4().hex[:8]}")["name"]
        res, fake = self._ask(mine, "their secret lift", {"items": [_blank(exercise=private, said="their secret lift")]})
        self.assertEqual(res.status_code, 200, res.text)
        self.assertNotIn(private, fake.calls[0]["json"]["messages"][1]["content"])
        self.assertEqual([(row["name"], row["known"]) for row in res.json()["items"]], [("their secret lift", False)])

    def test_only_a_coach_with_the_ai_set_up_may_ask(self):
        auth, _ = self._gym_coach()
        with mock.patch.object(settings, "OPENAI_API_KEY", ""):
            self.assertEqual(self.client.post("/api/build/quick-add", json={"text": "squat"}, headers=auth).status_code, 503)
        self.assertEqual(self.client.post("/api/build/quick-add", json={"text": "squat"}).status_code, 401)
        res, fake = self._ask(auth, "   ")
        self.assertEqual((res.status_code, len(fake.calls)), (400, 0))
        res, fake = self._ask(auth, "squat " * 200)
        self.assertEqual((res.status_code, len(fake.calls)), (400, 0))

    def test_a_gym_gets_so_many_a_day_and_failures_count(self):
        auth, _ = self._gym_coach()
        res, _ = self._ask(auth, "squat", fake=th.FakeOpenAI(status=500), AI_QUICK_ADDS_PER_DAY=2)
        self.assertEqual(res.status_code, 502)
        res, _ = self._ask(auth, "squat", fake=th.FakeOpenAI(reply="not json"), AI_QUICK_ADDS_PER_DAY=2)
        self.assertEqual(res.status_code, 502)
        res, fake = self._ask(auth, "squat", AI_QUICK_ADDS_PER_DAY=2)
        self.assertEqual((res.status_code, len(fake.calls)), (429, 0))

    def test_a_reply_in_a_code_fence_is_read(self):
        auth, _ = self._gym_coach()
        name = self._exercise(auth, f"Push Up {uuid.uuid4().hex[:8]}")["name"]
        fenced = "```json\n" + json.dumps({"items": [_blank(said=name, reps="8, 6, 4", time="30s")]}) + "\n```"
        res, _ = self._ask(auth, "push up", fake=th.FakeOpenAI(reply=fenced))
        self.assertEqual(res.status_code, 200, res.text)
        # The model left `exercise` empty, but what was said is a library name exactly.
        self.assertEqual([(row["name"], row["known"], row["reps"], row["time"]) for row in res.json()["items"]], [(name, True, "8, 6, 4", "30")])


if __name__ == "__main__":
    unittest.main()
