"""Invoices: the gym's billing details, invoices emailed on a schedule, and one-off invoices.

A schedule ("plan") belongs to one athlete. When its date comes, the scheduler that already
sends workout reminders issues an invoice from it, emails it as a PDF, and moves the plan on to
its next date. Each issued invoice keeps its own copy of what is printed on it.
"""
import calendar as month_calendar
import json
import logging
import re
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import List, Optional
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import func, or_, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import access, crud, invoice_pdf, notify
from app import plans as gym_plans
from app.models import Gym, Invoice, InvoicePlan, User

logger = logging.getLogger(__name__)

EVERY = {"week": "Every week", "2weeks": "Every 2 weeks", "4weeks": "Every 4 weeks", "month": "Every month"}
STEP_DAYS = {"week": 7, "2weeks": 14, "4weeks": 28}
# Scheduled invoices go out from this hour of the morning, on the clock of whoever set them up.
SEND_HOUR = 8
# One scheduler call sends at most this many; the rest go on the next call, 15 minutes later.
RUN_LIMIT = 20
MAX_ITEMS = invoice_pdf.MAX_ITEMS
MAX_CENTS = 100_000_000  # one million, in cents
EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
STATUSES = ("unsent", "sent", "paid", "void")


# ---------------------------------------------------------------------------
# Who may see what
# ---------------------------------------------------------------------------
def _require_staff(user: User) -> None:
    access.require_gym(user)
    if not crud._staff_user(user):
        raise HTTPException(status_code=403, detail="Only coaches and gym admins can use invoices.")


def _mine(db: Session, user: User, model):
    """This gym's rows of `model` that this person may see: all of them for an admin, their own
    athletes' and the ones they made for a coach."""
    query = db.query(model).filter(model.gym_id == user.gym_id)
    if access.is_admin(user):
        return query
    ids = access.athlete_ids_for(db, user) + [user.id]
    return query.filter(or_(model.user_id.in_(ids), model.coach_id == user.id))


def _athlete(db: Session, user: User, user_id) -> User:
    athlete = crud.get_user(db, user_id) if user_id else None
    if not athlete or athlete.gym_id != user.gym_id:
        raise HTTPException(status_code=404, detail="Athlete not found in this gym.")
    if not access.is_admin(user):
        access.assert_own_athlete(db, user, athlete)
    return athlete


# ---------------------------------------------------------------------------
# The gym's billing details
# ---------------------------------------------------------------------------
def _clean_settings(raw, gym_name: str = "") -> dict:
    raw = raw if isinstance(raw, dict) else {}

    def text(key, limit):
        return str(raw.get(key) or "").strip()[:limit]

    try:
        rate = Decimal(str(raw.get("tax_rate") or "0").strip().rstrip("%") or "0")
    except InvalidOperation:
        raise HTTPException(status_code=400, detail="Enter the tax rate as a number, such as 13.")
    if not rate.is_finite() or rate < 0 or rate > 50:
        raise HTTPException(status_code=400, detail="The tax rate has to be between 0 and 50.")
    try:
        due_days = int(str(raw.get("due_days") if raw.get("due_days") not in (None, "") else 30).strip())
    except ValueError:
        raise HTTPException(status_code=400, detail="Enter the days until an invoice is due as a whole number.")
    if due_days < 0 or due_days > 120:
        raise HTTPException(status_code=400, detail="An invoice can be due between 0 and 120 days after it is sent.")
    pay_url = text("pay_url", 500)
    if pay_url and not re.match(r"^https://[^\s]+$", pay_url):
        raise HTTPException(status_code=400, detail="The payment link has to start with https://")
    email = text("email", 255)
    if email and not EMAIL_PATTERN.match(email):
        raise HTTPException(status_code=400, detail="That business email does not look right.")
    prefix = re.sub(r"[^A-Za-z0-9]", "", text("prefix", 12)).upper() or "INV"
    address = "\n".join(line.strip()[:80] for line in text("address", 400).splitlines() if line.strip())
    return {
        "name": text("name", 120) or (gym_name or "").strip()[:120],
        "address": "\n".join(address.splitlines()[:5]),
        "phone": text("phone", 40),
        "email": email,
        "currency": text("currency", 4) or "$",
        "tax_label": text("tax_label", 20),
        "tax_rate": format(rate.normalize(), "f") if rate else "0",
        "prefix": prefix,
        "due_days": due_days,
        "pay_url": pay_url,
    }


