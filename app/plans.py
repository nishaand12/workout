"""What a gym pays wourkout for: its plan, its free trial, and the Stripe checkout behind them.

This is not app/invoices.py, which is what a gym bills its own athletes.

* Nothing here applies until STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET are both set. Until
  then every gym works as it always has, with the app owner's switches in Gym features.
* A gym with no row in gym_plans is free and has everything. Every gym that existed before
  plans were switched on is one of those. A gym founded afterwards gets a row and a trial.
* A gym admin pays, on Stripe's own pages. Athletes never pay and never see any of this.
* What Stripe says is the truth. A webhook, or an admin coming back from paying, only makes us
  read the gym's subscription from Stripe again, so a late or repeated message does no harm.
* When a plan ends the gym can still see everything and nothing is deleted. Coaches cannot
  change the programming. Athletes carry on with what is already planned.

The iPhone app may not show prices or say where to pay, so the messages here do not either.
"""
import hashlib
import hmac
import json
import logging
import time
from datetime import datetime, timedelta, timezone
from typing import List, Optional

import httpx
from fastapi import HTTPException
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app import access
from app.config import settings
from app.models import Gym, GymPlan, User, WorkoutAssignment, WorkoutSession

logger = logging.getLogger("uvicorn.error")

STRIPE_URL = "https://api.stripe.com"
STRIPE_VERSION = "2026-12-16.endive"

PLANS = ("basic", "plus")
# The most active athletes each size covers. scripts/stripe_setup.py makes a price for each.
SIZES = (15, 50, 150)
TRIAL_DAYS = 14
# How long a gym keeps working after a payment fails.
GRACE_DAYS = 14
# An athlete counts when they had a workout planned, or logged one, in this many days.
ACTIVE_DAYS = 30
# An admin is emailed this long before a trial or the time to fix a payment runs out.
WARN_DAYS = 3

PAID = ("active", "trialing")
OWING = ("past_due", "unpaid", "paused")
NEVER_STARTED = ("incomplete", "incomplete_expired")

LOCKED_MESSAGE = "This gym's plan has ended, so its programming can be viewed but not changed. Nothing has been deleted."


def live() -> bool:
    return bool(settings.STRIPE_SECRET_KEY and settings.STRIPE_WEBHOOK_SECRET)


def test_mode() -> bool:
    return "_test_" in settings.STRIPE_SECRET_KEY


def lookup_key(plan: str, size: int) -> str:
    return f"wourkout_{plan}_{size}"


def _now() -> datetime:
    return datetime.utcnow()


def _from_stripe(seconds) -> Optional[datetime]:
    return datetime.fromtimestamp(int(seconds), timezone.utc).replace(tzinfo=None) if seconds else None


def _out(value: Optional[datetime]) -> Optional[str]:
    return value.isoformat(timespec="seconds") + "Z" if value else None


# ------------------------------------------------------------------ what a gym has

def row_for(db: Session, gym_id: Optional[int]) -> Optional[GymPlan]:
    return db.query(GymPlan).filter(GymPlan.gym_id == gym_id).first() if gym_id else None


def start_trial(db: Session, gym: Gym) -> None:
    """For a gym just founded. The caller commits."""
    if live():
        db.add(GymPlan(gym_id=gym.id, trial_ends_at=_now() + timedelta(days=TRIAL_DAYS)))


def _subscribed(row: GymPlan) -> bool:
    """Stripe has a subscription running for this gym, whether or not the last payment went through."""
    return bool(row.subscription_id and row.status in PAID + OWING)


def locks_at(row: GymPlan) -> Optional[datetime]:
    """When a gym that owes a payment stops being able to change its programming."""
    return row.past_due_since + timedelta(days=GRACE_DAYS) if row.past_due_since else None


def standing(row: Optional[GymPlan]) -> str:
    """free, paid, owing (still working), trial, or ended."""
    if row is None or row.free:
        return "free"
    if row.subscription_id:
        if row.status in PAID:
            return "paid"
        # Stripe may cancel a subscription it could not collect on before our own days are up.
        if row.past_due_since and _now() < locks_at(row):
            return "owing"
    if row.trial_ends_at and _now() < row.trial_ends_at:
        return "trial"
    return "ended"


def has_handouts(db: Session, gym: Gym) -> bool:
    return True if live() else bool(gym.handouts_enabled)


