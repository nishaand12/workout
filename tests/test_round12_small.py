"""Round 12, smaller things: a new athlete's welcome email carries a temporary password they can
sign in with, and anyone signed in can change their password."""
import unittest
import uuid
from datetime import timedelta
from unittest import mock

try:
    import test_round10 as r10
except ImportError:  # run as tests.test_round12_small
    from tests import test_round10 as r10

from app import crud, notify  # noqa: E402
from app.config import settings  # noqa: E402

FakeResponse, FakeSupabase, configured = r10.FakeResponse, r10.FakeSupabase, r10.configured

# The helpers from Round 10's tests, without running its tests a second time.
_Helpers = type("_Helpers", (), {
    name: value for name, value in vars(r10.Round10Tests).items() if not name.startswith("test_")
})


class Round12SmallTests(_Helpers, unittest.TestCase):

    def _login(self, email, password):
        return self.client.post("/api/auth/login", json={"email_or_username": email, "password": password})

    def _add(self, auth, team_id, name="Ava"):
        email = f"{name.lower()}.{self.stamp}@example.com"
        fake = FakeSupabase({"invite": FakeResponse(200, {"id": "uid-1"})})
        with configured(), mock.patch("app.crud.httpx.Client", fake):
            made = self.client.post("/api/gym/athletes", json={
                "name": name, "email": email, "team_id": team_id, "redirect_to": "https://app.example.com/",
            }, headers=auth)
        self.assertEqual(made.status_code, 201, made.text)
        return email, made.json(), fake

    def test_the_invite_carries_the_password_the_athlete_signs_in_with(self):
        auth, team_id = self._gym_coach()
        email, body, fake = self._add(auth, team_id)
        password = body["temporary_password"]
        self.assertTrue(password)
        self.assertEqual(body["invite_status"], "sent")
        # Sent on creation, with the password and the sign-in address for the email template.
        data = fake.calls[0]["json"]["data"]
        self.assertEqual(data["temp_password"], password)
        self.assertEqual(data["sign_in_url"], "https://app.example.com/")
        self.assertEqual(len(fake.calls), 1)
        # Once the email is written, the password does not stay on the Supabase account.
        self.assertTrue(fake.puts[0]["url"].endswith("/auth/v1/admin/users/uid-1"))
        self.assertEqual(fake.puts[0]["json"], {"user_metadata": {"temp_password": None}})

        signed_in = self._login(email, password)
        self.assertEqual(signed_in.status_code, 200, signed_in.text)
        self.assertTrue(signed_in.json()["user"]["password_is_temporary"])

    def test_wourkouts_own_email_is_used_when_it_is_set_up(self):
        auth, team_id = self._gym_coach()
        email = f"bo.{self.stamp}@example.com"
        sent = []
        fake = FakeSupabase({})
        with mock.patch.multiple(settings, RESEND_API_KEY="key", NOTIFY_FROM_EMAIL="wourkout <hi@example.com>", APP_URL="https://wourkout.example.com"), \
                mock.patch.object(notify, "send_email", side_effect=lambda to, subject, text, footer=True: sent.append((to, subject, text, footer)) or True), \
                configured(), mock.patch("app.crud.httpx.Client", fake):
            made = self.client.post("/api/gym/athletes", json={"name": "Bo Lin", "email": email, "team_id": team_id}, headers=auth)
        body = made.json()
        self.assertEqual(body["invite_status"], "sent")
        self.assertIn("temporary password", body["invite_message"])
        self.assertEqual(fake.calls, [], "no Supabase invite as well")
        to, subject, text, footer = sent[0]
        self.assertEqual(to, email)
        self.assertIn("Hi Bo,", text)
        self.assertIn(f"Email: {email}", text)
        self.assertIn(f"Temporary password: {body['temporary_password']}", text)
        self.assertIn("https://wourkout.example.com", text)
        self.assertFalse(footer)

    def test_changing_the_password_needs_the_current_one(self):
        auth, team_id = self._gym_coach()
        email, body, _ = self._add(auth, team_id, "Cy")
        temp = body["temporary_password"]
        mine = {"Authorization": f"Bearer {self._login(email, temp).json()['access_token']}"}

        self.assertEqual(self.client.post("/api/auth/change-password", json={"current_password": temp, "new_password": "abc"}, headers=mine).status_code, 400)
        wrong = self.client.post("/api/auth/change-password", json={"current_password": "nope", "new_password": "My-own-pass1"}, headers=mine)
        self.assertEqual(wrong.status_code, 400, wrong.text)
        self.assertEqual(self.client.post("/api/auth/change-password", json={"current_password": temp, "new_password": "My-own-pass1"}).status_code, 401)

        done = self.client.post("/api/auth/change-password", json={"current_password": temp, "new_password": "My-own-pass1"}, headers=mine)
        self.assertEqual(done.status_code, 200, done.text)
        self.assertEqual(self._login(email, temp).status_code, 401)
        again = self._login(email, "My-own-pass1")
        self.assertEqual(again.status_code, 200)
        self.assertFalse(again.json()["user"]["password_is_temporary"])

    def test_a_person_changes_their_own_name_and_units_and_nothing_else(self):
        auth, team_id = self._gym_coach()
        email, body, _ = self._add(auth, team_id, "Ed")
        mine = {"Authorization": f"Bearer {self._login(email, body['temporary_password']).json()['access_token']}"}

        saved = self.client.put("/api/auth/me", json={"name": "  Eddie Vale ", "load_unit": "LBS", "distance_unit": "miles", "role": "admin", "email": "x@example.com"}, headers=mine)
        self.assertEqual(saved.status_code, 200, saved.text)
        me = self.client.get("/api/auth/me", headers=mine).json()
        self.assertEqual((me["name"], me["load_unit"], me["distance_unit"]), ("Eddie Vale", "lbs", "mi"))
        self.assertEqual((me["email"], me["role"]), (email, "athlete"))

        # Only what is sent changes, and a name cannot be emptied.
        self.assertEqual(self.client.put("/api/auth/me", json={"load_unit": "kg"}, headers=mine).json()["name"], "Eddie Vale")
        self.assertEqual(self.client.put("/api/auth/me", json={"name": "  "}, headers=mine).status_code, 400)
        self.assertEqual(self.client.put("/api/auth/me", json={"name": "Nobody"}).status_code, 401)

    def test_sending_the_invite_again_gives_a_new_password_until_they_choose_their_own(self):
        auth, team_id = self._gym_coach()
        email, body, _ = self._add(auth, team_id, "Di")
        first = body["temporary_password"]
        athlete_id = body["user"]["id"]

        fake = FakeSupabase({"invite": FakeResponse(200, {"id": "uid-1"})})
        # An invite inside a minute of the last email is turned away, so this one is later.
        with configured(), mock.patch("app.crud.httpx.Client", fake), mock.patch.object(crud, "WELCOME_WAIT", timedelta(0)):
            again = self.client.post(f"/api/gym/athletes/{athlete_id}/invite", json={"redirect_to": "https://app.example.com/"}, headers=auth)
        self.assertEqual(again.status_code, 200, again.text)
        second = again.json()["temporary_password"]
        self.assertTrue(second and second != first)
        self.assertEqual(fake.calls[0]["json"]["data"]["temp_password"], second)
        self.assertEqual(self._login(email, first).status_code, 401)
        token = self._login(email, second).json()["access_token"]

        # Once the athlete has a password of their own, an invite never replaces it.
        mine = {"Authorization": f"Bearer {token}"}
        self.assertEqual(self.client.post("/api/auth/change-password", json={"current_password": second, "new_password": "Keep-this-1"}, headers=mine).status_code, 200)
        fake = FakeSupabase({"invite": FakeResponse(200, {"id": "uid-1"})})
        with configured(), mock.patch("app.crud.httpx.Client", fake):
            third = self.client.post(f"/api/gym/athletes/{athlete_id}/invite", json={}, headers=auth)
        self.assertIsNone(third.json()["temporary_password"])
        self.assertNotIn("temp_password", fake.calls[0]["json"]["data"])
        self.assertEqual(self._login(email, "Keep-this-1").status_code, 200)

    def test_a_new_coach_is_sent_their_sign_in_details_too(self):
        reg = self.client.post("/api/auth/register", json={
            "name": f"Admin {self.stamp}", "email": f"admin.{self.stamp}@example.com", "username": f"admin_{self.stamp}",
            "password": "Password123!", "role": "coach",
        })
        auth = self._auth(reg.json()["access_token"])
        self.assertEqual(self.client.post("/api/gyms", json={"name": f"Gym {self.stamp}"}, headers=auth).status_code, 201)
        fake = FakeSupabase({"invite": FakeResponse(200, {"id": "uid-2"})})
        with configured(), mock.patch("app.crud.httpx.Client", fake):
            made = self.client.post("/api/gym/coaches", json={"name": "Coach Two", "email": f"two.{uuid.uuid4().hex[:8]}@example.com"}, headers=auth)
        self.assertEqual(made.status_code, 201, made.text)
        self.assertEqual(made.json()["invite_status"], "sent")
        self.assertEqual(fake.calls[0]["json"]["data"]["temp_password"], made.json()["temporary_password"])


if __name__ == "__main__":
    unittest.main()
