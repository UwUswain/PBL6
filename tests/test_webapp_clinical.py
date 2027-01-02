"""Phase-7 M2 doctor workflow: patients, cases, uploads (validation, grid check, lock), jobs, approval, isolation."""

import os
from pathlib import Path
import unittest
import uuid

from sqlalchemy import select

from tests.webapp_env import ADC, ADMIN_PASS, ADMIN_USER, DWI, FLAIR


class ClinicalFlowTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from fastapi.testclient import TestClient

        from app.main import app

        cls.TestClient = TestClient
        cls.app = app
        cls.ctx = TestClient(app)
        cls.ctx.__enter__()
        admin = cls._signin(ADMIN_USER, ADMIN_PASS, "Strong-New-Pass-42")
        cls.doc_a = cls._make_doctor(admin, "doc.a")
        cls.doc_b = cls._make_doctor(admin, "doc.b")
        cls.admin = admin

    @classmethod
    def tearDownClass(cls):
        cls.ctx.__exit__(None, None, None)

    @classmethod
    def _signin(cls, user, password, new_password):
        c = cls.TestClient(cls.app)
        # Try the changed password first: failed tries count toward the login rate limit.
        r = c.post("/api/v1/auth/login", json={"username": user, "password": new_password})
        if r.status_code != 200:
            r = c.post("/api/v1/auth/login", json={"username": user, "password": password})
        tok = r.json()["access_token"]
        if r.json()["user"]["must_change_password"]:
            tok = c.post("/api/v1/auth/change-password", headers={"Authorization": f"Bearer {tok}"},
                         json={"current_password": password, "new_password": new_password}).json()["access_token"]
        return {"Authorization": f"Bearer {tok}"}

    @classmethod
    def _make_doctor(cls, admin, username):
        c = cls.TestClient(cls.app)
        r = c.post("/api/v1/admin/users", headers=admin, json={"username": username, "display_name": username, "role": "doctor"})
        return cls._signin(username, r.json()["temporary_password"], "Doctor-Pass-123")

    def setUp(self):
        self.c = self.TestClient(self.app)

    def upload(self, case_id, modality, path, headers=None):
        with open(path, "rb") as f:
            return self.c.put(f"/api/v1/cases/{case_id}/volumes/{modality}", headers=headers or self.doc_a,
                              files={"file": (Path(path).name, f)})

    def new_case(self, code):
        pt = self.c.post("/api/v1/patients", headers=self.doc_a, json={"code": code, "birth_year": 1960, "sex": "F"})
        self.assertEqual(pt.status_code, 201, pt.text)
        case = self.c.post(f"/api/v1/patients/{pt.json()['id']}/cases", headers=self.doc_a, json={"study_date": "2026-11-20"})
        self.assertEqual(case.status_code, 201, case.text)
        return pt.json(), case.json()

    def add_model(self, name="m1", required=("dwi", "adc"), available=True):
        from app.db import SessionLocal
        from app.models import ModelEntry

        with SessionLocal() as db:
            db.merge(ModelEntry(name=name, label=name, modalities=list(required), required=list(required),
                                available=available, is_default=True))
            db.commit()

    def add_mask(self, case_id, version_no=1):
        """Stands in for the worker's output."""
        import uuid

        from app.db import SessionLocal
        from app.models import Case, MaskVersion
        from app.storage import case_dir

        with SessionLocal() as db:
            path = case_dir(uuid.UUID(case_id)) / "masks" / f"v{version_no}.nii.gz"
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(b"\x1f\x8b fake")
            m = MaskVersion(case_id=uuid.UUID(case_id), version_no=version_no, source="ai", model_name="m1",
                            created_by=db.get(Case, uuid.UUID(case_id)).owner_id, path=str(path), stats={"volume_ml": 1.0})
            db.add(m)
            db.get(Case, uuid.UUID(case_id)).status = "awaiting_review"
            db.commit()
            return str(m.id)

    def test_patient_isolation_and_roles(self):
        pt, case = self.new_case("PT-ISO")
        self.assertEqual(self.c.post("/api/v1/patients", headers=self.doc_a, json={"code": "PT-ISO"}).status_code, 409)
        self.assertEqual(self.c.post("/api/v1/patients", headers=self.doc_a, json={"code": "bad code!"}).status_code, 422)
        # Another doctor sees nothing and gets 404 (not 403), so existence is not revealed.
        self.assertNotIn("PT-ISO", [p["code"] for p in self.c.get("/api/v1/patients", headers=self.doc_b).json()])
        self.assertEqual(self.c.get(f"/api/v1/cases/{case['id']}", headers=self.doc_b).status_code, 404)
        self.assertEqual(self.c.get(f"/api/v1/patients/{pt['id']}", headers=self.doc_b).status_code, 404)
        self.assertEqual(self.c.get(f"/api/v1/patients/{pt['id']}", headers=self.doc_a).json()["case_count"], 1)
        self.assertEqual(self.upload(case["id"], "dwi", DWI, headers=self.doc_b).status_code, 404)
        self.assertEqual(self.c.get("/api/v1/patients", headers=self.admin).status_code, 403)  # admin: no clinical data
        mine = self.c.get("/api/v1/patients?q=ISO", headers=self.doc_a).json()
        self.assertEqual((mine[0]["code"], mine[0]["case_count"]), ("PT-ISO", 1))

    def test_server_issues_patient_codes(self):
        from unittest import mock

        from app.patient_code import display, normalize
        import app.routers.clinical as clinical

        r = self.c.post("/api/v1/patients", headers=self.doc_a, json={"full_name": "MÃ£ Tá»± Cáº¥p"})
        self.assertEqual(r.status_code, 201, r.text)
        pid, code = r.json()["id"], r.json()["code"]
        self.assertEqual(normalize(code), code)  # 9 digits, valid check digit
        for typed in (code, display(code), "-".join(display(code).split()), display(code)[:7]):
            found = [p["id"] for p in self.c.get("/api/v1/patients", headers=self.doc_a, params={"q": typed}).json()]
            self.assertIn(pid, found, typed)
        acc = self.c.post(f"/api/v1/patients/{pid}/account", headers=self.doc_a).json()
        self.assertEqual(acc["username"], f"bn-{code}")

        # Older clients still send a code: kept as typed, a taken one is refused with its code.
        r = self.c.post("/api/v1/patients", headers=self.doc_a, json={"code": "OLD-77"})
        self.assertEqual((r.status_code, r.json()["code"]), (201, "OLD-77"))
        r = self.c.post("/api/v1/patients", headers=self.doc_a, json={"code": "OLD-77"})
        self.assertEqual((r.status_code, r.json()["code"]), (409, "patient_code_exists"))
        # An old all-digit code without a check digit is still found exactly, spaced or not.
        self.assertIsNone(normalize("123456789"))
        old = self.c.post("/api/v1/patients", headers=self.doc_a, json={"code": "123456789"}).json()["id"]
        self.assertIn(old, [p["id"] for p in self.c.get("/api/v1/patients?q=123 456 789", headers=self.doc_a).json()])
        self.assertEqual(self.c.get("/api/v1/patients?q=OLD-77", headers=self.doc_a).json()[0]["code"], "OLD-77")

        # A generated code that is taken is drawn again; five clashes in a row stop with an error.
        with mock.patch.object(clinical, "new_code", side_effect=[code, "100000009"]):
            r = self.c.post("/api/v1/patients", headers=self.doc_a, json={})
        self.assertEqual((r.status_code, r.json()["code"]), (201, "100000009"))
        with mock.patch.object(clinical, "new_code", return_value=code), self.assertRaises(RuntimeError):
            self.c.post("/api/v1/patients", headers=self.doc_a, json={})

    def test_only_a_patient_code_clash_is_retried(self):
        from types import SimpleNamespace

        from sqlalchemy.exc import IntegrityError

        from app.routers.clinical import _code_clash

        err = lambda orig: IntegrityError("INSERT", {}, orig)  # noqa: E731
        self.assertTrue(_code_clash(err(Exception("UNIQUE constraint failed: patients.code"))))  # SQLite
        self.assertFalse(_code_clash(err(Exception("UNIQUE constraint failed: patients.user_id"))))
        pg = lambda name: SimpleNamespace(diag=SimpleNamespace(constraint_name=name))  # noqa: E731  psycopg's error
        self.assertTrue(_code_clash(err(pg("patients_code_key"))))
        self.assertFalse(_code_clash(err(pg("patients_user_id_key"))))

    def test_patient_profile_edit_delete_restore(self):
        r = self.c.post("/api/v1/patients", headers=self.doc_a, json={
            "code": "PT-PROF", "full_name": "Nguyễn Văn An", "date_of_birth": "1958-03-04", "sex": "M",
            "phone": "0905 123 456", "address": "Đà Nẵng"})
        self.assertEqual(r.status_code, 201, r.text)
        pid = r.json()["id"]
        self.assertEqual(r.json()["birth_year"], 1958)  # follows the birth date
        for bad in ({"phone": "abc"}, {"email": "no-at"}, {"date_of_birth": "2999-01-01"}):
            self.assertEqual(self.c.patch(f"/api/v1/patients/{pid}", headers=self.doc_a, json=bad).status_code, 422, bad)
        r = self.c.patch(f"/api/v1/patients/{pid}", headers=self.doc_a, json={"emergency_name": "Con gái", "emergency_phone": "0912000111"})
        self.assertEqual((r.status_code, r.json()["emergency_name"], r.json()["full_name"]), (200, "Con gái", "Nguyễn Văn An"))
        self.assertEqual([p["code"] for p in self.c.get("/api/v1/patients?q=Văn An", headers=self.doc_a).json()], ["PT-PROF"])
        self.assertEqual([p["code"] for p in self.c.get("/api/v1/patients?q=0905", headers=self.doc_a).json()], ["PT-PROF"])

        case = self.c.post(f"/api/v1/patients/{pid}/cases", headers=self.doc_a, json={}).json()
        self.assertEqual(self.c.post(f"/api/v1/patients/{pid}/delete", headers=self.doc_a, json={"reason": ""}).status_code, 422)
        self.assertEqual(self.c.post(f"/api/v1/patients/{pid}/delete", headers=self.doc_b, json={"reason": "trùng"}).status_code, 404)
        r = self.c.post(f"/api/v1/patients/{pid}/delete", headers=self.doc_a, json={"reason": "Hồ sơ trùng"})
        self.assertEqual(r.json()["delete_reason"], "Hồ sơ trùng")
        # Hidden everywhere: list, detail, its cases; listed under deleted.
        self.assertNotIn(pid, [p["id"] for p in self.c.get("/api/v1/patients", headers=self.doc_a).json()])
        self.assertEqual(self.c.get(f"/api/v1/patients/{pid}", headers=self.doc_a).status_code, 404)
        self.assertEqual(self.c.get(f"/api/v1/cases/{case['id']}", headers=self.doc_a).status_code, 404)
        self.assertNotIn(case["id"], [c["id"] for c in self.c.get("/api/v1/cases", headers=self.doc_a).json()])
        self.assertIn(pid, [p["id"] for p in self.c.get("/api/v1/patients?deleted=true", headers=self.doc_a).json()])
        self.assertEqual(self.c.post(f"/api/v1/patients/{pid}/restore", headers=self.doc_b).status_code, 404)
        self.assertEqual(self.c.post(f"/api/v1/patients/{pid}/restore", headers=self.doc_a).status_code, 200)
        self.assertEqual(self.c.get(f"/api/v1/cases/{case['id']}", headers=self.doc_a).status_code, 200)
        events = self.c.get("/api/v1/admin/audit-events", headers=self.admin).json()
        upd = next(e for e in events if e["action"] == "patient.update" and e["resource_id"] == pid)
        self.assertEqual(upd["detail"], {"fields": ["emergency_name", "emergency_phone"]})  # names only, no values

    def test_uploads_validation_grid_check_and_lock(self):
        _, case = self.new_case("PT-UP")
        cid = case["id"]
        r = self.c.put(f"/api/v1/cases/{cid}/volumes/dwi", headers=self.doc_a, files={"file": ("x.txt", b"hello")})
        self.assertEqual(r.status_code, 400)
        r = self.c.put(f"/api/v1/cases/{cid}/volumes/dwi", headers=self.doc_a, files={"file": ("x.nii", b"not nifti")})
        self.assertEqual(r.status_code, 400)
        r = self.upload(cid, "dwi", DWI)
        self.assertEqual((r.status_code, r.json()["status"]), (200, "draft"), r.text)
        # FLAIR uploaded as ADC: different grid -> refused, DWI untouched.
        r = self.upload(cid, "adc", FLAIR)
        self.assertEqual(r.status_code, 400)
        self.assertIn("same grid", r.json()["detail"])
        r = self.upload(cid, "adc", ADC)
        self.assertEqual((r.status_code, r.json()["status"]), (200, "ready"))
        self.assertEqual(sorted(v["modality"] for v in r.json()["volumes"]), ["adc", "dwi"])
        self.assertEqual(self.c.get(f"/api/v1/cases/{cid}/volumes/dwi/file", headers=self.doc_a).status_code, 200)
        self.add_mask(cid)
        r = self.upload(cid, "flair", FLAIR)
        self.assertEqual(r.status_code, 409)  # locked after the AI ran

    def test_jobs_and_approval(self):
        _, case = self.new_case("PT-JOB")
        cid = case["id"]
        self.add_model("unavailable", available=False)
        self.assertEqual(self.c.post(f"/api/v1/cases/{cid}/jobs", headers=self.doc_a, json={"model_name": "m1"}).status_code, 400)
        self.add_model("m1")
        self.assertIn("Upload first", self.c.post(f"/api/v1/cases/{cid}/jobs", headers=self.doc_a,
                                                    json={"model_name": "m1"}).json()["detail"])
        self.upload(cid, "dwi", DWI)
        self.upload(cid, "adc", ADC)
        self.assertEqual(self.c.post(f"/api/v1/cases/{cid}/jobs", headers=self.doc_a, json={"model_name": "unavailable"}).status_code, 400)
        job = self.c.post(f"/api/v1/cases/{cid}/jobs", headers=self.doc_a, json={"model_name": "m1"})
        self.assertEqual((job.status_code, job.json()["state"]), (202, "queued"))
        self.assertEqual(self.c.post(f"/api/v1/cases/{cid}/jobs", headers=self.doc_a, json={"model_name": "m1"}).status_code, 409)
        self.assertEqual(self.c.get(f"/api/v1/jobs/{job.json()['id']}", headers=self.doc_b).status_code, 404)
        r = self.c.post(f"/api/v1/jobs/{job.json()['id']}/cancel", headers=self.doc_a)
        self.assertEqual(r.json()["state"], "cancelled")
        self.assertEqual(self.c.get(f"/api/v1/cases/{cid}", headers=self.doc_a).json()["status"], "ready")

        mask_id = self.add_mask(cid)
        _, other = self.new_case("PT-OTHER")
        other_mask = self.add_mask(other["id"])
        self.assertEqual(self.c.post(f"/api/v1/cases/{cid}/approve", headers=self.doc_a,
                                     json={"mask_version_id": other_mask}).status_code, 400)
        r = self.c.post(f"/api/v1/cases/{cid}/approve", headers=self.doc_a,
                        json={"mask_version_id": mask_id, "patient_note": "Tái khám sau 1 tuần", "show_functions": False})
        self.assertEqual((r.status_code, r.json()["status"]), (200, "approved"), r.text)
        self.assertEqual(r.json()["approval"]["patient_note"], "Tái khám sau 1 tuần")
        self.assertEqual(r.json()["approval"]["approved_by_name"], "doc.a")
        # The report names whoever approved, not whoever opens the study: give the approval to doc.b in the DB.
        from app.db import SessionLocal
        from app.models import Approval, User
        with SessionLocal() as db:
            a = db.get(Approval, uuid.UUID(r.json()["approval"]["id"]))
            a.approved_by = db.scalar(select(User.id).where(User.username == "doc.b"))
            db.commit()
        self.assertEqual(self.c.get(f"/api/v1/cases/{cid}", headers=self.doc_a).json()["approval"]["approved_by_name"], "doc.b")
        self.assertEqual(self.c.post(f"/api/v1/cases/{cid}/jobs", headers=self.doc_a, json={"model_name": "m1"}).status_code, 409)
        self.assertEqual(self.c.get(f"/api/v1/masks/{mask_id}/file", headers=self.doc_a).status_code, 200)
        self.assertEqual(self.c.get(f"/api/v1/masks/{mask_id}/file", headers=self.doc_b).status_code, 404)
        r = self.c.post(f"/api/v1/cases/{cid}/unapprove", headers=self.doc_a)
        self.assertEqual((r.json()["status"], r.json()["approval"]), ("awaiting_review", None))
        queue = self.c.get("/api/v1/cases?status=awaiting_review", headers=self.doc_a).json()
        self.assertIn(cid, [c["id"] for c in queue])

    def test_region_map_only_for_the_owner(self):
        from app.storage import case_dir

        _, case = self.new_case("PT-REGIONS")
        url = f"/api/v1/cases/{case['id']}/regions/file"
        self.assertEqual(self.c.get(url, headers=self.doc_a).status_code, 404)  # no AI run yet: no map
        path = case_dir(uuid.UUID(case["id"])) / "regions.nii.gz"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(b"\x1f\x8b stands in for the worker's map")
        r = self.c.get(url, headers=self.doc_a)
        self.assertEqual((r.status_code, r.content), (200, path.read_bytes()))
        self.assertEqual(self.c.get(url, headers=self.doc_b).status_code, 404)  # another doctor's study
        self.assertEqual(self.c.get(url, headers=self.admin).status_code, 403)  # admins never see studies
        self.assertEqual(self.c.get(url).status_code, 401)
        self.assertEqual(self.c.get(f"/api/v1/cases/{uuid.uuid4()}/regions/file", headers=self.doc_a).status_code, 404)
        self.assertEqual(self.c.post(f"/api/v1/cases/{case['id']}/delete", headers=self.doc_a, json={"reason": "test"}).status_code, 200)
        self.assertEqual(self.c.get(url, headers=self.doc_a).status_code, 404)  # deleted study

    def test_region_codes_match_the_viewer(self):
        # The viewer decodes the worker's region map itself, so both must list the regions in the same order.
        import re

        root = Path(__file__).resolve().parents[1]
        py = re.search(r"^REGIONS = \[(.*)\]$", (root / "web" / "regions.py").read_text(encoding="utf-8"), re.M).group(1)
        ts = re.search(r"^export const REGION_CODES = \[(.*)\]$", (root / "webapp/frontend/src/lib/atlas.ts").read_text(encoding="utf-8"), re.M).group(1)
        self.assertEqual(re.findall(r"\w+", ts), re.findall(r"\w+", py))

    def test_case_idempotent_create_edit_delete_restore(self):
        pt, _ = self.new_case("PT-CASE")
        url = f"/api/v1/patients/{pt['id']}/cases"
        # Same key twice (double click, retry after a lost reply) -> one case.
        key = {**self.doc_a, "Idempotency-Key": "k-PT-CASE-1"}
        first = self.c.post(url, headers=key, json={"notes": "lần 1"})
        again = self.c.post(url, headers=key, json={"notes": "lần 1"})
        self.assertEqual((first.status_code, again.json()["id"]), (201, first.json()["id"]))
        self.assertEqual(len(self.c.get(url, headers=self.doc_a).json()), 2)  # new_case's + this one
        _, other = self.new_case("PT-CASE-2")
        self.assertEqual(self.c.post(f"/api/v1/patients/{other['patient_id']}/cases", headers=key, json={}).status_code, 409)
        # Keys are per doctor: doc_b's identical key is unrelated.
        pt_b = self.c.post("/api/v1/patients", headers=self.doc_b, json={"code": "PT-CASE-B"}).json()
        r = self.c.post(f"/api/v1/patients/{pt_b['id']}/cases", headers={**self.doc_b, "Idempotency-Key": "k-PT-CASE-1"}, json={})
        self.assertEqual(r.status_code, 201)
        self.assertEqual(self.c.post(url, headers=self.doc_a, json={"study_date": "2999-01-01"}).status_code, 422)

        cid = first.json()["id"]
        r = self.c.patch(f"/api/v1/cases/{cid}", headers=self.doc_a, json={"study_date": "2026-12-01"})
        self.assertEqual((r.status_code, r.json()["study_date"][:10], r.json()["notes"]), (200, "2026-12-01", "lần 1"))
        self.assertEqual(self.c.patch(f"/api/v1/cases/{cid}", headers=self.doc_b, json={"notes": "x"}).status_code, 404)

        # Delete: reason required, hidden from lists, listed under deleted, restorable.
        self.assertEqual(self.c.post(f"/api/v1/cases/{cid}/delete", headers=self.doc_a, json={"reason": "x"}).status_code, 422)
        r = self.c.post(f"/api/v1/cases/{cid}/delete", headers=self.doc_a, json={"reason": "Tạo nhầm"})
        self.assertEqual((r.status_code, r.json()["delete_reason"]), (200, "Tạo nhầm"))
        self.assertEqual(self.c.get(f"/api/v1/cases/{cid}", headers=self.doc_a).status_code, 404)
        self.assertNotIn(cid, [c["id"] for c in self.c.get(url, headers=self.doc_a).json()])
        self.assertEqual([c["id"] for c in self.c.get(url + "?deleted=true", headers=self.doc_a).json()], [cid])
        self.assertEqual(self.c.get(f"/api/v1/patients/{pt['id']}", headers=self.doc_a).json()["case_count"], 1)
        self.assertEqual(self.c.post(f"/api/v1/cases/{cid}/restore", headers=self.doc_b).status_code, 404)
        self.assertEqual(self.c.post(f"/api/v1/cases/{cid}/restore", headers=self.doc_a).status_code, 200)
        self.assertEqual(self.c.post(f"/api/v1/cases/{cid}/restore", headers=self.doc_a).status_code, 404)  # not deleted now
        actions = {e["action"] for e in self.c.get("/api/v1/admin/audit-events", headers=self.admin).json()
                   if e["resource_id"] == cid}
        self.assertTrue({"case.create", "case.update", "case.delete", "case.restore"} <= actions, actions)

    def test_dates_follow_vietnam_time(self):
        """The server runs in UTC: at 23:30 UTC it is already 06:30 the next day in Vietnam (R1)."""
        from datetime import datetime, timezone
        from unittest import mock

        server_clock = datetime(2026, 12, 20, 23, 30, tzinfo=timezone.utc)
        with mock.patch("app.routers.clinical._utcnow", return_value=server_clock):
            pt = self.c.post("/api/v1/patients", headers=self.doc_a, json={"code": "PT-VNDATE", "date_of_birth": "2026-12-21"})
            self.assertEqual(pt.status_code, 201, pt.text)  # born "today" in Vietnam
            self.assertEqual(self.c.post("/api/v1/patients", headers=self.doc_a,
                                         json={"code": "PT-VNDATE-2", "date_of_birth": "2026-12-22"}).status_code, 422)
            url = f"/api/v1/patients/{pt.json()['id']}/cases"
            r = self.c.post(url, headers=self.doc_a, json={"study_date": "2026-12-21"})
            self.assertEqual(r.status_code, 201, r.text)  # scanned "today" in Vietnam
            self.assertEqual(self.c.post(url, headers=self.doc_a, json={"study_date": "2026-12-22"}).status_code, 422)
            self.assertEqual(self.c.patch(f"/api/v1/cases/{r.json()['id']}", headers=self.doc_a,
                                          json={"study_date": "2026-12-22"}).status_code, 422)

    def test_birth_date_bounds(self):
        """From 1900-01-01 up to today in Vietnam; only dates that exist. The day turns at 17:00 UTC."""
        from datetime import datetime, timezone
        from unittest import mock

        def post(code, dob):
            return self.c.post("/api/v1/patients", headers=self.doc_a, json={"code": code, "date_of_birth": dob})
        r = post("PT-DOB-1900", "1900-01-01")
        self.assertEqual((r.status_code, r.json()["birth_year"]), (201, 1900), r.text)
        self.assertEqual(post("PT-DOB-LEAP", "2000-02-29").status_code, 201)  # 2000 is a leap year
        for dob in ("1899-12-31", "1321-05-05", "1900-02-29", "2023-02-29", "2024-02-31", "2024-04-31", "2024-13-01", ""):
            self.assertEqual(post("PT-DOB-BAD", dob).status_code, 422, dob)  # 1900 is not a leap year
        pid = r.json()["id"]
        self.assertEqual(self.c.patch(f"/api/v1/patients/{pid}", headers=self.doc_a, json={"date_of_birth": "1899-12-31"}).status_code, 422)
        self.assertEqual(self.c.get(f"/api/v1/patients/{pid}", headers=self.doc_a).json()["date_of_birth"], "1900-01-01")  # kept
        for clock, today, tomorrow in ((datetime(2026, 12, 31, 16, 59, 59, tzinfo=timezone.utc), "2026-12-31", "2027-01-01"),
                                       (datetime(2026, 12, 31, 17, 0, 0, tzinfo=timezone.utc), "2027-01-01", "2027-01-02")):
            with mock.patch("app.routers.clinical._utcnow", return_value=clock):
                self.assertEqual(post(f"PT-DOB-{today}", today).status_code, 201, clock)
                self.assertEqual(post("PT-DOB-FUT", tomorrow).status_code, 422, clock)

    def test_run_blockers_and_delete_guards(self):
        self.add_model("m1")
        pt, case = self.new_case("PT-BLOCK")
        cid = case["id"]
        self.assertEqual(case["run_blockers"], ["missing:DWI", "missing:ADC"])
        self.upload(cid, "dwi", DWI)
        listed = self.c.get(f"/api/v1/patients/{pt['id']}/cases", headers=self.doc_a).json()
        self.assertEqual(listed[0]["run_blockers"], ["missing:ADC"])
        self.upload(cid, "adc", ADC)
        self.assertEqual(self.c.get(f"/api/v1/cases/{cid}", headers=self.doc_a).json()["run_blockers"], [])
        job = self.c.post(f"/api/v1/cases/{cid}/jobs", headers=self.doc_a, json={"model_name": "m1"}).json()
        self.assertEqual(self.c.get(f"/api/v1/cases/{cid}", headers=self.doc_a).json()["run_blockers"], ["job_active"])
        # A queued job and an approval each block deletion.
        self.assertEqual(self.c.post(f"/api/v1/cases/{cid}/delete", headers=self.doc_a, json={"reason": "thử"}).status_code, 409)
        self.c.post(f"/api/v1/jobs/{job['id']}/cancel", headers=self.doc_a)
        mask = self.add_mask(cid)
        self.c.post(f"/api/v1/cases/{cid}/approve", headers=self.doc_a, json={"mask_version_id": mask})
        self.assertEqual(self.c.get(f"/api/v1/cases/{cid}", headers=self.doc_a).json()["run_blockers"], ["approved"])
        r = self.c.post(f"/api/v1/cases/{cid}/delete", headers=self.doc_a, json={"reason": "thử"})
        self.assertEqual((r.status_code, r.json()["detail"]), (409, "Withdraw the approval before deleting"))
        r = self.c.patch(f"/api/v1/cases/{cid}", headers=self.doc_a, json={"notes": "sửa sau duyệt"})
        self.assertEqual(r.status_code, 200)  # the note may still be corrected; the study date waits for unapprove (R2)

    def test_run_blockers_follow_an_available_model(self):
        """The study page lets the doctor pick any model the worker can run, so the lists must not say "no model"
        just because the default one has no weights on this machine."""
        from app.db import SessionLocal
        from app.models import ModelEntry

        with SessionLocal() as db:
            before = {m.name: (m.available, m.is_default) for m in db.query(ModelEntry)}
            for m in db.query(ModelEntry):
                m.available, m.is_default = False, False
            db.add(ModelEntry(name="zz_default", label="d", modalities=["dwi", "adc"], required=["dwi", "adc"], available=False, is_default=True))
            db.add(ModelEntry(name="zz_dwi_only", label="o", modalities=["dwi"], required=["dwi"], available=True, is_default=False))
            db.add(ModelEntry(name="zz_aaa_flair", label="f", modalities=["dwi", "adc", "flair"], required=["dwi", "adc", "flair"],
                              available=True, is_default=False))  # first by name, but needs more uploads
            db.commit()
        try:
            pt, case = self.new_case("PT-MODEL")
            self.assertEqual(case["run_blockers"], ["missing:DWI"])  # the runnable model that needs the fewest uploads
            with SessionLocal() as db:
                db.get(ModelEntry, "zz_dwi_only").available = False
                db.get(ModelEntry, "zz_aaa_flair").available = False
                db.commit()
            got = self.c.get(f"/api/v1/cases/{case['id']}", headers=self.doc_a).json()["run_blockers"]
            self.assertIn("no_model", got)  # nothing the worker can run
        finally:
            with SessionLocal() as db:
                for name in ("zz_default", "zz_dwi_only", "zz_aaa_flair"):
                    db.delete(db.get(ModelEntry, name))
                db.commit()
                for m in db.query(ModelEntry):
                    m.available, m.is_default = before[m.name]
                db.commit()

    def test_paging_search_and_status_counts(self):
        doc = self._make_doctor(self.admin, "doc.page")  # a fresh doctor: counts and totals are exact
        ids = []
        for i in range(5):
            pt = self.c.post("/api/v1/patients", headers=doc, json={"code": f"PG-{i}", "full_name": f"Trang {i}"}).json()
            ids.append(pt["id"])
            self.c.post(f"/api/v1/patients/{pt['id']}/cases", headers=doc, json={})
        # Pages: 2 + 2 + 1, no overlap, total in the header; no limit = the first 100 (here all 5).
        seen = []
        for offset in (0, 2, 4):
            r = self.c.get(f"/api/v1/patients?limit=2&offset={offset}", headers=doc)
            self.assertEqual(r.headers["X-Total-Count"], "5")
            seen += [p["id"] for p in r.json()]
        self.assertEqual(sorted(seen), sorted(ids))
        self.assertEqual(len(self.c.get("/api/v1/patients", headers=doc).json()), 5)
        r = self.c.get("/api/v1/patients?q=Trang 3&limit=2", headers=doc)
        self.assertEqual((r.headers["X-Total-Count"], r.json()[0]["code"]), ("1", "PG-3"))
        self.assertEqual(self.c.get("/api/v1/patients?limit=0", headers=doc).status_code, 422)
        self.assertEqual(self.c.get("/api/v1/patients?limit=101", headers=doc).status_code, 422)

        # Past 100 rows a call without limit gets one page, never the whole table; the header still says how many.
        from app.db import SessionLocal
        from app.models import Patient
        many = self._make_doctor(self.admin, "doc.many")
        owner = self.c.get("/api/v1/auth/me", headers=many).json()["id"]
        with SessionLocal() as db:
            db.add_all(Patient(owner_id=uuid.UUID(owner), code=f"MANY-{i:03}") for i in range(101))
            db.commit()
        r = self.c.get("/api/v1/patients", headers=many)
        self.assertEqual((len(r.json()), r.headers["X-Total-Count"]), (100, "101"))
        rest = self.c.get("/api/v1/patients?limit=100&offset=100", headers=many).json()
        self.assertEqual(len({p["id"] for p in r.json() + rest}), 101)

        # Cases: search by patient name, several statuses at once, counts per status.
        r = self.c.get("/api/v1/cases?q=Trang 1", headers=doc)
        self.assertEqual(([c["patient_code"] for c in r.json()], r.headers["X-Total-Count"]), (["PG-1"], "1"))
        r = self.c.get("/api/v1/cases?limit=2", headers=doc)
        self.assertEqual((len(r.json()), r.headers["X-Total-Count"]), (2, "5"))
        self.assertEqual(self.c.get("/api/v1/cases/counts", headers=doc).json(), {"draft": 5})
        self.c.post(f"/api/v1/patients/{ids[0]}/delete", headers=doc, json={"reason": "thử đếm"})
        self.assertEqual(self.c.get("/api/v1/cases/counts", headers=doc).json(), {"draft": 4})  # deleted patient's cases drop out
        self.assertEqual(len(self.c.get("/api/v1/cases?status=draft,ready", headers=doc).json()), 4)
        self.assertEqual(self.c.get("/api/v1/cases?status=ready", headers=doc).json(), [])
        # Another doctor's counts cover only their own cases.
        from collections import Counter
        b_cases = self.c.get("/api/v1/cases", headers=self.doc_b).json()
        self.assertEqual(self.c.get("/api/v1/cases/counts", headers=self.doc_b).json(), dict(Counter(c["status"] for c in b_cases)))

    def test_admin_monitor(self):
        import sys
        import uuid
        from datetime import datetime, timedelta, timezone

        from app.db import SessionLocal
        from app.models import Job, User

        _, case = self.new_case("PT-MON")
        self.add_model("mon1")
        t0 = datetime.now(timezone.utc)
        with SessionLocal() as db:
            doc = db.query(User).filter_by(username="doc.a").one()
            db.add(Job(case_id=uuid.UUID(case["id"]), model_name="mon1", state="succeeded", created_by=doc.id,
                       worker_id="gpu-test", started_at=t0, finished_at=t0 + timedelta(seconds=12)))
            db.commit()
        self.assertEqual(self.c.get("/api/v1/admin/monitor", headers=self.doc_a).status_code, 403)
        r = self.c.get("/api/v1/admin/monitor", headers=self.admin)
        self.assertEqual(r.status_code, 200, r.text)
        m = next(x for x in r.json()["models"] if x["name"] == "mon1")
        self.assertEqual((m["runs"], m["succeeded"], m["avg_seconds"]), (1, 1, 12.0))
        self.assertIn("gpu-test", [w["worker_id"] for w in r.json()["workers"]])
        # Times carry their zone even on SQLite, or the browser shows them hours off.
        self.assertRegex(self.c.get(f"/api/v1/cases/{case['id']}", headers=self.doc_a).json()["jobs"][0]["created_at"], r"(Z|\+00:00)$")

        # A running job whose lease ran out shows as stale, and the worker's idle sweep marks it failed.
        with SessionLocal() as db:
            stuck = Job(case_id=uuid.UUID(case["id"]), model_name="mon1", state="running", created_by=doc.id,
                        started_at=t0 - timedelta(hours=1), lease_expires_at=t0 - timedelta(minutes=1))
            db.add(stuck)
            db.commit()
            stuck_id = stuck.id
        self.assertGreaterEqual(self.c.get("/api/v1/admin/monitor", headers=self.admin).json()["stale"], 1)
        root = Path(__file__).resolve().parent.parent
        os.environ.setdefault("APP_ROOT", str(root))
        sys.path.insert(0, str(root / "webapp" / "worker"))
        import worker

        worker.fail_stale_jobs()
        with SessionLocal() as db:
            self.assertEqual(db.get(Job, stuck_id).state, "failed")

    def test_doctor_edit_becomes_new_version_and_worker_recomputes(self):
        import io
        import sys
        import uuid

        import nibabel as nib
        import numpy as np

        _, case = self.new_case("PT-EDIT")
        cid = case["id"]
        self.upload(cid, "dwi", DWI)
        self.upload(cid, "adc", ADC)
        dwi = nib.load(DWI)

        def nifti(data, affine):
            buf = io.BytesIO()
            img = nib.Nifti1Image(data, affine)
            buf.write(img.to_bytes())
            return buf.getvalue()

        edit = np.zeros(dwi.shape[:3], np.uint8)
        edit[40:45, 40:45, 30:35] = 1  # a 5x5x5 block
        post = lambda body, h=None: self.c.post(f"/api/v1/cases/{cid}/masks", headers=h or self.doc_a,
                                                files={"file": ("edited.nii", body)}, data={"note": "trimmed"})
        self.assertEqual(post(nifti(edit, dwi.affine)).status_code, 409)  # no AI mask yet
        self.add_mask(cid)
        self.assertEqual(post(nifti(edit[:-1], dwi.affine)).status_code, 400)  # wrong grid
        self.assertEqual(post(nifti(edit, dwi.affine), self.doc_b).status_code, 404)
        r = post(nifti(edit, dwi.affine))
        self.assertEqual(r.status_code, 201, r.text)
        self.assertEqual((r.json()["version_no"], r.json()["source"], r.json()["stats"]), (2, "doctor", {"pending": True}))
        detail = self.c.get(f"/api/v1/cases/{cid}", headers=self.doc_a).json()
        job = next(j for j in detail["jobs"] if j["state"] == "queued")
        self.assertEqual((job["kind"], job["model_name"]), ("recompute", "v2"))  # the page tells it apart from an AI run
        self.assertEqual(post(nifti(edit, dwi.affine)).status_code, 409)  # recompute still queued
        # A version whose numbers are not computed yet cannot be approved.
        from app.db import SessionLocal
        from app.models import Job

        with SessionLocal() as db:  # simulate the recompute job failing
            db.get(Job, uuid.UUID(job["id"])).state = "failed"
            db.commit()
        r = self.c.post(f"/api/v1/cases/{cid}/approve", headers=self.doc_a, json={"mask_version_id": r.json()["id"]})
        self.assertEqual(r.status_code, 409)
        self.assertIn("not computed", r.json()["detail"])

        # Run the worker's recompute directly (same code path as in Docker).
        root = Path(__file__).resolve().parent.parent
        os.environ.setdefault("APP_ROOT", str(root))
        sys.path.insert(0, str(root / "webapp" / "worker"))
        import worker

        worker.DATA_DIR = Path(os.environ["DATA_DIR"])
        worker.recompute(uuid.UUID(job["id"]))
        m = self.c.get(f"/api/v1/cases/{cid}", headers=self.doc_a).json()["masks"][0]
        zooms = dwi.header.get_zooms()[:3]
        self.assertAlmostEqual(m["stats"]["volume_ml"], 125 * float(np.prod(zooms)) / 1000, places=4)
        self.assertEqual((m["stats"]["lesion_count"], m["note"]), (1, "trimmed"))


if __name__ == "__main__":
    unittest.main()
