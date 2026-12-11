"""Invoices: the gym's billing details, invoices emailed on a schedule, and one-off invoices."""
import io
import unittest
from datetime import date, datetime, timedelta, timezone
from unittest import mock

from pypdf import PdfReader

try:
    import test_round14_15 as r14
except ImportError:  # run as tests.test_invoices
    from tests import test_round14_15 as r14

from app import invoice_pdf, invoices, notify  # noqa: E402
from app.config import settings  # noqa: E402
from app.database import SessionLocal  # noqa: E402
from app.models import Invoice, InvoicePlan  # noqa: E402

TORONTO, EMAIL_ON = r14.TORONTO, r14.EMAIL_ON


def at_local(day: date, hour: int, minute: int = 0) -> datetime:
    return datetime(day.year, day.month, day.day, hour, minute, tzinfo=TORONTO).astimezone(timezone.utc)


def today() -> date:
    return datetime.now(TORONTO).date()


class _InvoiceBase(r14._Base):

    def _files(self, ok=True):
        sent = []

        def fake(to, subject, text, filename, content, reply_to=""):
            sent.append({"to": to, "subject": subject, "text": text, "filename": filename, "content": content, "reply_to": reply_to})
            return ok
        return sent, mock.patch.object(notify, "send_file_email", side_effect=fake)

    def _run(self, when, ok=True):
        sent, patch = self._files(ok)
        db = SessionLocal()
        try:
            with mock.patch.multiple(settings, **EMAIL_ON), patch:
                result = invoices.run_due(db, when)
        finally:
            db.close()
        return result, [m for m in sent if self.stamp in m["to"]]

    def _plan(self, auth, athlete, status=201, **extra):
        body = {
            "user_id": athlete["user"]["id"], "items": [{"description": "Monthly training", "qty": 1, "price": "120"}],
            "every": "month", "next_on": today().isoformat(), "tz": "America/Toronto", **extra,
        }
        res = self.client.post("/api/invoices/plans", json=body, headers=auth)
        self.assertEqual(res.status_code, status, res.text)
        return res.json()

    def _overview(self, auth):
        res = self.client.get("/api/invoices", headers=auth)
        self.assertEqual(res.status_code, 200, res.text)
        return res.json()

    def _text(self, content):
        return PdfReader(io.BytesIO(content)).pages[0].extract_text()


class InvoiceSettingsTests(_InvoiceBase):

    def test_details_start_from_the_gym_name_and_an_admin_changes_them(self):
        auth, _ = self._gym_coach()
        start = self._overview(auth)
        self.assertEqual(start["settings"]["name"], f"Gym {self.stamp}")
        self.assertEqual((start["settings"]["currency"], start["settings"]["due_days"], start["settings"]["prefix"]), ("$", 30, "INV"))
        self.assertTrue(start["can_edit_settings"])
        saved = self.client.put("/api/invoices/settings", json={
            "name": "Torch Performance", "address": "20 Example Ave\nToronto Ontario\nCanada", "phone": "+1 555 0100",
            "email": "billing@example.com", "currency": "C$", "tax_label": "HST", "tax_rate": "13%", "prefix": "tp 1!",
            "due_days": 14, "pay_url": "https://example.com/pay",
        }, headers=auth)
        self.assertEqual(saved.status_code, 200, saved.text)
        self.assertEqual((saved.json()["prefix"], saved.json()["tax_rate"], saved.json()["due_days"]), ("TP1", "13", 14))
        self.assertEqual(self._overview(auth)["settings"]["address"], "20 Example Ave\nToronto Ontario\nCanada")

    def test_bad_details_are_refused(self):
        auth, _ = self._gym_coach()
        for body in ({"pay_url": "javascript:alert(1)"}, {"pay_url": "http://example.com"}, {"tax_rate": "lots"}, {"tax_rate": "80"}, {"email": "nope"}, {"due_days": 400}):
            res = self.client.put("/api/invoices/settings", json=body, headers=auth)
            self.assertEqual(res.status_code, 400, f"{body}: {res.text}")

    def test_athletes_cannot_see_invoices(self):
        auth, team_id = self._gym_coach()
        athlete, _ = self._athlete(auth, team_id, "Ivy")
        login = self.client.post("/api/auth/login", json={"email": athlete["user"]["email"], "password": athlete["temporary_password"]})
        self.assertEqual(login.status_code, 200, login.text)
        theirs = self._auth(login.json()["access_token"])
        self.assertEqual(self.client.get("/api/invoices", headers=theirs).status_code, 403)
        self.assertEqual(self.client.put("/api/invoices/settings", json={"name": "Mine"}, headers=theirs).status_code, 403)