def get_settings(db: Session, gym_id: int) -> dict:
    row = db.query(Gym.name, Gym.billing).filter(Gym.id == gym_id).first()
    try:
        saved = json.loads(row[1]) if row and row[1] else {}
    except (TypeError, ValueError):
        saved = {}
    try:
        return _clean_settings(saved, row[0] if row else "")
    except HTTPException:
        return _clean_settings({}, row[0] if row else "")


def save_settings(db: Session, user: User, raw: dict) -> dict:
    access.require_admin(user)
    gym = db.query(Gym).filter(Gym.id == user.gym_id).first()
    if not gym:
        raise HTTPException(status_code=404, detail="Gym not found.")
    cleaned = _clean_settings(raw, gym.name)
    if cleaned["tax_rate"] != "0" and not cleaned["tax_label"]:
        cleaned["tax_label"] = "Tax"
    gym.billing = json.dumps(cleaned)
    db.commit()
    return cleaned


# ---------------------------------------------------------------------------
# Lines and amounts
# ---------------------------------------------------------------------------
def parse_cents(value) -> int:
    """"1,250.00", "$120" or 45.5 as a whole number of cents."""
    text = re.sub(r"[^0-9.\-]", "", str(value if value is not None else ""))
    try:
        amount = Decimal(text)
    except InvalidOperation:
        raise HTTPException(status_code=400, detail="Enter the price as a number, such as 120 or 120.50.")
    cents = int((amount * 100).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
    if cents <= 0:
        raise HTTPException(status_code=400, detail="The price has to be more than zero.")
    if cents > MAX_CENTS:
        raise HTTPException(status_code=400, detail="That price is too large.")
    return cents


def _clean_items(raw) -> List[dict]:
    items = []
    for row in raw if isinstance(raw, list) else []:
        row = row if isinstance(row, dict) else {}
        description = " ".join(str(row.get("description") or "").split())[:200]
        if not description:
            raise HTTPException(status_code=400, detail="Say what the invoice is for.")
        try:
            qty = int(str(row.get("qty") if row.get("qty") not in (None, "") else 1).strip())
        except ValueError:
            raise HTTPException(status_code=400, detail="Enter the quantity as a whole number.")
        if qty < 1 or qty > 999:
            raise HTTPException(status_code=400, detail="The quantity has to be between 1 and 999.")
        unit = parse_cents(row["price"]) if row.get("price") not in (None, "") else int(row.get("unit_cents") or 0)
        if unit <= 0 or unit > MAX_CENTS:
            raise HTTPException(status_code=400, detail="The price has to be more than zero.")
        items.append({"description": description, "qty": qty, "unit_cents": unit})
    if not items:
        raise HTTPException(status_code=400, detail="Add at least one line to the invoice.")
    if len(items) > MAX_ITEMS:
        raise HTTPException(status_code=400, detail=f"An invoice can have up to {MAX_ITEMS} lines.")
    return items


def _load(text, fallback):
    try:
        value = json.loads(text) if text else fallback
    except (TypeError, ValueError):
        return fallback
    return value if isinstance(value, type(fallback)) else fallback


def _totals(items: List[dict], settings: dict) -> dict:
    subtotal = sum(item["qty"] * item["unit_cents"] for item in items)
    rate = Decimal(settings.get("tax_rate") or "0")
    tax = int((Decimal(subtotal) * rate / 100).quantize(Decimal("1"), rounding=ROUND_HALF_UP)) if rate else 0
    label = ""
    if tax:
        label = f"{settings.get('tax_label') or 'Tax'} ({format(rate.normalize(), 'f')}%)"
    return {"subtotal_cents": subtotal, "tax_cents": tax, "tax_label": label[:40], "total_cents": subtotal + tax}


def _bill_to(athlete: Optional[User], bill_name: str, bill_email: str) -> tuple:
    name = (bill_name or "").strip()[:255] or ((athlete.name or "").strip() if athlete else "")
    email = (bill_email or "").strip()[:255]
    if not email and athlete and not crud.is_placeholder_email(athlete.email):
        email = (athlete.email or "").strip()
    return name, email


def _clean_bill(bill_name, bill_email) -> tuple:
    name = " ".join(str(bill_name or "").split())[:255]
    email = str(bill_email or "").strip()[:255]
    if email and not EMAIL_PATTERN.match(email):
        raise HTTPException(status_code=400, detail="That billing email does not look right.")
    return name, email


# ---------------------------------------------------------------------------
# Dates
# ---------------------------------------------------------------------------
def _day(value, what: str) -> date:
    try:
        return date.fromisoformat(str(value or "").strip())
    except ValueError:
        raise HTTPException(status_code=400, detail=f"Pick {what}.")


def _zone(name: str) -> ZoneInfo:
    return ZoneInfo(notify._zone_name(name))


def step(day: date, every: str, anchor_day: int) -> date:
    """The invoice date after this one."""
    if every in STEP_DAYS:
        return day + timedelta(days=STEP_DAYS[every])
    year, month = (day.year + 1, 1) if day.month == 12 else (day.year, day.month + 1)
    last = month_calendar.monthrange(year, month)[1]
    return date(year, month, min(max(anchor_day or day.day, 1), last))


# ---------------------------------------------------------------------------
# Payloads
# ---------------------------------------------------------------------------
def _plan_payload(plan: InvoicePlan, athlete: Optional[User], settings: dict) -> dict:
    items = _load(plan.items, [])
    name, email = _bill_to(athlete, plan.bill_name, plan.bill_email)
    return {
        "id": plan.id, "user_id": plan.user_id, "athlete_name": (athlete.name if athlete else "") or "",
        "bill_name": plan.bill_name or "", "bill_email": plan.bill_email or "",
        "to_name": name, "to_email": email,
        "items": items, "every": plan.every, "every_label": EVERY.get(plan.every, plan.every),
        "next_on": plan.next_on, "active": bool(plan.active),
        "currency": settings["currency"], **_totals(items, settings),
    }


def invoice_payload(row: Invoice) -> dict:
    return {
        "id": row.id, "plan_id": row.plan_id, "user_id": row.user_id, "number": row.number,
        "issued_on": row.issued_on, "due_on": row.due_on,
        "bill_name": row.bill_name or "", "bill_email": row.bill_email or "",
        "items": _load(row.items, []), "seller": _load(row.seller, {}), "currency": row.currency or "$",
        "subtotal_cents": row.subtotal_cents or 0, "tax_label": row.tax_label or "", "tax_cents": row.tax_cents or 0,
        "total_cents": row.total_cents or 0, "status": row.status if row.status in STATUSES else "unsent",
        "sent": bool(row.sent_at), "paid_on": row.paid_on or "",
    }


def overview(db: Session, user: User) -> dict:
    _require_staff(user)
    settings = get_settings(db, user.gym_id)
    plans = _mine(db, user, InvoicePlan).order_by(InvoicePlan.next_on.asc(), InvoicePlan.id.asc()).all()
    people = {}
    ids = {plan.user_id for plan in plans}
    if ids:
        people = {p.id: p for p in db.query(User).filter(User.id.in_(ids)).all()}
    invoices = _mine(db, user, Invoice).order_by(Invoice.id.desc()).limit(200).all()
    return {
        "settings": settings,
        "can_edit_settings": access.is_admin(user),
        "email_ready": notify.email_ready(),
        "send_hour": SEND_HOUR,
        "plans": [_plan_payload(plan, people.get(plan.user_id), settings) for plan in plans],
        "invoices": [invoice_payload(row) for row in invoices],
    }


# ---------------------------------------------------------------------------
# Schedules
# ---------------------------------------------------------------------------
def _plan(db: Session, user: User, plan_id: int) -> InvoicePlan:
    _require_staff(user)
    plan = _mine(db, user, InvoicePlan).filter(InvoicePlan.id == plan_id).first()
    if not plan:
        raise HTTPException(status_code=404, detail="That schedule was not found.")
    return plan


def _apply_plan(db: Session, user: User, plan: InvoicePlan, body: dict, new: bool) -> None:
    if new or "items" in body:
        plan.items = json.dumps(_clean_items(body.get("items")))
    if new or "bill_name" in body or "bill_email" in body:
        plan.bill_name, plan.bill_email = _clean_bill(body.get("bill_name"), body.get("bill_email"))
    if new or "every" in body:
        if body.get("every") not in EVERY:
            raise HTTPException(status_code=400, detail="Pick how often the invoice repeats.")
        plan.every = body["every"]
    if new or "next_on" in body:
        day = _day(body.get("next_on"), "the date of the next invoice")
        zone = _zone(body.get("tz") or plan.tz)
        today = datetime.now(timezone.utc).astimezone(zone).date()
        if day < today and (new or day.isoformat() != plan.next_on):
            raise HTTPException(status_code=400, detail="The next invoice date cannot be in the past.")
        if new or day.isoformat() != plan.next_on:
            plan.anchor_day = day.day
        plan.next_on = day.isoformat()
    if body.get("tz"):
        plan.tz = notify._zone_name(body["tz"])
    if "active" in body and body["active"] is not None:
        plan.active = bool(body["active"])


def create_plan(db: Session, user: User, body: dict) -> dict:
    _require_staff(user)
    athlete = _athlete(db, user, body.get("user_id"))
    plan = InvoicePlan(gym_id=user.gym_id, coach_id=user.id, user_id=athlete.id, tz=notify.REMINDER_ZONE, active=True)
    _apply_plan(db, user, plan, body, new=True)
    db.add(plan)
    db.commit()
    return _plan_payload(plan, athlete, get_settings(db, user.gym_id))


def update_plan(db: Session, user: User, plan_id: int, body: dict) -> dict:
    plan = _plan(db, user, plan_id)
    _apply_plan(db, user, plan, body, new=False)
    db.commit()
    return _plan_payload(plan, crud.get_user(db, plan.user_id), get_settings(db, user.gym_id))


def delete_plan(db: Session, user: User, plan_id: int) -> dict:
    plan = _plan(db, user, plan_id)
    # The invoices it already sent stay on the list.
    db.query(Invoice).filter(Invoice.plan_id == plan.id).update({Invoice.plan_id: None}, synchronize_session=False)
    db.delete(plan)
    db.commit()
    return {"message": "Schedule removed."}


def _draft(db: Session, gym_id: int, athlete: Optional[User], bill_name: str, bill_email: str, items: List[dict], issued: date) -> dict:
    """What an invoice issued on this day would say, before it has a number."""
    settings = get_settings(db, gym_id)
    name, email = _bill_to(athlete, bill_name, bill_email)
    return {
        "number": "", "issued_on": issued.isoformat(), "due_on": (issued + timedelta(days=settings["due_days"])).isoformat(),
        "bill_name": name, "bill_email": email, "items": items, "currency": settings["currency"],
        "seller": {key: settings[key] for key in ("name", "address", "phone", "email", "pay_url")},
        "status": "unsent", "paid_on": "", "prefix": settings["prefix"], **_totals(items, settings),
    }


def preview_plan(db: Session, user: User, plan_id: int) -> bytes:
    """The PDF this schedule's next invoice will be, with a placeholder number."""
    plan = _plan(db, user, plan_id)
    draft = _draft(
        db, plan.gym_id, crud.get_user(db, plan.user_id), plan.bill_name, plan.bill_email,
        _load(plan.items, []), _day(plan.next_on, "a date"),
    )
    draft["number"] = f"{draft['prefix']}-PREVIEW"
    return invoice_pdf.build(draft, _logo(db, plan.gym_id))


# ---------------------------------------------------------------------------
# Issuing and sending
# ---------------------------------------------------------------------------
def _logo(db: Session, gym_id: int) -> str:
    row = db.query(Gym.logo).filter(Gym.id == gym_id).first()
    return (row[0] if row else "") or ""


def _issue(db: Session, draft: dict, gym_id: int, athlete: Optional[User], coach_id: Optional[int], plan: Optional[InvoicePlan]) -> Invoice:
    """Give the draft the gym's next number and save it. The caller commits."""
    db.execute(update(Gym).where(Gym.id == gym_id).values(invoice_seq=func.coalesce(Gym.invoice_seq, 0) + 1))
    seq = db.query(Gym.invoice_seq).filter(Gym.id == gym_id).scalar() or 1
    row = Invoice(
        gym_id=gym_id, plan_id=plan.id if plan else None, user_id=athlete.id if athlete else None, coach_id=coach_id,
        number=f"{draft['prefix']}-{seq:04d}", issued_on=draft["issued_on"], due_on=draft["due_on"],
        bill_name=draft["bill_name"], bill_email=draft["bill_email"], items=json.dumps(draft["items"]),
        seller=json.dumps(draft["seller"]), currency=draft["currency"], subtotal_cents=draft["subtotal_cents"],
        tax_label=draft["tax_label"], tax_cents=draft["tax_cents"], total_cents=draft["total_cents"], status="unsent",
    )
    db.add(row)
    db.flush()
    return row


def email_text(invoice: dict) -> str:
    symbol = invoice["currency"]
    seller = invoice.get("seller") or {}
    first = (invoice.get("bill_name") or "").strip().split(" ")[0] or "there"
    total = invoice_pdf.money(invoice["total_cents"], symbol)
    lines = [
        f"Hi {first},", "",
        f"Here is invoice {invoice['number']} from {seller.get('name') or 'your coach'} for {total}, due {invoice_pdf.long_date(invoice['due_on'])}.", "",
    ]
    for item in invoice["items"]:
        amount = invoice_pdf.money(item["qty"] * item["unit_cents"], symbol)
        lines.append(f"  {item['description']}" + (f" x {item['qty']}" if item["qty"] != 1 else "") + f": {amount}")
    if invoice.get("tax_cents"):
        lines.append(f"  {invoice['tax_label']}: {invoice_pdf.money(invoice['tax_cents'], symbol)}")
    lines += [f"  Total: {total}", ""]
    if seller.get("pay_url"):
        lines += [f"Pay online: {seller['pay_url']}", ""]
    lines.append("The invoice is attached as a PDF. Reply to this email with any questions.")
    return "\n".join(lines)


def _deliver(db: Session, row: Invoice) -> bool:
    """Email the invoice. Marks it sent when the email service accepts it."""
    invoice = invoice_payload(row)
    to = (row.bill_email or "").strip()
    if not to or crud.is_placeholder_email(to):
        return False
    seller = invoice["seller"]
    reply_to = seller.get("email") or ""
    if not reply_to and row.coach_id:
        coach = crud.get_user(db, row.coach_id)
        reply_to = (coach.email if coach and not crud.is_placeholder_email(coach.email) else "") or ""
    total = invoice_pdf.money(invoice["total_cents"], invoice["currency"])
    ok = notify.send_file_email(
        to, f"Invoice {row.number} from {seller.get('name') or 'your coach'}: {total} due {invoice_pdf.long_date(row.due_on)}",
        email_text(invoice), f"Invoice-{row.number}.pdf", invoice_pdf.build(invoice, _logo(db, row.gym_id)), reply_to=reply_to,
    )
    if ok:
        row.sent_at = datetime.utcnow()
        if row.status == "unsent":
            row.status = "sent"
        db.commit()
    return ok


def _find(db: Session, user: User, invoice_id: int) -> Invoice:
    _require_staff(user)
    row = _mine(db, user, Invoice).filter(Invoice.id == invoice_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="That invoice was not found.")
    return row


def _sent_result(row: Invoice, ok: bool) -> dict:
    if ok:
        message = f"Invoice {row.number} sent to {row.bill_email}."
    elif not (row.bill_email or "").strip() or crud.is_placeholder_email(row.bill_email):
        message = f"Invoice {row.number} is saved, but there is no email address to send it to."
    elif not notify.email_ready():
        message = f"Invoice {row.number} is saved, but email is not set up on this site, so it was not sent."
    else:
        message = f"Invoice {row.number} is saved, but the email did not go out. Try Send again."
    return {"invoice": invoice_payload(row), "sent": ok, "message": message}


def send_now(db: Session, user: User, body: dict) -> dict:
    """A one-off invoice: issued today and emailed straight away."""
    _require_staff(user)
    athlete = _athlete(db, user, body.get("user_id"))
    items = _clean_items(body.get("items"))
    bill_name, bill_email = _clean_bill(body.get("bill_name"), body.get("bill_email"))
    today = datetime.now(timezone.utc).astimezone(_zone(body.get("tz") or "")).date()
    draft = _draft(db, user.gym_id, athlete, bill_name, bill_email, items, today)
    row = _issue(db, draft, user.gym_id, athlete, user.id, None)
    db.commit()
    return _sent_result(row, _deliver(db, row))


def resend(db: Session, user: User, invoice_id: int) -> dict:
    row = _find(db, user, invoice_id)
    if row.status == "void":
        raise HTTPException(status_code=400, detail="A void invoice cannot be sent.")
    if not (row.bill_email or "").strip() and row.user_id:
        # The athlete may have been given an email since.
        athlete = crud.get_user(db, row.user_id)
        _, email = _bill_to(athlete, "", "")
        if email:
            row.bill_email = email
            db.commit()
    return _sent_result(row, _deliver(db, row))


def set_status(db: Session, user: User, invoice_id: int, status: str, tz: str = "") -> dict:
    row = _find(db, user, invoice_id)
    if status == "paid":
        if row.status == "void":
            raise HTTPException(status_code=400, detail="A void invoice cannot be marked paid.")
        row.status = "paid"
        row.paid_on = datetime.now(timezone.utc).astimezone(_zone(tz)).date().isoformat()
    elif status == "unpaid":
        if row.status == "paid":
            row.status = "sent" if row.sent_at else "unsent"
            row.paid_on = ""
    elif status == "void":
        row.status = "void"
        row.paid_on = ""
    else:
        raise HTTPException(status_code=400, detail="Pick paid, unpaid or void.")
    db.commit()
    return invoice_payload(row)


def pdf(db: Session, user: User, invoice_id: int) -> tuple:
    row = _find(db, user, invoice_id)
    return f"Invoice-{row.number}.pdf", invoice_pdf.build(invoice_payload(row), _logo(db, row.gym_id))


def run_due(db: Session, now: Optional[datetime] = None) -> dict:
    """Issue and email every scheduled invoice whose day has come. Safe to call as often as wanted:
    the invoice is saved and the schedule moved on before the email goes, and a schedule can issue
    only one invoice a day, so a repeated or overlapping call never sends a second one."""
    result = {"sent": 0, "failed": 0}
    if not notify.email_ready():
        return {**result, "skipped": "email is not set up"}
    now = now or datetime.now(timezone.utc)
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    # Nowhere on earth is more than a day ahead of UTC.
    horizon = (now + timedelta(days=1)).date().isoformat()
    plans = db.query(InvoicePlan).filter(
        InvoicePlan.active.is_(True), InvoicePlan.next_on <= horizon,
    ).order_by(InvoicePlan.next_on.asc(), InvoicePlan.id.asc()).all()
    # A gym whose own plan has ended cannot reach its schedules to change them, so none run.
    ended = gym_plans.ended_gym_ids(db)
    for plan_id in [plan.id for plan in plans if plan.gym_id not in ended]:
        if result["sent"] + result["failed"] >= RUN_LIMIT:
            break
        try:
            plan = db.query(InvoicePlan).filter(InvoicePlan.id == plan_id).first()
            if not plan or not plan.active:
                continue
            local = now.astimezone(_zone(plan.tz))
            today = local.date()
            try:
                due = date.fromisoformat(plan.next_on)
            except ValueError:
                continue
            if due > today or local.hour < SEND_HOUR:
                continue
            athlete = crud.get_user(db, plan.user_id)
            if not athlete or not athlete.is_active or athlete.gym_id != plan.gym_id:
                continue
            draft = _draft(db, plan.gym_id, athlete, plan.bill_name, plan.bill_email, _load(plan.items, []), today)
            if not draft["items"]:
                continue
            row = _issue(db, draft, plan.gym_id, athlete, plan.coach_id, plan)
            # A missed day is not made up for with a pile of invoices: one goes, then the next future date.
            following = step(due, plan.every, plan.anchor_day)
            while following <= today:
                following = step(following, plan.every, plan.anchor_day)
            plan.next_on = following.isoformat()
            db.commit()
        except IntegrityError:
            db.rollback()  # another call issued this schedule's invoice for today
            continue
        except Exception as exc:  # one schedule's failure must not stop the rest
            db.rollback()
            logger.warning(f"Scheduled invoice failed for plan {plan_id}: {exc}")
            result["failed"] += 1
            continue
        try:
            ok = _deliver(db, row)
        except Exception as exc:
            db.rollback()
            logger.warning(f"Scheduled invoice email failed for plan {plan_id}: {exc}")
            ok = False
        result["sent" if ok else "failed"] += 1
    return result