def has_ai(db: Session, gym: Gym) -> bool:
    """Whether the gym's plan covers the AI features. Plus does; so do a trial and a free gym."""
    row = row_for(db, gym.id)
    now = standing(row)
    if now in ("free", "trial"):
        return True
    if now == "ended":
        return False
    return row.plan == "plus" or bool(row.trial_ends_at and _now() < row.trial_ends_at)


def has_quick_add(db: Session, gym: Gym) -> bool:
    return has_ai(db, gym) if live() else bool(gym.quick_add_enabled)


def has_drafts(db: Session, gym: Gym) -> bool:
    return has_ai(db, gym) if live() else True


# ------------------------------------------------------------------ a plan that has ended

# What a coach or admin may still save then: their own account and training, their plan, and
# removing people, which must always be possible.
OPEN_WHEN_ENDED = (
    "/api/auth/", "/api/plan", "/api/sessions", "/api/records", "/api/my/", "/api/notifications",
    "/api/health-data", "/api/admin/",
)
REMOVING_PEOPLE = ("/api/users/{user_id}", "/api/gym/athletes/{user_id}", "/api/gym/coaches/{user_id}")


def check_change(db: Session, user: User, method: str, path: str) -> None:
    """Refuse a coach's change when their gym's plan has ended. Called for every signed-in request."""
    if method in ("GET", "HEAD", "OPTIONS") or not live() or not user.gym_id:
        return
    if not (access.is_admin(user) or access.is_coach(user)):
        return
    if path.startswith(OPEN_WHEN_ENDED) or (method == "DELETE" and path in REMOVING_PEOPLE):
        return
    if standing(row_for(db, user.gym_id)) == "ended":
        raise HTTPException(status_code=402, detail=LOCKED_MESSAGE)


def ended_gym_ids(db: Session) -> set:
    if not live():
        return set()
    return {row.gym_id for row in db.query(GymPlan).all() if standing(row) == "ended"}


# ------------------------------------------------------------------ how many athletes

def active_athletes(db: Session, gym_id: int) -> int:
    """Athletes who had a workout planned for them, or logged one, in the last ACTIVE_DAYS days."""
    today = _now().date()
    since = today - timedelta(days=ACTIVE_DAYS)
    planned = db.query(WorkoutAssignment).filter(
        WorkoutAssignment.scheduled_date >= since.isoformat(), WorkoutAssignment.scheduled_date <= today.isoformat(),
    )

    def on(column):
        return planned.filter(column.isnot(None)).with_entities(column)

    logged = db.query(WorkoutSession.user_id).filter(
        WorkoutSession.user_id.isnot(None), WorkoutSession.start_time >= datetime.combine(since, datetime.min.time()),
    )
    return db.query(User.id).filter(
        User.gym_id == gym_id,
        User.is_active.isnot(False),
        or_(User.is_athlete.is_(True), User.role.in_(("athlete", "student"))),
        or_(
            User.id.in_(on(WorkoutAssignment.user_id)),
            User.calendar_id.in_(on(WorkoutAssignment.calendar_id)),
            User.team_id.in_(on(WorkoutAssignment.group_id)),
            User.id.in_(logged),
        ),
    ).count()


def require_room(db: Session, gym_id: int, joining: bool = False) -> None:
    """Refuse a new athlete in a gym that is at its plan's size. Nobody already there is affected."""
    if not live():
        return
    row = row_for(db, gym_id)
    now = standing(row)
    if now == "ended" and joining:
        raise HTTPException(status_code=402, detail="This gym is not taking new athletes at the moment. Ask your coach.")
    if now not in ("paid", "owing") or not row.size:
        return
    if active_athletes(db, gym_id) < row.size:
        return
    if joining:
        raise HTTPException(status_code=402, detail="This gym has no room for another athlete on its plan. Ask your coach.")
    raise HTTPException(
        status_code=402,
        detail=f"Your gym's plan covers {row.size} active athletes and they are all in use, so another cannot be added.",
    )


# ------------------------------------------------------------------ what the screen is told