class InvoiceScheduleTests(_InvoiceBase):

    def test_a_schedule_sends_its_invoice_on_the_day_and_moves_to_next_month(self):
        auth, team_id = self._gym_coach()
        athlete, _ = self._athlete(auth, team_id, "Ada")
        self.client.put("/api/invoices/settings", json={"name": "Torch", "currency": "C$", "email": "billing@example.com", "pay_url": "https://example.com/pay"}, headers=auth)
        plan = self._plan(auth, athlete)
        self.assertEqual((plan["total_cents"], plan["every_label"], plan["to_email"]), (12000, "Every month", athlete["user"]["email"]))

        result, sent = self._run(at_local(today(), 7, 45))
        self.assertEqual(sent, [], "not before the morning")
        result, sent = self._run(at_local(today(), 8, 0))
        self.assertEqual(result["sent"], 1)
        self.assertEqual([m["to"] for m in sent], [athlete["user"]["email"]])
        mail = sent[0]
        self.assertEqual(mail["reply_to"], "billing@example.com")
        self.assertIn("C$120.00", mail["subject"])
        self.assertIn("Pay online: https://example.com/pay", mail["text"])
        self.assertTrue(mail["filename"].startswith("Invoice-INV-") and mail["filename"].endswith(".pdf"))
        page = self._text(mail["content"])
        for expected in ("Invoice number INV-0001", "Torch", "Bill to", "Ada", "Monthly training", "C$120.00 due", "Amount due C$120.00", "Pay online"):
            self.assertIn(expected, page)

        _, again = self._run(at_local(today(), 8, 15))
        self.assertEqual(again, [], "once, however often the scheduler calls")
        seen = self._overview(auth)
        self.assertEqual([(i["number"], i["status"], i["total_cents"]) for i in seen["invoices"]], [("INV-0001", "sent", 12000)])
        self.assertEqual(seen["plans"][0]["next_on"], invoices.step(today(), "month", today().day).isoformat())
        due = date.fromisoformat(seen["invoices"][0]["due_on"])
        self.assertEqual(due, today() + timedelta(days=30))

    def test_a_missed_schedule_sends_one_invoice_not_a_pile(self):
        auth, team_id = self._gym_coach()
        athlete, _ = self._athlete(auth, team_id, "Ben")
        plan = self._plan(auth, athlete, every="week")
        db = SessionLocal()
        try:
            row = db.query(InvoicePlan).filter(InvoicePlan.id == plan["id"]).first()
            row.next_on = (today() - timedelta(days=30)).isoformat()
            db.commit()
        finally:
            db.close()
        result, sent = self._run(at_local(today(), 10))
        self.assertEqual(len(sent), 1)
        seen = self._overview(auth)
        self.assertEqual(len(seen["invoices"]), 1)
        self.assertEqual(seen["invoices"][0]["issued_on"], today().isoformat())
        self.assertGreater(seen["plans"][0]["next_on"], today().isoformat())
        self.assertEqual((date.fromisoformat(seen["plans"][0]["next_on"]) - (today() - timedelta(days=30))).days % 7, 0)

    def test_a_paused_schedule_sends_nothing_and_resumes(self):
        auth, team_id = self._gym_coach()
        athlete, _ = self._athlete(auth, team_id, "Cal")
        plan = self._plan(auth, athlete)
        paused = self.client.put(f"/api/invoices/plans/{plan['id']}", json={"active": False}, headers=auth)
        self.assertEqual((paused.status_code, paused.json()["active"]), (200, False))
        _, sent = self._run(at_local(today(), 10))
        self.assertEqual(sent, [])
        self.client.put(f"/api/invoices/plans/{plan['id']}", json={"active": True}, headers=auth)
        _, sent = self._run(at_local(today(), 10))
        self.assertEqual(len(sent), 1)

    def test_an_email_that_fails_is_kept_as_not_sent_and_can_be_sent_again(self):
        auth, team_id = self._gym_coach()
        athlete, _ = self._athlete(auth, team_id, "Dee")
        self._plan(auth, athlete)
        result, _ = self._run(at_local(today(), 9), ok=False)
        self.assertEqual((result["sent"], result["failed"]), (0, 1))
        _, retried = self._run(at_local(today(), 9, 15), ok=True)
        self.assertEqual(retried, [], "the scheduler does not issue it a second time")
        invoice = self._overview(auth)["invoices"][0]
        self.assertEqual(invoice["status"], "unsent")
        sent, patch = self._files()
        with mock.patch.multiple(settings, **EMAIL_ON), patch:
            res = self.client.post(f"/api/invoices/{invoice['id']}/send", headers=auth)
        self.assertEqual(res.status_code, 200, res.text)
        self.assertTrue(res.json()["sent"])
        self.assertEqual(res.json()["invoice"]["status"], "sent")
        self.assertEqual(len(sent), 1)

    def test_a_schedule_can_bill_someone_else_and_carries_tax(self):
        auth, team_id = self._gym_coach()
        athlete, _ = self._athlete(auth, team_id, "Eve")
        self.client.put("/api/invoices/settings", json={"tax_label": "HST", "tax_rate": "13"}, headers=auth)
        self._plan(auth, athlete, bill_name="Eve's Mum", bill_email=f"mum.{self.stamp}@example.com",
                   items=[{"description": "Sessions", "qty": 4, "price": "45.50"}])
        _, sent = self._run(at_local(today(), 12))
        self.assertEqual([m["to"] for m in sent], [f"mum.{self.stamp}@example.com"])
        invoice = self._overview(auth)["invoices"][0]
        self.assertEqual((invoice["subtotal_cents"], invoice["tax_cents"], invoice["total_cents"], invoice["tax_label"]), (18200, 2366, 20566, "HST (13%)"))
        page = self._text(sent[0]["content"])
        self.assertIn("HST (13%) $23.66", page)
        self.assertIn("Eve's Mum", page)

    def test_schedule_rules(self):
        auth, team_id = self._gym_coach()
        athlete, _ = self._athlete(auth, team_id, "Fay")
        self._plan(auth, athlete, status=400, next_on=(today() - timedelta(days=2)).isoformat())
        self._plan(auth, athlete, status=400, every="daily")
        self._plan(auth, athlete, status=400, items=[])
        self._plan(auth, athlete, status=400, items=[{"description": "Free", "qty": 1, "price": "0"}])
        self._plan(auth, athlete, status=400, bill_email="not-an-email")
        self._plan(auth, athlete, status=404, user_id=99999999)

    def test_another_gyms_coach_cannot_see_or_touch_a_schedule(self):
        auth, team_id = self._gym_coach()
        athlete, _ = self._athlete(auth, team_id, "Gus")
        plan = self._plan(auth, athlete)
        self.stamp = self.stamp + "x"
        rival, _ = self._gym_coach("Rival")
        self.assertEqual(self._overview(rival)["plans"], [])
        self.assertEqual(self.client.put(f"/api/invoices/plans/{plan['id']}", json={"active": False}, headers=rival).status_code, 404)
        self.assertEqual(self.client.delete(f"/api/invoices/plans/{plan['id']}", headers=rival).status_code, 404)
        self.assertEqual(self.client.get(f"/api/invoices/plans/{plan['id']}/preview.pdf", headers=rival).status_code, 404)
        self._plan(rival, athlete, status=404)

    def test_removing_a_schedule_keeps_the_invoices_it_sent(self):
        auth, team_id = self._gym_coach()
        athlete, _ = self._athlete(auth, team_id, "Hal")
        plan = self._plan(auth, athlete)
        self._run(at_local(today(), 9))
        preview = self.client.get(f"/api/invoices/plans/{plan['id']}/preview.pdf", headers=auth)
        self.assertEqual(preview.status_code, 200)
        self.assertIn("INV-PREVIEW", self._text(preview.content))
        self.assertEqual(self.client.delete(f"/api/invoices/plans/{plan['id']}", headers=auth).status_code, 200)
        seen = self._overview(auth)
        self.assertEqual((len(seen["plans"]), len(seen["invoices"])), (0, 1))

    def test_the_scheduler_route_sends_invoices_too(self):
        auth, team_id = self._gym_coach()
        athlete, _ = self._athlete(auth, team_id, "Ike")
        self._plan(auth, athlete)
        sent, patch = self._files()
        real, noon = invoices.run_due, at_local(today(), 12)
        with mock.patch.multiple(settings, CRON_SECRET="s3cret", **EMAIL_ON), patch, \
                mock.patch.object(invoices, "run_due", side_effect=lambda db: real(db, noon)):
            res = self.client.post("/api/cron/reminders", headers={"X-Cron-Key": "s3cret"})
        self.assertEqual(res.status_code, 200, res.text)
        self.assertIn("sent", res.json(), "the workout reminders still report")
        self.assertGreaterEqual(res.json()["invoices"]["sent"], 1)
        self.assertEqual([m["to"] for m in sent if self.stamp in m["to"]], [athlete["user"]["email"]])


