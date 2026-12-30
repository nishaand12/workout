"""What a gym pays for wourkout: trials, plans, checkout, and what happens when a plan ends."""
import hashlib
import hmac
import json
import os
import sys
import tempfile
import time
import unittest
import uuid
from datetime import datetime, timedelta
from unittest import mock

_db = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_db.close()
os.environ["DATABASE_URL"] = f"sqlite:///{_db.name}"
os.environ["SEED_DATA_PATH"] = "/tmp/wourkout-no-seed.json"

import httpx  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app import handouts, notify, plans, quick_add  # noqa: E402
from app.config import settings  # noqa: E402
from app.database import Base, SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Gym, GymPlan, User, Workout, WorkoutAssignment  # noqa: E402

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "scripts"))
import stripe_setup  # noqa: E402

SECRET = "whsec_test"


class FakeStripe:
    """Keeps customers, subscriptions and payment pages the way Stripe does, enough for these tests."""

    def __init__(self):
        self.calls, self.subs, self.pages, self.prices = [], [], {}, {}
        for (plan, size), cents in stripe_setup.MONTHLY.items():
            key = plans.lookup_key(plan, size)
            self.prices[key] = {"id": f"price_{plan}_{size}", "unit_amount": cents, "currency": "cad", "lookup_key": key,
                                "product": f"prod_{plan}_{size}", "metadata": {"plan": plan, "athletes": str(size)}}
        self.missing = False

    def __call__(self, method, path, data=None, key=""):
        self.calls.append((method, path, data or {}))
        if path == "/v1/prices":
            return {"data": list(self.prices.values())}
        if path == "/v1/customers":
            return {"id": "cus_" + uuid.uuid4().hex[:8]}
        if path == "/v1/subscriptions":
            if self.missing:
                raise plans.StripeRefused("resource_missing", "No such customer")
            return {"data": [s for s in self.subs if s["customer"] == data["customer"]]}
        if path == "/v1/checkout/sessions":
            page = "cs_" + uuid.uuid4().hex[:8]
            self.pages[page] = data
            return {"id": page, "url": "https://checkout.stripe.test/" + page}
        if path.endswith("/expire"):
            return {}
        if path == "/v1/billing_portal/configurations":
            return {"data": [{"id": "bpc_other", "metadata": {}}, {"id": "bpc_ours", "metadata": {"app": "wourkout"}}]}
        if path == "/v1/billing_portal/sessions":
            return {"url": "https://billing.stripe.test/x"}
        raise AssertionError(path)

    def subscribe(self, customer, plan="basic", size=15, status="active", **extra):
        sub = {"id": "sub_" + uuid.uuid4().hex[:8], "customer": customer, "status": status, "created": len(self.subs),
               "items": {"data": [{"price": self.prices[plans.lookup_key(plan, size)], "current_period_end": int(time.time()) + 30 * 86400}]}, **extra}
        self.subs.append(sub)
        return sub

    def made(self, path):
        return [data for method, called, data in self.calls if called == path and method == "POST"]


