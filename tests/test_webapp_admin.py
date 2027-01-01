"""Admin: overview counts, settings (with conflict detection) and their effect, user and audit filters."""

import unittest

from tests.webapp_env import ADMIN_PASS, ADMIN_USER


class AdminTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from fastapi.testclient import TestClient

        from app.main import app

        cls.c = TestClient(app)
        cls.c.__enter__()
        r = cls.c.post("/api/v1/auth/login", json={"username": ADMIN_USER, "password": "Strong-New-Pass-42"})
        if r.status_code != 200:
            r = cls.c.post("/api/v1/auth/login", json={"username": ADMIN_USER, "password": ADMIN_PASS})
        tok = r.json()["access_token"]
        if r.json()["user"]["must_change_password"]:
            tok = cls.c.post("/api/v1/auth/change-password", headers={"Authorization": f"Bearer {tok}"},
                             json={"current_password": ADMIN_PASS, "new_password": "Strong-New-Pass-42"}).json()["access_token"]
        cls.admin = {"Authorization": f"Bearer {tok}"}
        cls.doctor = cls._doctor("adm.doc")

    @classmethod
    def tearDownClass(cls):
        cls.c.__exit__(None, None, None)

    @classmethod
    def _doctor(cls, username):
        r = cls.c.post("/api/v1/admin/users", headers=cls.admin, json={"username": username, "display_name": "Bác sĩ Lọc", "role": "doctor"})
        temp = r.json()["temporary_password"]
        tok = cls.c.post("/api/v1/auth/login", json={"username": username, "password": temp}).json()["access_token"]
        tok = cls.c.post("/api/v1/auth/change-password", headers={"Authorization": f"Bearer {tok}"},
                         json={"current_password": temp, "new_password": "Doctor-Pass-123"}).json()["access_token"]
        return {"Authorization": f"Bearer {tok}"}

    def settings(self):
        return self.c.get("/api/v1/admin/settings", headers=self.admin).json()

    def put(self, **changes):
        s = self.settings()
        body = {k: s[k] for k in ("accept_jobs", "max_upload_mb", "storage_quota_gb", "version")} | changes
        return self.c.put("/api/v1/admin/settings", headers=self.admin, json=body)

    def test_settings_conflict_and_validation(self):
        s = self.settings()
        base = {k: s[k] for k in ("accept_jobs", "max_upload_mb", "storage_quota_gb", "version")}
        first = self.c.put("/api/v1/admin/settings", headers=self.admin, json={**base, "max_upload_mb": 300})
        self.assertEqual((first.status_code, first.json()["version"]), (200, base["version"] + 1))
        # A second admin saving from the same loaded version is refused, not silently applied.
        stale = self.c.put("/api/v1/admin/settings", headers=self.admin, json={**base, "max_upload_mb": 100})
        self.assertEqual(stale.status_code, 409)
        self.assertEqual(self.settings()["max_upload_mb"], 300)
        self.assertEqual(self.put(max_upload_mb=601).status_code, 422)  # above the hard limit
        self.assertEqual(self.put(storage_quota_gb=0).status_code, 422)
        self.assertEqual(self.c.get("/api/v1/admin/settings", headers=self.doctor).status_code, 403)
        self.assertEqual(self.put(max_upload_mb=600).status_code, 200)

    def test_paused_jobs_block_new_runs_only(self):
        from app.db import SessionLocal
        from app.models import ModelEntry

        with SessionLocal() as db:
            db.merge(ModelEntry(name="m-adm", label="m", modalities=[], required=[], available=True, is_default=False))
            db.commit()
        pt = self.c.post("/api/v1/patients", headers=self.doctor, json={"code": "ADM-1"}).json()
        case = self.c.post(f"/api/v1/patients/{pt['id']}/cases", headers=self.doctor, json={}).json()
        self.assertEqual(self.put(accept_jobs=False).status_code, 200)
        try:
            r = self.c.post(f"/api/v1/cases/{case['id']}/jobs", headers=self.doctor, json={"model_name": "m-adm"})
            self.assertEqual((r.status_code, r.json()["detail"]), (409, "New AI jobs are paused by the administrator"))
            self.assertIn("jobs_paused", self.c.get(f"/api/v1/cases/{case['id']}", headers=self.doctor).json()["run_blockers"])
        finally:
            self.put(accept_jobs=True)
        r = self.c.post(f"/api/v1/cases/{case['id']}/jobs", headers=self.doctor, json={"model_name": "m-adm"})
        self.assertEqual(r.status_code, 202)

    def test_upload_limit_and_quota(self):
        pt = self.c.post("/api/v1/patients", headers=self.doctor, json={"code": "ADM-2"}).json()
        case = self.c.post(f"/api/v1/patients/{pt['id']}/cases", headers=self.doctor, json={}).json()
        url = f"/api/v1/cases/{case['id']}/volumes/dwi"
        self.assertEqual(self.put(max_upload_mb=1).status_code, 200)
        try:
            r = self.c.put(url, headers=self.doctor, files={"file": ("x.nii", b"\0" * (2**20 + 10))})
            self.assertEqual((r.status_code, r.json()["detail"]), (413, "File is larger than 1 MB"))
        finally:
            self.put(max_upload_mb=600)
        from app.db import SessionLocal
        from sqlalchemy import func, select

        from app.models import Volume
        with SessionLocal() as db:
            used = db.scalar(select(func.coalesce(func.sum(Volume.size_bytes), 0)))
        if used == 0:  # quota check needs some stored bytes; with none, a 1 GB quota is not reached
            self.assertEqual(self.put(storage_quota_gb=1).status_code, 200)
            r = self.c.put(url, headers=self.doctor, files={"file": ("x.nii", b"not nifti")})
            self.assertEqual(r.status_code, 400)  # reached the file check: the quota did not block
            self.put(storage_quota_gb=None)

    def test_overview_has_counts_only(self):
        pt = self.c.post("/api/v1/patients", headers=self.doctor, json={"code": "ADM-SECRET", "full_name": "Tên Bí Mật"}).json()
        self.c.post(f"/api/v1/patients/{pt['id']}/cases", headers=self.doctor, json={})
        r = self.c.get("/api/v1/admin/overview", headers=self.admin)
        self.assertEqual(r.status_code, 200)
        o = r.json()
        self.assertGreaterEqual(o["users"]["doctor"]["active"], 1)
        self.assertGreaterEqual(o["patients"], 1)
        self.assertGreaterEqual(o["cases"].get("draft", 0), 1)
        self.assertNotIn("ADM-SECRET", r.text)
        self.assertNotIn("Tên Bí Mật", r.text)
        self.assertEqual(self.c.get("/api/v1/admin/overview", headers=self.doctor).status_code, 403)

    def test_user_and_audit_filters(self):
        r = self.c.get("/api/v1/admin/users?q=adm.doc&role=doctor&active=true&limit=5", headers=self.admin)
        self.assertEqual(([u["username"] for u in r.json()], r.headers["X-Total-Count"]), (["adm.doc"], "1"))
        self.assertEqual(r.json()[0]["role"], "doctor")  # an enum on the server, a plain string on the wire
        self.assertEqual(self.c.get("/api/v1/admin/users?role=nurse", headers=self.admin).status_code, 422)
        self.assertEqual(self.c.get("/api/v1/admin/users?q=adm.doc&active=false", headers=self.admin).json(), [])

        r = self.c.get("/api/v1/admin/audit-events?actor=adm.doc&action=patient.&limit=50", headers=self.admin)
        self.assertEqual(r.status_code, 200)
        self.assertTrue(r.json())
        self.assertTrue(all(e["actor_username"] == "adm.doc" and e["action"].startswith("patient.") for e in r.json()))
        self.assertEqual(r.headers["X-Total-Count"], str(len(r.json())))
        self.assertEqual(self.c.get("/api/v1/admin/audit-events?date_to=2000-01-01", headers=self.admin).json(), [])
        self.assertIn("auth.login", self.c.get("/api/v1/admin/audit-actions", headers=self.admin).json())


if __name__ == "__main__":
    unittest.main()
