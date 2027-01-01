"""Phase-7 platform API (webapp/backend): health endpoints. Runs on in-memory SQLite; Docker runs PostgreSQL."""

import unittest

from tests import webapp_env  # noqa: F401  (environment before importing app)


class UTCDateTimeTest(unittest.TestCase):
    def test_loaded_times_are_utc_and_the_same_instant(self):
        from datetime import datetime, timedelta, timezone

        from app.models import UTCDateTime

        load = lambda v: UTCDateTime().process_result_value(v, None)  # noqa: E731
        hanoi = datetime(2027, 1, 1, 11, 44, 26, 548017, tzinfo=timezone(timedelta(hours=7)))  # as PostgreSQL sends it
        utc = load(hanoi)
        self.assertEqual(utc.utcoffset(), timedelta(0))
        self.assertEqual(utc, hanoi)  # aware datetimes compare as instants
        self.assertEqual(utc.timestamp(), hanoi.timestamp())
        self.assertEqual(utc.isoformat(), "2027-01-01T04:44:26.548017+00:00")  # converted, not relabelled (11:44+00:00)
        self.assertEqual(load(datetime(2027, 1, 1, 4, 44)), datetime(2027, 1, 1, 4, 44, tzinfo=timezone.utc))  # SQLite
        self.assertIsNone(load(None))


class HealthTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from fastapi.testclient import TestClient

        from app.main import app

        cls.client = TestClient(app)

    def test_live_and_ready(self):
        self.assertEqual(self.client.get("/api/v1/health/live").json(), {"status": "ok"})
        r = self.client.get("/api/v1/health/ready").json()
        self.assertEqual((r["status"], r["blocking_reasons"]), ("ready", []))

    def test_roles_and_states_are_listed_in_the_api_schema(self):
        s = self.client.get("/openapi.json").json()["components"]["schemas"]
        enum = lambda name: s[name]["enum"]  # noqa: E731
        self.assertEqual(enum("Role"), ["admin", "doctor", "patient"])
        self.assertEqual(enum("CaseStatus"), ["draft", "ready", "queued", "running", "awaiting_review", "approved", "failed"])
        self.assertEqual(enum("JobState"), ["queued", "running", "succeeded", "failed", "cancelled"])
        self.assertEqual((enum("JobKind"), enum("MaskSource")), (["segment", "recompute"], ["ai", "doctor"]))
        from app.models import Role
        self.assertEqual((str(Role.doctor), f"{Role.doctor}", Role.doctor), ("doctor", "doctor", "doctor"))  # same on 3.10 and 3.12

    def test_ready_reports_unwritable_storage(self):
        from pathlib import Path
        import tempfile

        import app.main as main

        good = main.DATA_DIR
        blocker = Path(tempfile.mkdtemp()) / "a_file"
        blocker.write_bytes(b"")  # a file where the data folder should be: nothing can be written under it
        main.DATA_DIR = blocker / "data"
        try:
            r = self.client.get("/api/v1/health/ready")
            self.assertEqual((r.status_code, r.json()["status"]), (503, "not_ready"))
            self.assertIn("image storage not writable", r.json()["blocking_reasons"][0])
        finally:
            main.DATA_DIR = good

    def test_ready_reports_database_down(self):
        from sqlalchemy import create_engine

        import app.main as main

        good = main.engine
        main.engine = create_engine("postgresql+psycopg://x:x@127.0.0.1:1/none", connect_args={"connect_timeout": 1})
        try:
            r = self.client.get("/api/v1/health/ready")
            self.assertEqual(r.status_code, 503)
            self.assertIn("database unavailable", r.json()["blocking_reasons"][0])
        finally:
            main.engine = good


if __name__ == "__main__":
    unittest.main()