class _Base(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        Base.metadata.create_all(bind=engine)
        cls.client = TestClient(app)

    def setUp(self):
        self.stamp = uuid.uuid4().hex[:10]
        self.stripe = FakeStripe()
        self.sent = []
        plans._prices.update(at=0.0, rows={})
        plans._portal.update(id="", key="")

        def send(to, subject, text, footer=True):
            self.sent.append((to, subject, text))
            return True

        for patch in (
            mock.patch.multiple(settings, STRIPE_SECRET_KEY="sk_test_x", STRIPE_WEBHOOK_SECRET=SECRET, APP_URL="https://w.example.com",
                                OPENAI_API_KEY="k", RESEND_API_KEY="k", NOTIFY_FROM_EMAIL="w <w@example.com>", CRON_SECRET="cron"),
            mock.patch.object(plans, "stripe", self.stripe),
            mock.patch.object(notify, "send_email", side_effect=send),
        ):
            patch.start()
            self.addCleanup(patch.stop)

    def _register(self, name, role):
        email = f"{name.lower()}.{uuid.uuid4().hex[:8]}@example.com"
        res = self.client.post("/api/auth/register", json={"name": name, "email": email, "password": "Password123!", "role": role})
        self.assertEqual(res.status_code, 201, res.text)
        return {"id": res.json()["user"]["id"], "email": email, "auth": {"Authorization": f"Bearer {res.json()['access_token']}"}}

    def _gym(self):
        """A founder who is the gym's admin and also coaches a group in it."""
        admin = self._register("Ana", "coach")
        res = self.client.post("/api/gyms", json={"name": f"Gym {self.stamp}"}, headers=admin["auth"])
        self.assertEqual(res.status_code, 201, res.text)
        admin["gym"] = res.json()["gym_id"]
        with SessionLocal() as db:
            db.get(User, admin["id"]).is_coach = True
            db.commit()
        admin["team"] = self.client.post("/api/groups", json={"name": "Team"}, headers=admin["auth"]).json()["id"]
        return admin

    def _athletes(self, gym, count, active=True):
        ids = []
        with SessionLocal() as db:
            for n in range(count):
                user = User(name=f"A{n}", email=f"a{uuid.uuid4().hex}@example.com", role="athlete", is_athlete=True, gym_id=gym["gym"], team_id=gym["team"])
                db.add(user)
                db.flush()
                ids.append(user.id)
                if active:
                    self._plan_for(db, gym, user.id)
            db.commit()
        return ids

    def _plan_for(self, db, gym, user_id, days_ago=1):
        workout = Workout(title="W", gym_id=gym["gym"])
        db.add(workout)
        db.flush()
        day = (datetime.utcnow() - timedelta(days=days_ago)).date().isoformat()
        db.add(WorkoutAssignment(workout_id=workout.id, user_id=user_id, scheduled_date=day))

    def _set(self, gym, **values):
        with SessionLocal() as db:
            row = db.get(GymPlan, gym["gym"])
            for key, value in values.items():
                setattr(row, key, value)
            db.commit()

    def _row(self, gym):
        with SessionLocal() as db:
            row = db.get(GymPlan, gym["gym"])
            db.expunge_all()
            return row

    def _end_trial(self, gym):
        self._set(gym, trial_ends_at=datetime.utcnow() - timedelta(days=1))

    def _customer(self, gym):
        customer = "cus_" + uuid.uuid4().hex[:8]
        self._set(gym, customer_id=customer)
        return customer

    def _event(self, customer, secret=SECRET, at=None):
        payload = json.dumps({"type": "customer.subscription.updated", "data": {"object": {"customer": customer}}}).encode()
        stamp = str(int(at or time.time()))
        sign = hmac.new(secret.encode(), stamp.encode() + b"." + payload, hashlib.sha256).hexdigest()
        return self.client.post("/api/stripe/webhook", content=payload, headers={"Stripe-Signature": f"t={stamp},v0=bad,v1={sign}"})

    def _plan(self, who):
        return self.client.get("/api/plan", headers=who["auth"]).json()

    def _group(self, who):
        return self.client.post("/api/groups", json={"name": "New " + uuid.uuid4().hex[:6]}, headers=who["auth"])

    def _context(self, who):
        return self.client.get("/api/gym/context", headers=who["auth"]).json()


class SwitchedOffTests(_Base):
    def test_without_the_keys_nothing_changes(self):
        with mock.patch.object(settings, "STRIPE_WEBHOOK_SECRET", ""):
            gym = self._gym()
            self.assertIsNone(self._row(gym))
            self.assertIsNone(self._plan(gym))
            context = self._context(gym)
            self.assertIsNone(context["plan"])
            # The app owner's own switches still decide.
            self.assertFalse(context["quick_add_enabled"])
            self.assertFalse(context["handouts_enabled"])
            self.assertEqual(self.client.get("/api/plan/options", headers=gym["auth"]).status_code, 404)
            self.assertEqual(self._event("cus_x").status_code, 404)
        # Switched on later, that gym is one of those that stay free, with everything.
        self.assertEqual(self._plan(gym)["standing"], "free")
        self.assertTrue(self._context(gym)["quick_add_enabled"])
        self.assertTrue(self._context(gym)["handouts_enabled"])
        self.assertEqual(self.client.post("/api/plan/checkout", json={"plan": "plus", "size": 15}, headers=gym["auth"]).status_code, 409)


class TrialTests(_Base):
    def test_a_new_gym_gets_a_plus_trial(self):
        gym = self._gym()
        plan = self._plan(gym)
        self.assertEqual(plan["standing"], "trial")
        left = datetime.fromisoformat(plan["trial_ends_at"].rstrip("Z")) - datetime.utcnow()
        self.assertAlmostEqual(left.total_seconds() / 86400, 14, delta=0.01)
        self.assertTrue(self._context(gym)["quick_add_enabled"])
        self.assertEqual(self._group(gym).status_code, 201)

    def test_after_the_trial_a_coach_can_look_but_not_change(self):
        gym = self._gym()
        athlete = self._register("Bo", "athlete")
        code = self.client.post("/api/join-codes", json={"kind": "team", "team_id": gym["team"]}, headers=gym["auth"]).json()["code"]
        self.assertEqual(self.client.post("/api/join-codes/redeem", json={"code": code}, headers=athlete["auth"]).status_code, 200)
        with SessionLocal() as db:
            self._plan_for(db, gym, athlete["id"], days_ago=0)
            db.commit()
            workout = db.query(WorkoutAssignment).filter_by(user_id=athlete["id"]).one().workout_id
        self._end_trial(gym)
        refused = self._group(gym)
        self.assertEqual(refused.status_code, 402)
        self.assertNotIn("$", refused.text)
        self.assertEqual(self._context(gym)["gym_id"], gym["gym"])
        self.assertEqual(self.client.get("/api/calendars", headers=gym["auth"]).status_code, 200)
        # Their own account still saves, and a person can always be removed.
        self.assertEqual(self.client.put("/api/auth/me", json={"name": "Ana B"}, headers=gym["auth"]).status_code, 200)
        # The athlete opens and logs what is planned.
        self.assertTrue(self.client.get("/api/my/schedule", headers=athlete["auth"]).json())
        self.assertLess(self.client.get(f"/api/sessions/active/{workout}", headers=athlete["auth"]).status_code, 400)
        self.assertEqual(self.client.post("/api/my/note", json={"workout_id": workout, "note": "Felt good"}, headers=athlete["auth"]).status_code, 200)
        # Nobody new joins.
        late = self._register("Cy", "athlete")
        self.assertEqual(self.client.post("/api/join-codes/redeem", json={"code": code}, headers=late["auth"]).status_code, 402)
        self.assertEqual(self.client.delete(f"/api/gym/athletes/{athlete['id']}", headers=gym["auth"]).status_code, 200)

    def test_only_an_admin_deals_with_the_plan(self):
        gym = self._gym()
        coach = self._register("Dee", "coach")
        with SessionLocal() as db:
            db.get(User, coach["id"]).gym_id = gym["gym"]
            db.commit()
        self.assertFalse(self._plan(coach)["can_manage"])
        for method, url, body in (("get", "/api/plan/options", None), ("post", "/api/plan/checkout", {"plan": "plus", "size": 15}),
                                  ("post", "/api/plan/portal", None), ("post", "/api/plan/refresh", None)):
            res = self.client.request(method, url, json=body, headers=coach["auth"])
            self.assertEqual(res.status_code, 403, url)
        athlete = self._register("Eli", "athlete")
        self.assertEqual(self.client.get("/api/plan", headers=athlete["auth"]).status_code, 403)


class CheckoutTests(_Base):
    def _buy(self, gym, plan="plus", size=50):
        return self.client.post("/api/plan/checkout", json={"plan": plan, "size": size}, headers=gym["auth"])

    def test_options_come_from_stripe(self):
        gym = self._gym()
        self._athletes(gym, 16)
        got = self.client.get("/api/plan/options", headers=gym["auth"]).json()
        self.assertEqual(got["active_athletes"], 16)
        self.assertEqual({(o["plan"], o["size"]): o["cents"] for o in got["options"]}, stripe_setup.MONTHLY)
        self.assertEqual({o["currency"] for o in got["options"]}, {"CAD"})
        self.assertEqual({o["size"] for o in got["options"] if not o["fits"]}, {15})

    def test_paying_in_a_trial_keeps_the_rest_of_it(self):
        gym = self._gym()
        self.assertEqual(self._buy(gym).status_code, 200)
        page = self.stripe.made("/v1/checkout/sessions")[0]
        ends = self._row(gym).trial_ends_at
        self.assertAlmostEqual(page["subscription_data"]["trial_end"], (ends - datetime(1970, 1, 1)).total_seconds(), delta=1)
        self.assertEqual(page["line_items"], [{"price": "price_plus_50", "quantity": 1}])
        self.assertEqual(page["success_url"], "https://w.example.com/?plan=done")
        self.assertNotIn("automatic_tax", page)
        # Nothing changes until it is paid.
        self.assertEqual(self._plan(gym)["standing"], "trial")

    def test_a_trial_nearly_over_is_charged_now(self):
        gym = self._gym()
        self._set(gym, trial_ends_at=datetime.utcnow() + timedelta(hours=40))
        self._buy(gym)
        self.assertNotIn("trial_end", self.stripe.made("/v1/checkout/sessions")[0]["subscription_data"])

    def test_paying_opens_a_gym_again_before_any_webhook(self):
        gym = self._gym()
        self._end_trial(gym)
        self.assertEqual(self._buy(gym, "basic", 15).status_code, 200)
        self.stripe.subscribe(self._row(gym).customer_id, "basic", 15)
        got = self.client.post("/api/plan/refresh", headers=gym["auth"]).json()
        self.assertEqual((got["standing"], got["plan"], got["size"]), ("paid", "basic", 15))
        self.assertEqual(self._group(gym).status_code, 201)

    def test_a_second_try_closes_the_first_page_and_keeps_the_customer(self):
        gym = self._gym()
        self._buy(gym)
        first = self._row(gym)
        self._buy(gym, "basic", 15)
        self.assertEqual(self._row(gym).customer_id, first.customer_id)
        self.assertEqual(len(self.stripe.made("/v1/customers")), 1)
        self.assertIn(("POST", f"/v1/checkout/sessions/{first.checkout_id}/expire", {}), self.stripe.calls)

    def test_a_gym_cannot_pay_twice(self):
        gym = self._gym()
        self._buy(gym)
        self.stripe.subscribe(self._row(gym).customer_id)
        self.assertEqual(self._buy(gym).status_code, 409)
        self.assertEqual(len(self.stripe.pages), 1)
        self.assertEqual(self._plan(gym)["standing"], "paid")

    def test_bad_choices_are_refused(self):
        gym = self._gym()
        self._athletes(gym, 16)
        for plan, size in (("gold", 15), ("plus", 20), ("plus", 15)):
            self.assertEqual(self._buy(gym, plan, size).status_code, 400)
        self.assertFalse(self.stripe.pages)

    def test_a_customer_from_test_mode_is_replaced(self):
        gym = self._gym()
        old = self._customer(gym)
        self._set(gym, subscription_id="sub_old", status="active", plan="plus", size=15)
        self.stripe.missing = True
        self.assertEqual(self._buy(gym).status_code, 200)
        self.assertNotEqual(self._row(gym).customer_id, old)
        self.assertIsNone(self._row(gym).subscription_id)

    def test_the_billing_page_uses_our_settings(self):
        gym = self._gym()
        self.assertEqual(self.client.post("/api/plan/portal", headers=gym["auth"]).status_code, 409)
        self._customer(gym)
        res = self.client.post("/api/plan/portal", headers=gym["auth"])
        self.assertEqual(res.json()["url"], "https://billing.stripe.test/x")
        self.assertEqual(self.stripe.made("/v1/billing_portal/sessions")[0]["configuration"], "bpc_ours")


class WebhookTests(_Base):
    def test_only_stripe_is_believed(self):
        gym = self._gym()
        customer = self._customer(gym)
        self.stripe.subscribe(customer)
        self.assertEqual(self._event(customer, secret="wrong").status_code, 400)
        self.assertEqual(self._event(customer, at=time.time() - 3600).status_code, 400)
        self.assertEqual(self.client.post("/api/stripe/webhook", content=b"{}").status_code, 400)
        self.assertEqual(self._plan(gym)["standing"], "trial")
        self.assertEqual(self._event(customer).status_code, 200)
        self.assertEqual(self._plan(gym)["standing"], "paid")
        self.assertEqual(self._event("cus_unknown").status_code, 200)

    def test_basic_has_no_ai_once_the_trial_is_over(self):
        gym = self._gym()
        customer = self._customer(gym)
        self.stripe.subscribe(customer, "basic", 15)
        self._event(customer)
        self.assertTrue(self._context(gym)["quick_add_enabled"])
        self._end_trial(gym)
        context = self._context(gym)
        self.assertFalse(context["quick_add_enabled"])
        self.assertFalse(context["ai_drafts_ready"])
        self.assertTrue(context["handouts_enabled"])
        with mock.patch.object(quick_add, "_ask_model") as asked, mock.patch.object(handouts, "_ask_model") as drafted:
            res = self.client.post("/api/build/quick-add", json={"text": "back squat"}, headers=gym["auth"])
            self.assertEqual(res.status_code, 403, res.text)
            self.assertEqual(self.client.post("/api/handouts/descriptions/1/draft", headers=gym["auth"]).status_code, 403)
            asked.assert_not_called()
            drafted.assert_not_called()
        self.stripe.subs[0]["items"]["data"][0]["price"] = self.stripe.prices["wourkout_plus_15"]
        self._event(customer)
        self.assertTrue(self._context(gym)["quick_add_enabled"])

    def test_a_failed_payment_has_fourteen_days(self):
        gym = self._gym()
        customer = self._customer(gym)
        self._end_trial(gym)
        sub = self.stripe.subscribe(customer, "plus", 15)
        self._event(customer)
        sub["status"] = "past_due"
        self._event(customer)
        since = self._row(gym).past_due_since
        self.assertEqual(self._plan(gym)["standing"], "owing")
        self.assertEqual(self._group(gym).status_code, 201)
        # Another failed try does not start the days again, and Stripe giving up does not end them.
        sub["status"] = "canceled"
        self._event(customer)
        self.assertEqual(self._row(gym).past_due_since, since)
        self.assertEqual(self._plan(gym)["standing"], "owing")
        self._set(gym, past_due_since=datetime.utcnow() - timedelta(days=15))
        self.assertEqual(self._plan(gym)["standing"], "ended")
        self.assertEqual(self._group(gym).status_code, 402)
        sub["status"] = "active"
        self._event(customer)
        self.assertIsNone(self._row(gym).past_due_since)
        self.assertEqual(self._group(gym).status_code, 201)

    def test_cancelling_lasts_until_the_end_of_the_month_paid(self):
        gym = self._gym()
        customer = self._customer(gym)
        self._end_trial(gym)
        sub = self.stripe.subscribe(customer, "plus", 15, cancel_at_period_end=True)
        self._event(customer)
        plan = self._plan(gym)
        self.assertEqual(plan["standing"], "paid")
        self.assertTrue(plan["cancels_at"])
        self.assertIsNone(plan["renews_at"])
        sub["status"] = "canceled"
        self._event(customer)
        self.assertEqual(self._plan(gym)["standing"], "ended")
        # They can choose a plan again.
        self.assertEqual(self.client.post("/api/plan/checkout", json={"plan": "plus", "size": 15}, headers=gym["auth"]).status_code, 200)

    def test_a_payment_page_left_unpaid_is_not_a_plan(self):
        gym = self._gym()
        customer = self._customer(gym)
        self._end_trial(gym)
        self.stripe.subscribe(customer, status="incomplete")
        self._event(customer)
        self.assertEqual(self._plan(gym)["standing"], "ended")


class SizeTests(_Base):
    def test_who_counts_as_active(self):
        gym = self._gym()
        calendar = self.client.post("/api/calendars", json={"name": "Block"}, headers=gym["auth"]).json()["id"]
        direct, old, on_calendar, none = self._athletes(gym, 4, active=False)
        with SessionLocal() as db:
            self._plan_for(db, gym, direct)
            self._plan_for(db, gym, old, days_ago=40)
            db.get(User, on_calendar).calendar_id = calendar
            workout = Workout(title="W", gym_id=gym["gym"])
            db.add(workout)
            db.flush()
            db.add(WorkoutAssignment(workout_id=workout.id, calendar_id=calendar, scheduled_date=datetime.utcnow().date().isoformat()))
            db.commit()
            self.assertEqual(plans.active_athletes(db, gym["gym"]), 2)

    def test_a_full_plan_takes_no_new_athletes_and_touches_nobody_else(self):
        gym = self._gym()
        customer = self._customer(gym)
        self.stripe.subscribe(customer, "basic", 15)
        self._event(customer)
        ids = self._athletes(gym, 14)
        add = lambda: self.client.post("/api/gym/athletes", json={"name": "New", "email": f"n{uuid.uuid4().hex}@example.com", "team_id": gym["team"]}, headers=gym["auth"])
        self.assertEqual(add().status_code, 201)
        ids += self._athletes(gym, 3)
        self.assertEqual(self._plan(gym)["active_athletes"], 17)
        self.assertEqual(add().status_code, 402)
        bulk = self.client.post("/api/gym/athletes/bulk", json={"team_id": gym["team"], "athletes": [{"name": "Z", "email": f"z{uuid.uuid4().hex}@example.com"}]}, headers=gym["auth"])
        self.assertEqual(bulk.status_code, 402)
        code = self.client.post("/api/join-codes", json={"kind": "team", "team_id": gym["team"]}, headers=gym["auth"]).json()["code"]
        late = self._register("Fay", "athlete")
        refused = self.client.post("/api/join-codes/redeem", json={"code": code}, headers=late["auth"])
        self.assertEqual(refused.status_code, 402)
        with SessionLocal() as db:
            self.assertIsNone(db.get(User, late["id"]).gym_id)
        # Programming everyone already there carries on.
        self.assertEqual(self._group(gym).status_code, 201)
        self.stripe.subs[0]["items"]["data"][0]["price"] = self.stripe.prices["wourkout_basic_50"]
        self._event(customer)
        self.assertEqual(add().status_code, 201)


class OwnerTests(_Base):
    def test_the_owner_makes_a_gym_free_and_back(self):
        gym = self._gym()
        owner = self._gym()
        self._end_trial(gym)
        url = f"/api/admin/gym-features/{gym['gym']}"
        self.assertEqual(self.client.put(url, json={"free": True}, headers=gym["auth"]).status_code, 403)
        with mock.patch.object(settings, "SUPER_ADMIN_EMAILS", frozenset({owner["email"]})):
            res = self.client.put(url, json={"free": True}, headers=owner["auth"])
            self.assertTrue(res.json()["free"], res.text)
            self.assertEqual(self._plan(gym)["standing"], "free")
            self.assertEqual(self._group(gym).status_code, 201)
            self.assertTrue(self._context(gym)["quick_add_enabled"])
            self.assertEqual(self.client.put(url, json={"free": False}, headers=owner["auth"]).json()["standing"], "trial")
            customer = self._customer(gym)
            self.stripe.subscribe(customer)
            self.assertEqual(self.client.put(url, json={"free": True}, headers=owner["auth"]).status_code, 409)
            # A gym from before plans can be moved onto them too, with a trial.
            with SessionLocal() as db:
                old = Gym(name="Old")
                db.add(old)
                db.commit()
                old_id = old.id
            listed = self.client.get("/api/admin/gym-features", headers=owner["auth"]).json()
            self.assertTrue(next(g for g in listed if g["id"] == old_id)["free"])
            self.assertEqual(self.client.put(f"/api/admin/gym-features/{old_id}", json={"free": False}, headers=owner["auth"]).json()["standing"], "trial")


class NoticeTests(_Base):
    def _run(self):
        self.sent.clear()
        res = self.client.post("/api/cron/reminders", headers={"X-Cron-Key": "cron"})
        self.assertEqual(res.status_code, 200, res.text)
        return res

    def _to(self, gym):
        return [subject for to, subject, _ in self.sent if to == gym["email"]]

    def test_each_email_goes_once(self):
        gym = self._gym()
        self._run()
        self.assertEqual(self._to(gym), [])
        self._set(gym, trial_ends_at=datetime.utcnow() + timedelta(days=2))
        self._run()
        self.assertEqual(len(self._to(gym)), 1)
        self.assertIn("trial ends", self._to(gym)[0])
        self._run()
        self.assertEqual(self._to(gym), [])
        self._end_trial(gym)
        self._run()
        self.assertEqual(self._to(gym), ["Your wourkout plan has ended"])
        customer = self._customer(gym)
        self.stripe.subscribe(customer, status="past_due")
        self._event(customer)
        self._run()
        self.assertEqual(self._to(gym), ["Your wourkout payment did not go through"])

    def test_a_gym_that_ended_long_ago_or_is_free_is_left_alone(self):
        gym = self._gym()
        self._set(gym, trial_ends_at=datetime.utcnow() - timedelta(days=30))
        free = self._gym()
        self._set(free, free=True, trial_ends_at=datetime.utcnow() - timedelta(days=1))
        self._run()
        self.assertEqual(self._to(gym) + self._to(free), [])


class SetupTests(unittest.TestCase):
    def test_running_it_twice_makes_nothing_twice(self):
        made, prices, pages, hooks = [], {}, [], []

        def call(method, path, data=None):
            if method == "GET":
                if path == "/v1/prices":
                    return {"data": [p for p in prices.values() if p["lookup_key"] in data["lookup_keys"]]}
                return {"data": pages if "portal" in path else hooks}
            made.append(path)
            if path == "/v1/products":
                return {"id": f"prod_{len(made)}"}
            if path == "/v1/prices":
                prices[data["lookup_key"]] = {"id": f"price_{len(made)}", **data}
                return prices[data["lookup_key"]]
            if path == "/v1/webhook_endpoints":
                hooks.append(data)
                return {"secret": "whsec_new"}
            if not path.startswith("/v1/billing_portal/configurations/"):
                pages.append({"id": "bpc_1", **data})
            return {"id": "bpc_1"}

        with mock.patch("builtins.print"):
            self.assertEqual(stripe_setup.set_up(call, "https://w.example.com/"), {"secret": "whsec_new"})
            self.assertEqual(made.count("/v1/products"), 6)
            self.assertEqual(hooks[0]["url"], "https://w.example.com/api/stripe/webhook")
            made.clear()
            self.assertEqual(stripe_setup.set_up(call, "https://w.example.com"), {})
            self.assertEqual(made, ["/v1/billing_portal/configurations/bpc_1"])
            # A changed price is a new price on the same product.
            made.clear()
            with mock.patch.dict(stripe_setup.MONTHLY, {("plus", 15): 3500}):
                stripe_setup.set_up(call)
            self.assertEqual(made.count("/v1/prices"), 1)
            self.assertNotIn("/v1/products", made)


class FormTests(unittest.TestCase):
    def test_a_call_with_nothing_to_send_still_says_what_it_is(self):
        seen = {}

        def answer(request):
            seen.update(request.headers)
            return httpx.Response(200, json={})

        real = httpx.Client
        with mock.patch.object(plans.httpx, "Client", lambda **kw: real(transport=httpx.MockTransport(answer))):
            plans.stripe("POST", "/v1/checkout/sessions/cs_1/expire", key="sk_test_x")
        self.assertEqual(seen["content-type"], "application/x-www-form-urlencoded")
        self.assertEqual(seen["stripe-version"], plans.STRIPE_VERSION)

    def test_nested_values(self):
        self.assertEqual(plans._flat({"a": {"b": [{"c": True}, 2]}, "d": None}), [("a[b][0][c]", "true"), ("a[b][1]", "2")])


if __name__ == "__main__":
    unittest.main()
