"""Round 16: a workout reminder time for each athlete, set by their coach in Manage Users."""
import unittest
from datetime import datetime

try:
    import test_round14_15 as r14
except ImportError:  # run as tests.test_round16
    from tests import test_round14_15 as r14

from app import crud  # noqa: E402
from app.database import SessionLocal  # noqa: E402
from app.models import User  # noqa: E402

TORONTO, at_local = r14.TORONTO, r14.at_local

_ReminderHelpers = type("_ReminderHelpers", (), {
    name: value for name, value in vars(r14.ReminderTests).items() if not name.startswith("test_")
})


class AthleteReminderTimeTests(_ReminderHelpers, r14._Base):

    def _set(self, auth, athlete, time, tz=None, status=200):
        body = {"time": time}
        if tz:
            body["tz"] = tz
        res = self.client.put(f"/api/gym/athletes/{athlete['user']['id']}/reminder", json=body, headers=auth)
        self.assertEqual(res.status_code, status, res.text)
        return res.json()

    def _today_workout(self, auth, athlete, title="Leg day"):
        self._workout_on(auth, athlete["user"]["calendar_id"], datetime.now(TORONTO).date().isoformat(), title)

    def test_an_athlete_with_their_own_time_is_reminded_then_and_not_at_the_coachs(self):
        auth, team_id = self._gym_coach()
        early, _ = self._athlete(auth, team_id, "Ada")
        usual, _ = self._athlete(auth, team_id, "Ben")
        for person in (early, usual):
            self._today_workout(auth, person)
        self._reminders_on(auth, time="09:00")
        self.assertEqual(self._set(auth, early, "6:30")["reminder_time"], "06:30")

        _, sent = self._run(at_local(6, 35))
        self.assertEqual([m["to"] for m in sent], [early["user"]["email"]])
        _, sent = self._run(at_local(9, 5))
        self.assertEqual([m["to"] for m in sent], [usual["user"]["email"]], "the early athlete is not sent a second one")

    def test_a_later_time_is_not_sent_at_the_coachs_time(self):
        auth, team_id = self._gym_coach()
        late, _ = self._athlete(auth, team_id, "Cal")
        self._today_workout(auth, late)
        self._reminders_on(auth, time="09:00")
        self._set(auth, late, "16:00")
        _, sent = self._run(at_local(9, 5))
        self.assertEqual(sent, [])
        _, sent = self._run(at_local(16, 10))
        self.assertEqual([m["to"] for m in sent], [late["user"]["email"]])
        _, again = self._run(at_local(16, 25))
        self.assertEqual(again, [], "once a day")

    def test_an_own_time_goes_out_with_the_coachs_general_reminders_off(self):
        auth, team_id = self._gym_coach()
        only, _ = self._athlete(auth, team_id, "Dee")
        other, _ = self._athlete(auth, team_id, "Eli")
        for person in (only, other):
            self._today_workout(auth, person)
        saved = self._set(auth, only, "07:15", tz="America/Toronto")
        self.assertEqual(saved["tz"], "America/Toronto")
        _, sent = self._run(at_local(7, 20))
        self.assertEqual([m["to"] for m in sent], [only["user"]["email"]])

    def test_off_means_no_reminder_and_empty_goes_back_to_the_coachs_time(self):
        auth, team_id = self._gym_coach()
        quiet, _ = self._athlete(auth, team_id, "Fay")
        self._today_workout(auth, quiet)
        self._reminders_on(auth, time="09:00")
        self.assertEqual(self._set(auth, quiet, "off")["reminder_time"], "off")
        _, sent = self._run(at_local(9, 5))
        self.assertEqual(sent, [])
        self.assertEqual(self._set(auth, quiet, "")["reminder_time"], "")
        _, sent = self._run(at_local(9, 20))
        self.assertEqual([m["to"] for m in sent], [quiet["user"]["email"]])

    def test_the_athlete_can_still_stop_their_own_and_it_skips_a_rest_day(self):
        auth, team_id = self._gym_coach()
        stopper, _ = self._athlete(auth, team_id, "Gus")
        rested, _ = self._athlete(auth, team_id, "Hal")
        self._today_workout(auth, stopper)
        for person in (stopper, rested):
            self._set(auth, person, "08:00")
        db = SessionLocal()
        try:
            from app import links
            links.stop_reminders(db, db.query(User).filter(User.id == stopper["user"]["id"]).one())
        finally:
            db.close()
        _, sent = self._run(at_local(8, 5))
        self.assertEqual(sent, [])

    def test_the_time_is_checked_shown_in_the_roster_and_kept_to_the_coachs_own_athletes(self):
        auth, team_id = self._gym_coach()
        mine, _ = self._athlete(auth, team_id, "Ivy")
        for bad in ("25:00", "7", "noon", "07:75"):
            self._set(auth, mine, bad, status=400)
        self._set(auth, mine, "07:45")
        people = self.client.get("/api/gym/context", headers=auth).json()["athletes"]
        row = next(p for p in people if p["id"] == mine["user"]["id"])
        self.assertEqual(row["reminder_time"], "07:45")
        other_auth, _ = self._gym_coach("Rival")
        res = self.client.put(f"/api/gym/athletes/{mine['user']['id']}/reminder", json={"time": "06:00"}, headers=other_auth)
        self.assertIn(res.status_code, (403, 404), res.text)

    def test_a_coach_who_never_turned_reminders_on_gets_the_zone_they_set_a_time_from(self):
        auth, team_id = self._gym_coach()
        west, _ = self._athlete(auth, team_id, "Jon")
        self.assertEqual(self._set(auth, west, "07:00", tz="America/Vancouver")["tz"], "America/Vancouver")
        prefs = self.client.get("/api/notifications/settings", headers=auth).json()["prefs"]
        self.assertEqual((prefs["reminder"]["on"], prefs["reminder"]["tz"]), (False, "America/Vancouver"))
        # With general reminders on, the coach's chosen zone is left alone.
        self._reminders_on(auth, time="09:00")
        self.assertEqual(self._set(auth, west, "07:30", tz="America/Vancouver")["tz"], "America/Toronto")