class InvoiceSendTests(_InvoiceBase):

    def _send(self, auth, athlete, ok=True, **extra):
        sent, patch = self._files(ok)
        with mock.patch.multiple(settings, **EMAIL_ON), patch:
            res = self.client.post("/api/invoices", json={
                "user_id": athlete["user"]["id"], "items": [{"description": "Initial deposit", "qty": 1, "price": "1,250.00"}],
                "tz": "America/Toronto", **extra,
            }, headers=auth)
        return res, sent

    def test_a_one_off_invoice_is_numbered_sent_and_marked_paid(self):
        auth, team_id = self._gym_coach()
        athlete, _ = self._athlete(auth, team_id, "Jo")
        first, sent = self._send(auth, athlete)
        self.assertEqual(first.status_code, 201, first.text)
        self.assertTrue(first.json()["sent"])
        second, _ = self._send(auth, athlete)
        self.assertEqual([first.json()["invoice"]["number"], second.json()["invoice"]["number"]], ["INV-0001", "INV-0002"])
        self.assertEqual(first.json()["invoice"]["total_cents"], 125000)
        self.assertIn("$1,250.00", sent[0]["subject"])

        invoice_id = first.json()["invoice"]["id"]
        paid = self.client.put(f"/api/invoices/{invoice_id}", json={"status": "paid", "tz": "America/Toronto"}, headers=auth)
        self.assertEqual((paid.json()["status"], paid.json()["paid_on"]), ("paid", today().isoformat()))
        file = self.client.get(f"/api/invoices/{invoice_id}/pdf", headers=auth)
        self.assertEqual((file.status_code, file.headers["content-type"]), (200, "application/pdf"))
        page = self._text(file.content)
        self.assertIn("$1,250.00 paid", page)
        self.assertIn("Amount due $0.00", page)
        unpaid = self.client.put(f"/api/invoices/{invoice_id}", json={"status": "unpaid"}, headers=auth)
        self.assertEqual(unpaid.json()["status"], "sent")
        void = self.client.put(f"/api/invoices/{invoice_id}", json={"status": "void"}, headers=auth)
        self.assertEqual(void.json()["status"], "void")
        self.assertEqual(self.client.put(f"/api/invoices/{invoice_id}", json={"status": "paid"}, headers=auth).status_code, 400)
        self.assertEqual(self.client.post(f"/api/invoices/{invoice_id}/send", headers=auth).status_code, 400)

    def test_an_issued_invoice_keeps_what_was_printed_on_it(self):
        auth, team_id = self._gym_coach()
        athlete, _ = self._athlete(auth, team_id, "Kit")
        made, _ = self._send(auth, athlete)
        self.client.put("/api/invoices/settings", json={"name": "New Name", "currency": "C$", "tax_rate": "13"}, headers=auth)
        invoice = self._overview(auth)["invoices"][0]
        self.assertEqual((invoice["seller"]["name"], invoice["currency"], invoice["tax_cents"]), (f"Gym {self.stamp}", "$", 0))
        self.assertEqual(invoice["id"], made.json()["invoice"]["id"])

    def test_without_email_set_up_the_invoice_is_saved_and_says_so(self):
        auth, team_id = self._gym_coach()
        athlete, _ = self._athlete(auth, team_id, "Lou")
        with mock.patch.multiple(settings, RESEND_API_KEY="", NOTIFY_FROM_EMAIL=""):
            res = self.client.post("/api/invoices", json={"user_id": athlete["user"]["id"], "items": [{"description": "Session", "price": "80"}]}, headers=auth)
            self.assertEqual(res.status_code, 201, res.text)
            self.assertFalse(res.json()["sent"])
            self.assertIn("email is not set up", res.json()["message"])
            self.assertEqual(res.json()["invoice"]["status"], "unsent")
            db = SessionLocal()
            try:
                self.assertEqual(invoices.run_due(db).get("skipped"), "email is not set up")
            finally:
                db.close()