def summary(db: Session, user: User) -> Optional[dict]:
    """The gym's plan for a coach or admin, or None while plans are not switched on."""
    if not live() or not user.gym_id:
        return None
    row = row_for(db, user.gym_id)
    now = standing(row)
    known = now in ("paid", "owing")
    return {
        "standing": now,
        "plan": row.plan if known else "",
        "size": row.size if known else 0,
        "active_athletes": 0 if now == "free" else active_athletes(db, user.gym_id),
        "trial_ends_at": _out(row.trial_ends_at) if row and row.trial_ends_at and _now() < row.trial_ends_at else None,
        "renews_at": _out(row.period_ends_at) if now == "paid" and not row.cancels_at else None,
        "cancels_at": _out(row.cancels_at) if now == "paid" else None,
        "locks_at": _out(locks_at(row)) if now == "owing" else None,
        "can_manage": access.is_admin(user),
        "subscribed": bool(row and not row.free and _subscribed(row)),
        "test_mode": test_mode(),
    }


def _admin_row(db: Session, user: User) -> GymPlan:
    if not live():
        raise HTTPException(status_code=404, detail="Not found")
    access.require_admin(user)
    # Held until the request ends, so two clicks cannot start two subscriptions.
    row = db.query(GymPlan).filter(GymPlan.gym_id == user.gym_id).with_for_update().first()
    if row is None or row.free:
        raise HTTPException(status_code=409, detail="This gym has every feature for free. There is nothing to pay.")
    return row


# ------------------------------------------------------------------ Stripe

