"""Production talks to Supabase's transaction pooler; browsers and bots find the root files they ask for."""
import os
import tempfile
import unittest

os.environ.setdefault("DATABASE_URL", "sqlite:///" + os.path.join(tempfile.mkdtemp(), "pooler.db"))
os.environ["SUPABASE_URL"] = ""

from fastapi.testclient import TestClient  # noqa: E402

from app.database import Base, build_engine, engine, uses_transaction_pooler  # noqa: E402
from app.main import app  # noqa: E402

POOLER = "aws-1-ca-central-1.pooler.supabase.com"


class TransactionPoolerTests(unittest.TestCase):
    def test_port_6543_with_psycopg_is_the_transaction_pooler(self):
        self.assertTrue(uses_transaction_pooler(f"postgresql+psycopg://u:p@{POOLER}:6543/postgres"))

    def test_session_pooler_and_direct_connections_are_not(self):
        self.assertFalse(uses_transaction_pooler(f"postgresql+psycopg://u:p@{POOLER}:5432/postgres"))
        self.assertFalse(uses_transaction_pooler("postgresql+psycopg://u:p@db.example.supabase.co/postgres"))
        self.assertFalse(uses_transaction_pooler("sqlite:///./workout.db"))

    def test_psycopg2_is_left_alone(self):
        # prepare_threshold is a psycopg 3 option; psycopg2 would refuse it.
        self.assertFalse(uses_transaction_pooler(f"postgresql+psycopg2://u:p@{POOLER}:6543/postgres"))

    def test_engine_turns_off_prepared_statements_for_the_transaction_pooler(self):
        captured = {}
        import app.database as database

        real = database.create_engine
        database.create_engine = lambda url, **kw: captured.update(kw) or real("sqlite://")
        try:
            build_engine(f"postgresql+psycopg://u:p@{POOLER}:6543/postgres")
            self.assertEqual(captured["connect_args"], {"prepare_threshold": None})
            captured.clear()
            build_engine(f"postgresql+psycopg://u:p@{POOLER}:5432/postgres")
            self.assertEqual(captured["connect_args"], {})
        finally:
            database.create_engine = real


class RootFileTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        Base.metadata.create_all(bind=engine)
        cls.client = TestClient(app)

    def test_robots_keeps_crawlers_out_of_the_api(self):
        r = self.client.get("/robots.txt")
        self.assertEqual(r.status_code, 200)
        self.assertIn("Disallow: /api/", r.text)

    def test_favicon_png_is_served_without_signing_in(self):
        r = self.client.get("/favicon.png")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.headers["content-type"], "image/png")

    def test_sized_touch_icons_are_served(self):
        for path in ("/apple-touch-icon-240x240.png", "/apple-touch-icon-240x240-precomposed.png",
                     "/apple-touch-icon-180x180.png"):
            r = self.client.get(path)
            self.assertEqual(r.status_code, 200, path)
            self.assertEqual(r.headers["content-type"], "image/png")

    def test_plain_touch_icons_still_work(self):
        for path in ("/apple-touch-icon.png", "/apple-touch-icon-precomposed.png"):
            self.assertEqual(self.client.get(path).status_code, 200, path)

    def test_other_names_are_not_found(self):
        for path in ("/apple-touch-icon-evil.png", "/apple-touch-icon-..%2F.env.png"):
            self.assertEqual(self.client.get(path).status_code, 404, path)


if __name__ == "__main__":
    unittest.main()