class InvoicePdfTests(unittest.TestCase):

    def test_money_dates_and_month_steps(self):
        self.assertEqual(invoice_pdf.money(125000, "C$"), "C$1,250.00")
        self.assertEqual(invoice_pdf.money(5, "$"), "$0.05")
        self.assertEqual(invoice_pdf.long_date("2024-10-03"), "October 3, 2024")
        self.assertEqual(invoices.step(date(2027, 1, 31), "month", 31), date(2027, 2, 28))
        self.assertEqual(invoices.step(date(2027, 2, 28), "month", 31), date(2027, 3, 31))
        self.assertEqual(invoices.step(date(2026, 12, 15), "month", 15), date(2027, 1, 15))
        self.assertEqual(invoices.step(date(2026, 12, 15), "2weeks", 15), date(2026, 12, 29))
        self.assertEqual(invoices.parse_cents("$1,250.00"), 125000)
        self.assertEqual(invoices.parse_cents("45.5"), 4550)

    def test_a_png_logo_is_placed_on_the_page(self):
        import base64, struct, zlib

        def chunk(kind, body):
            return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))
        rows = b"".join(b"\x00" + b"".join(bytes([255, 255, 255, 255 if (x + y) % 2 else 0]) for x in range(8)) for y in range(4))
        png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 8, 4, 8, 6, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")
        logo = "data:image/png;base64," + base64.b64encode(png).decode()
        image = invoice_pdf.read_logo(logo)
        self.assertEqual((image.width, image.height, image.colors, image.light), (8, 4, 3, True))
        content = invoice_pdf.build({"number": "INV-0001", "issued_on": "2026-12-11", "due_on": "2026-12-12", "items": [], "seller": {}}, logo=logo)
        reader = PdfReader(io.BytesIO(content))
        self.assertEqual(len(reader.pages[0].images), 1)

    def test_the_page_is_a_readable_pdf_even_with_odd_text(self):
        content = invoice_pdf.build({
            "number": "INV-0007", "issued_on": "2026-12-11", "due_on": "2027-01-10", "currency": "€",
            "seller": {"name": "Café (Montréal) \\ Co", "address": "1 Rue\nMontréal", "phone": "", "email": "", "pay_url": ""},
            "bill_name": "Zoë 日本", "bill_email": "z@example.com",
            "items": [{"description": "Word " * 60, "qty": 2, "unit_cents": 999}],
            "subtotal_cents": 1998, "tax_label": "", "tax_cents": 0, "total_cents": 1998, "status": "sent",
        }, logo="data:image/png;base64,not-a-real-image")
        self.assertTrue(content.startswith(b"%PDF-1.4"))
        page = PdfReader(io.BytesIO(content)).pages[0].extract_text()
        self.assertIn("Café (Montréal) \\ Co", page)
        self.assertIn("€19.98 due January 10, 2027", page)
        self.assertNotIn("Pay online", page)


if __name__ == "__main__":
    unittest.main()