class StripeRefused(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


def _flat(value, name: str = "") -> List[tuple]:
    """Stripe takes forms, with nested values written as a[b][0]=c."""
    if isinstance(value, dict):
        return [pair for key, item in value.items() for pair in _flat(item, f"{name}[{key}]" if name else key)]
    if isinstance(value, (list, tuple)):
        return [pair for index, item in enumerate(value) for pair in _flat(item, f"{name}[{index}]")]
    if value is None:
        return []
    return [(name, str(value).lower() if isinstance(value, bool) else str(value))]


def stripe(method: str, path: str, data: Optional[dict] = None, key: str = "") -> dict:
    """One call to Stripe, with the app's key unless another is given."""
    headers = {"Authorization": f"Bearer {key or settings.STRIPE_SECRET_KEY}", "Stripe-Version": STRIPE_VERSION}
    if method != "GET":
        # Said even when there is nothing to send, or Stripe may refuse the call.
        headers["Content-Type"] = "application/x-www-form-urlencoded"
    fields = dict(_flat(data or {}))
    try:
        with httpx.Client(timeout=20.0) as client:
            sent = {"params": fields} if method == "GET" else {"data": fields}
            res = client.request(method, STRIPE_URL + path, headers=headers, **sent)
    except httpx.HTTPError as exc:
        logger.warning(f"Stripe {method} {path} failed: {type(exc).__name__}")
        raise HTTPException(status_code=502, detail="The payment service could not be reached. Try again in a minute.")
    try:
        body = res.json()
    except ValueError:
        body = {}
    if res.status_code < 300:
        return body
    error = body.get("error") or {}
    logger.warning(f"Stripe {method} {path} refused ({res.status_code}): {error.get('code')} {str(error.get('message'))[:300]}")
    if res.status_code in (400, 402, 404, 409):
        raise StripeRefused(error.get("code") or "", error.get("message") or "")
    raise HTTPException(status_code=502, detail="The payment service is not answering properly. Try again in a minute.")


_prices = {"at": 0.0, "rows": {}}


def prices() -> dict:
    """The current prices, by lookup key. Kept ten minutes, so Stripe is the only place they are set."""
    if _prices["rows"] and time.monotonic() - _prices["at"] < 600:
        return _prices["rows"]
    try:
        got = stripe("GET", "/v1/prices", {
            "active": True, "limit": 100, "lookup_keys": [lookup_key(plan, size) for plan in PLANS for size in SIZES],
        })
    except StripeRefused:
        got = {}
    rows = {row["lookup_key"]: row for row in got.get("data") or [] if row.get("lookup_key") and row.get("unit_amount")}
    if not rows:
        raise HTTPException(status_code=503, detail="Plans are not set up yet. Try again later.")
    _prices.update(at=time.monotonic(), rows=rows)
    return rows


def options(db: Session, user: User) -> dict:
    row = _admin_row(db, user)
    found = prices()
    count = active_athletes(db, user.gym_id)
    listed = []
    for plan in PLANS:
        for size in SIZES:
            price = found.get(lookup_key(plan, size))
            if price:
                listed.append({
                    "plan": plan, "size": size, "cents": price["unit_amount"],
                    "currency": (price.get("currency") or "").upper(), "fits": count <= size,
                })
    return {
        "active_athletes": count, "options": listed, "biggest": max(SIZES),
        "contact": settings.BILLING_CONTACT_EMAIL, "tax_added": settings.STRIPE_TAX,
        # Paying during a trial does not cut it short, unless it is nearly over.
        "charged_from": _out(row.trial_ends_at) if _trial_left(row) else None,
    }


def _trial_left(row: GymPlan) -> bool:
    # Stripe will not take a trial that ends within 48 hours.
    return bool(row.trial_ends_at and row.trial_ends_at > _now() + timedelta(hours=49))


def _subscription_end(sub: dict) -> Optional[datetime]:
    items = (sub.get("items") or {}).get("data") or [{}]
    return _from_stripe(items[0].get("current_period_end") or sub.get("current_period_end"))


def refresh(db: Session, row: GymPlan) -> None:
    """Read the gym's subscription from Stripe onto its row. The caller commits."""
    if not row.customer_id:
        return
    try:
        subs = stripe("GET", "/v1/subscriptions", {"customer": row.customer_id, "status": "all", "limit": 100}).get("data") or []
    except StripeRefused as exc:
        if exc.code != "resource_missing":
            raise HTTPException(status_code=502, detail="The payment service refused that. Try again in a minute.")
        # A customer made with other keys, such as in test mode before real payments were on.
        row.customer_id = row.subscription_id = row.checkout_id = None
        row.status = row.plan = ""
        row.size, row.period_ends_at, row.cancels_at, row.past_due_since = 0, None, None, None
        return
    subs = [sub for sub in subs if sub.get("status") not in NEVER_STARTED]
    going = [sub for sub in subs if sub.get("status") != "canceled"]
    if len(going) > 1:
        logger.error(f"Gym {row.gym_id} has {len(going)} Stripe subscriptions running at once")
    if not subs:
        return
    # Paid before owing before cancelled, then the newest.
    sub = max(subs, key=lambda s: (s["status"] in PAID, s["status"] != "canceled", s.get("created") or 0))
    price = ((((sub.get("items") or {}).get("data") or [{}])[0]).get("price")) or {}
    meta = price.get("metadata") or {}
    changed = sub["id"] != row.subscription_id
    row.subscription_id, row.status = sub["id"], sub["status"]
    if meta.get("plan") in PLANS and str(meta.get("athletes") or "").isdigit():
        row.plan, row.size = meta["plan"], int(meta["athletes"])
    else:
        logger.error(f"Gym {row.gym_id} is on a Stripe price with no plan written on it: {price.get('id')}")
    row.period_ends_at = _subscription_end(sub)
    row.cancels_at = None
    if sub["status"] != "canceled":
        row.cancels_at = _from_stripe(sub.get("cancel_at")) or (row.period_ends_at if sub.get("cancel_at_period_end") else None)
    if sub["status"] in OWING:
        row.past_due_since = (None if changed else row.past_due_since) or _now()
    elif sub["status"] in PAID or changed:
        row.past_due_since = None


def refresh_for(db: Session, user: User) -> dict:
    refresh(db, _admin_row(db, user))
    db.commit()
    return summary(db, user)


def _site(base: str) -> str:
    return (settings.APP_URL or base).rstrip("/")


def checkout(db: Session, user: User, plan: str, size: int, base: str) -> dict:
    """A Stripe page where an admin pays for a plan. Nothing changes here until they have."""
    if plan not in PLANS or size not in SIZES:
        raise HTTPException(status_code=400, detail="Choose a plan from the list.")
    row = _admin_row(db, user)
    gym_id = user.gym_id
    count = active_athletes(db, gym_id)
    if count > size:
        raise HTTPException(status_code=400, detail=f"You have {count} active athletes. Choose a size that covers them.")
    price = prices().get(lookup_key(plan, size))
    if not price:
        raise HTTPException(status_code=503, detail="That plan is not available right now.")
    # The row stays held to the end, so only one payment page is ever open for a gym.
    if row.checkout_id:
        try:
            stripe("POST", f"/v1/checkout/sessions/{row.checkout_id}/expire")
        except StripeRefused:
            pass  # already finished or run out
        row.checkout_id = None
    # A payment finished a moment ago shows up here, before its webhook does.
    refresh(db, row)
    if _subscribed(row):
        db.commit()
        raise HTTPException(status_code=409, detail="This gym already has a subscription. Change it under Manage billing.")
    try:
        if not row.customer_id:
            made = stripe("POST", "/v1/customers", {
                "name": user.gym.name, "email": user.email, "metadata": {"gym_id": gym_id},
            })
            row.customer_id = made["id"]
        ask = {
            "mode": "subscription",
            "customer": row.customer_id,
            "client_reference_id": gym_id,
            "line_items": [{"price": price["id"], "quantity": 1}],
            "subscription_data": {"metadata": {"gym_id": gym_id}},
            "success_url": _site(base) + "/?plan=done",
            "cancel_url": _site(base) + "/?plan=back",
        }
        if _trial_left(row):
            ask["subscription_data"]["trial_end"] = int(row.trial_ends_at.replace(tzinfo=timezone.utc).timestamp())
        if settings.STRIPE_TAX:
            ask["automatic_tax"] = {"enabled": True}
            ask["customer_update"] = {"address": "auto", "name": "auto"}
            ask["tax_id_collection"] = {"enabled": True}
        page = stripe("POST", "/v1/checkout/sessions", ask)
    except (StripeRefused, HTTPException):
        db.commit()  # keep the customer, so the next try does not make another
        raise HTTPException(status_code=502, detail="The payment page could not be opened. Try again in a minute.")
    row.checkout_id = page["id"]
    db.commit()
    return {"url": page["url"]}


_portal = {"id": "", "key": ""}


def _portal_setup() -> str:
    """The portal settings scripts/stripe_setup.py made, which let an admin change between our plans."""
    if _portal["key"] != settings.STRIPE_SECRET_KEY:
        found = stripe("GET", "/v1/billing_portal/configurations", {"active": True, "limit": 100}).get("data") or []
        match = next((row["id"] for row in found if (row.get("metadata") or {}).get("app") == "wourkout"), "")
        if not match:
            return ""
        _portal.update(id=match, key=settings.STRIPE_SECRET_KEY)
    return _portal["id"]


def portal(db: Session, user: User, base: str) -> dict:
    """Stripe's page for changing plan, card, or cancelling, and for past receipts."""
    row = _admin_row(db, user)
    if not row.customer_id:
        raise HTTPException(status_code=409, detail="Choose a plan first.")
    try:
        page = stripe("POST", "/v1/billing_portal/sessions", {
            "customer": row.customer_id, "return_url": _site(base) + "/?plan=back", "configuration": _portal_setup() or None,
        })
    except StripeRefused:
        raise HTTPException(status_code=502, detail="The billing page could not be opened. Try again in a minute.")
    return {"url": page["url"]}


def _signed_by_stripe(payload: bytes, header: str, now: Optional[float] = None) -> bool:
    parts = [part.strip().partition("=") for part in (header or "").split(",")]
    stamp = next((value for name, _, value in parts if name == "t"), "")
    if not stamp.isdigit() or abs((now or time.time()) - int(stamp)) > 300:
        return False
    want = hmac.new(settings.STRIPE_WEBHOOK_SECRET.encode(), stamp.encode() + b"." + payload, hashlib.sha256).hexdigest()
    return any(hmac.compare_digest(want.encode(), value.encode()) for name, _, value in parts if name == "v1")


def webhook(db: Session, payload: bytes, header: str) -> dict:
    if not live():
        raise HTTPException(status_code=404, detail="Not found")
    if not _signed_by_stripe(payload, header):
        raise HTTPException(status_code=400, detail="Bad signature")
    try:
        about = json.loads(payload)["data"]["object"]
        customer = about.get("customer") if isinstance(about, dict) else None
    except (ValueError, KeyError, TypeError):
        raise HTTPException(status_code=400, detail="Unreadable event")
    if isinstance(customer, dict):
        customer = customer.get("id")
    row = db.query(GymPlan).filter(GymPlan.customer_id == customer).with_for_update().first() if customer else None
    if row:
        refresh(db, row)
        db.commit()
    return {"received": True}


# ------------------------------------------------------------------ the app owner

def owner_view(db: Session, gym: Gym) -> dict:
    row = row_for(db, gym.id)
    now = standing(row)
    return {
        "plans_on": live(), "free": now == "free", "standing": now,
        "plan": row.plan if row and now in ("paid", "owing") else "", "size": row.size if row and now in ("paid", "owing") else 0,
        "active_athletes": active_athletes(db, gym.id) if live() else 0,
    }


def set_free(db: Session, gym: Gym, free: bool) -> None:
    """The app owner makes a gym free, or stops. A gym that stops being free gets a trial's length to choose."""
    if not live():
        raise HTTPException(status_code=409, detail="Plans are not switched on, so every gym is free.")
    row = db.query(GymPlan).filter(GymPlan.gym_id == gym.id).with_for_update().first()
    if free:
        if row is None:
            return
        refresh(db, row)
        if _subscribed(row):
            db.commit()
            raise HTTPException(status_code=409, detail="This gym is paying. Cancel its subscription in Stripe first, or it will keep being charged.")
        row.free = True
    elif row is None or row.free:
        if row is None:
            row = GymPlan(gym_id=gym.id)
            db.add(row)
        row.free = False
        row.trial_ends_at = _now() + timedelta(days=TRIAL_DAYS)
    db.commit()


# ------------------------------------------------------------------ emails to the admin

def _day(value: datetime) -> str:
    return f"{value:%B} {value.day}, {value.year}"


def _notice(row: GymPlan) -> Optional[tuple]:
    """The email this gym's admins are due now: a name that is sent once, a subject and the words."""
    now, standing_now = _now(), standing(row)
    soon = now + timedelta(days=WARN_DAYS)
    kept = "Nothing is deleted, and your athletes can still open and log what is already planned."
    choose = "To choose a plan, sign in as the gym admin and open Plan."
    if standing_now == "trial" and row.trial_ends_at <= soon:
        day = _day(row.trial_ends_at)
        return (f"trial-soon {row.trial_ends_at:%Y-%m-%d}", f"Your wourkout trial ends on {day}",
                f"Your gym's free trial ends on {day}. After that, coaches can see everything but not change it until you choose a plan. {kept}\n\n{choose}")
    if standing_now == "owing":
        day = _day(locks_at(row))
        name = "owing-last" if locks_at(row) <= soon else "owing"
        return (f"{name} {row.past_due_since:%Y-%m-%d}", "Your wourkout payment did not go through",
                f"We could not collect the payment for your gym's plan. Everything keeps working until {day}. After that, coaches can see everything but not change it. {kept}\n\nTo update your card, sign in as the gym admin, open Plan and choose Manage billing.")
    if standing_now == "ended":
        ended = max((d for d in (row.trial_ends_at, locks_at(row), row.period_ends_at if row.subscription_id else None) if d and d <= now), default=None)
        if ended and now - ended < timedelta(days=7):
            return (f"ended {ended:%Y-%m-%d}", "Your wourkout plan has ended",
                    f"Your gym's plan has ended, so coaches can see everything but not change it. {kept}\n\n{choose}")
    return None


def run_notices(db: Session) -> dict:
    """Email the admins of gyms whose trial or payment needs them. Safe to call as often as wanted."""
    from app import notify  # notify reads crud, which reads this module

    result = {"sent": 0, "failed": 0}
    if not live() or not notify.email_ready():
        return result
    for gym_id in [row.gym_id for row in db.query(GymPlan).filter(GymPlan.free.is_(False)).all()]:
        row = db.query(GymPlan).filter(GymPlan.gym_id == gym_id).with_for_update().first()
        due = _notice(row) if row else None
        if not due or row.noticed == due[0]:
            db.rollback()
            continue
        # Noted before it goes, so an overlapping call does not send it twice.
        row.noticed = due[0]
        db.commit()
        for admin in db.query(User).filter(User.gym_id == gym_id, User.is_admin.is_(True), User.is_active.isnot(False)).all():
            first = (admin.name or "").strip().split(" ")[0] or "there"
            link = f"\n\n{settings.APP_URL}" if settings.APP_URL else ""
            ok = notify.send_email(admin.email, due[1], f"Hi {first},\n\n{due[2]}{link}", footer=False)
            result["sent" if ok else "failed"] += 1
    return result