PIXEL = ("data:image/png;base64,"
         "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==")


class GymLogoTests(r14._Base):

    def test_an_admin_sets_the_logo_and_everyone_in_the_gym_sees_it(self):
        auth, team_id = self._gym_coach()
        self.assertEqual(self.client.get("/api/gym/brand", headers=auth).json()["logo"], "")
        saved = self.client.put("/api/gym/brand", json={"logo": PIXEL}, headers=auth)
        self.assertEqual(saved.status_code, 200, saved.text)
        self.assertEqual(saved.json()["logo"], PIXEL)
        self.assertTrue(saved.json()["gym_name"].startswith("Gym "))

        athlete, _ = self._athlete(auth, team_id, "Kit")
        token = crud.create_access_token(athlete["user"]["id"], "athlete")
        seen = self.client.get("/api/gym/brand", headers=self._auth(token))
        self.assertEqual(seen.json()["logo"], PIXEL)
        # An athlete cannot change it.
        denied = self.client.put("/api/gym/brand", json={"logo": ""}, headers=self._auth(token))
        self.assertEqual(denied.status_code, 403, denied.text)

        # Another gym has its own, and removing ours leaves theirs.
        other, _ = self._gym_coach("Rival")
        self.assertEqual(self.client.get("/api/gym/brand", headers=other).json()["logo"], "")
        self.assertEqual(self.client.put("/api/gym/brand", json={"logo": ""}, headers=auth).json()["logo"], "")

    def test_only_a_small_real_image_is_taken(self):
        auth, _ = self._gym_coach()
        for bad in ("https://example.com/logo.png", "data:image/svg+xml;base64,PHN2Zy8+", "data:image/png;base64,not base64!",
                    "data:image/png;base64," + "A" * 300_000):
            res = self.client.put("/api/gym/brand", json={"logo": bad}, headers=auth)
            self.assertEqual(res.status_code, 400, bad[:40])
        self.assertEqual(self.client.get("/api/gym/brand", headers=auth).json()["logo"], "")

    def test_the_brand_needs_a_sign_in(self):
        self.assertEqual(self.client.get("/api/gym/brand", headers={"Authorization": ""}).status_code, 401)


if __name__ == "__main__":
    unittest.main()
