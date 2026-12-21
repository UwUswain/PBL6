"""Phase-7 M3 patient portal: accounts issued by the doctor, approved-only visibility, isolation."""

from pathlib import Path
import unittest
import uuid

from tests.webapp_env import ADC, ADMIN_PASS, ADMIN_USER, DWI


class PatientPortalTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from fastapi.testclient import TestClient

        from app.main import app

        cls.TestClient, cls.app = TestClient, app
        cls.ctx = TestClient(app)
        cls.ctx.__enter__()
        admin = cls.signin(ADMIN_USER, ADMIN_PASS, "Strong-New-Pass-42")
        cls.doc = cls.make_user(admin, "portal.doc", "doctor")
        cls.other_doc = cls.make_user(admin, "portal.doc2", "doctor")

    @classmethod
    def tearDownClass(cls):
        cls.ctx.__exit__(None, None, None)

    @classmethod
    def signin(cls, user, password, new_password):
        c = cls.TestClient(cls.app)
        # Temporary password first: new accounts then add no failed login to the per-IP limit shared by all test modules.
        r = c.post("/api/v1/auth/login", json={"username": user, "password": password})
        if r.status_code != 200:
            r = c.post("/api/v1/auth/login", json={"username": user, "password": new_password})
        assert r.status_code == 200, r.text
        tok = r.json()["access_token"]
        if r.json()["user"]["must_change_password"]:
            tok = c.post("/api/v1/auth/change-password", headers={"Authorization": f"Bearer {tok}"},
                         json={"current_password": password, "new_password": new_password}).json()["access_token"]
        return {"Authorization": f"Bearer {tok}"}

    @classmethod
    def make_user(cls, admin, username, role):
        r = cls.TestClient(cls.app).post("/api/v1/admin/users", headers=admin,
                                         json={"username": username, "display_name": username, "role": role})
        return cls.signin(username, r.json()["temporary_password"], "Portal-Pass-123")

    def setUp(self):
        self.c = self.TestClient(self.app)

    def study_with_ai_mask(self, code):
        """Patient + study with DWI/ADC and one AI mask version (stands in for the worker)."""
        from app.db import SessionLocal
        from app.models import Case, MaskVersion
        from app.storage import case_dir

        pt = self.c.post("/api/v1/patients", headers=self.doc, json={"code": code}).json()
        case = self.c.post(f"/api/v1/patients/{pt['id']}/cases", headers=self.doc, json={}).json()
        for m, path in (("dwi", DWI), ("adc", ADC)):
            with open(path, "rb") as f:
                self.c.put(f"/api/v1/cases/{case['id']}/volumes/{m}", headers=self.doc, files={"file": (Path(path).name, f)})
        with SessionLocal() as db:
            path = case_dir(uuid.UUID(case["id"])) / "masks" / "v1.nii.gz"
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(b"\x1f\x8b fake")
            m = MaskVersion(case_id=uuid.UUID(case["id"]), version_no=1, source="ai", model_name="m1",
                            created_by=db.get(Case, uuid.UUID(case["id"])).owner_id, path=str(path),
                            stats={"volume_ml": 4.6, "lesion_count": 2, "hemisphere": "right", "regions": [],
                                   "atlas_fit": 0.9, "midline_x": 1.0, "shape": [1, 2, 3]})
            db.add(m)
            db.get(Case, uuid.UUID(case["id"])).status = "awaiting_review"
            db.commit()
            return pt, case, str(m.id)

    def patient_login(self, pt):
        r = self.c.post(f"/api/v1/patients/{pt['id']}/account", headers=self.doc)
        self.assertEqual(r.status_code, 201, r.text)
        self.assertEqual(r.json()["username"], f"bn-{pt['code'].lower()}")
        return r.json(), self.signin(r.json()["username"], r.json()["temporary_password"], "Patient-Pass-123")

    def test_approved_only_and_isolated(self):
        pt, case, mask_id = self.study_with_ai_mask("PORTAL-A")
        account, me = self.patient_login(pt)
        self.assertEqual(self.c.post(f"/api/v1/patients/{pt['id']}/account", headers=self.doc).status_code, 409)
        self.assertEqual(self.c.post(f"/api/v1/patients/{pt['id']}/account", headers=self.other_doc).status_code, 404)

        # Not approved yet: nothing visible.
        self.assertEqual(self.c.get("/api/v1/me/results", headers=me).json(), [])
        self.assertEqual(self.c.get(f"/api/v1/me/results/{case['id']}", headers=me).status_code, 404)
        self.assertEqual(self.c.get(f"/api/v1/me/results/{case['id']}/mask", headers=me).status_code, 404)

        self.c.post(f"/api/v1/cases/{case['id']}/approve", headers=self.doc,
                    json={"mask_version_id": mask_id, "patient_note": "Uống thuốc đều", "show_functions": False})
        results = self.c.get("/api/v1/me/results", headers=me).json()
        self.assertEqual(len(results), 1)
        r = results[0]
        self.assertEqual((r["patient_note"], r["show_functions"], r["edited_by_doctor"]), ("Uống thuốc đều", False, False))
        self.assertEqual(set(r["stats"]), {"volume_ml", "lesion_count", "hemisphere", "regions", "atlas_fit"})  # no internals
        self.assertEqual(self.c.get(f"/api/v1/me/results/{case['id']}/mask", headers=me).status_code, 200)
        dwi = self.c.get(f"/api/v1/me/results/{case['id']}/dwi", headers=me)
        self.assertEqual(dwi.status_code, 200)
        self.assertEqual(dwi.headers["cache-control"], "no-store")  # no copy of the scan left on the phone

        # Another patient sees nothing of it.
        pt_b, _, _ = self.study_with_ai_mask("PORTAL-B")
        _, me_b = self.patient_login(pt_b)
        self.assertEqual(self.c.get(f"/api/v1/me/results/{case['id']}", headers=me_b).status_code, 404)
        self.assertEqual(self.c.get(f"/api/v1/me/results/{case['id']}/mask", headers=me_b).status_code, 404)

        # Patients cannot use doctor or admin APIs.
        self.assertEqual(self.c.get("/api/v1/patients", headers=me).status_code, 403)
        self.assertEqual(self.c.get(f"/api/v1/cases/{case['id']}", headers=me).status_code, 403)
        self.assertEqual(self.c.get("/api/v1/admin/users", headers=me).status_code, 403)

        # Withdrawn approval hides it again at once.
        self.c.post(f"/api/v1/cases/{case['id']}/unapprove", headers=self.doc)
        self.assertEqual(self.c.get(f"/api/v1/me/results/{case['id']}", headers=me).status_code, 404)

    def test_regions_only_with_good_atlas_fit(self):
        """Region names reach the patient only when the atlas fit is at least 0.8, in the list and the detail."""
        from app.db import SessionLocal
        from app.models import MaskVersion

        pt, case, mask_id = self.study_with_ai_mask("PORTAL-FIT")
        self.c.post(f"/api/v1/cases/{case['id']}/approve", headers=self.doc, json={"mask_version_id": mask_id})
        _, me = self.patient_login(pt)
        regions = [{"region": "frontal", "side": "right", "ml": 4.6, "share": 1.0}]
        for fit, shown in ((None, False), (0.79, False), (0.8, True), (0.95, True)):
            with SessionLocal() as db:
                stats = {"volume_ml": 4.6, "lesion_count": 2, "hemisphere": "right", "regions": regions}
                if fit is not None:
                    stats["atlas_fit"] = fit
                db.get(MaskVersion, uuid.UUID(mask_id)).stats = stats
                db.commit()
            one = self.c.get(f"/api/v1/me/results/{case['id']}", headers=me).json()["stats"]
            many = self.c.get("/api/v1/me/results", headers=me).json()[0]["stats"]
            for s in (one, many):
                self.assertEqual("regions" in s, shown, (fit, s))
                self.assertEqual((s["volume_ml"], s["lesion_count"], s["hemisphere"]), (4.6, 2, "right"))

    def test_study_date_locked_while_approved(self):
        """R2: the patient sees the study date, so it changes only after the approval is withdrawn; the note stays editable."""
        pt, case, mask_id = self.study_with_ai_mask("PORTAL-DATE")
        cid, url = case["id"], f"/api/v1/cases/{case['id']}"
        _, me = self.patient_login(pt)
        # (4) not approved yet: the date can change.
        self.assertEqual(self.c.patch(url, headers=self.doc, json={"study_date": "2026-11-20", "notes": None}).status_code, 200)
        self.c.post(f"{url}/approve", headers=self.doc, json={"mask_version_id": mask_id})
        seen = lambda: self.c.get(f"/api/v1/me/results/{cid}", headers=me).json()["study_date"][:10]
        self.assertEqual(seen(), "2026-11-20")

        # (1) approved: a different date is refused and the patient still sees the old one.
        r = self.c.patch(url, headers=self.doc, json={"study_date": "2026-11-21", "notes": None})
        self.assertEqual((r.status_code, r.json()["detail"]), (409, "Withdraw the approval before changing the study date"))
        self.assertEqual(seen(), "2026-11-20")
        # (2) approved: the page sends both fields; same date with a new note is fine.
        r = self.c.patch(url, headers=self.doc, json={"study_date": "2026-11-20", "notes": "ghi chú sau duyệt"})
        self.assertEqual((r.status_code, r.json()["notes"]), (200, "ghi chú sau duyệt"), r.text)
        self.assertEqual(self.c.patch(url, headers=self.doc, json={"study_date": None}).status_code, 409)  # clearing is a change too

        # (3) approval withdrawn: the date can change again.
        self.c.post(f"{url}/unapprove", headers=self.doc)
        r = self.c.patch(url, headers=self.doc, json={"study_date": "2026-11-21", "notes": "ghi chú sau duyệt"})
        self.assertEqual((r.status_code, r.json()["study_date"][:10]), (200, "2026-11-21"), r.text)

    def test_internal_note_edit_after_approval_hidden_from_patient(self):
        """Editing the doctor's internal note on an approved case never reaches the patient; the note for the patient stays."""
        pt, case, mask_id = self.study_with_ai_mask("PORTAL-NOTE")
        cid, url = case["id"], f"/api/v1/cases/{case['id']}"
        r = self.c.post(f"{url}/approve", headers=self.doc, json={"mask_version_id": mask_id, "patient_note": "Tái khám sau 2 tuần"})
        self.assertEqual(r.status_code, 200, r.text)
        _, me = self.patient_login(pt)
        secret = "NOI-BO-ChiBacSiDoc"
        r = self.c.patch(url, headers=self.doc, json={"study_date": case["study_date"], "notes": secret})
        self.assertEqual((r.status_code, r.json()["notes"]), (200, secret), r.text)

        one = self.c.get(f"/api/v1/me/results/{cid}", headers=me)
        many = self.c.get("/api/v1/me/results", headers=me)
        self.assertEqual((one.status_code, many.status_code), (200, 200))
        self.assertNotIn("notes", one.json())
        self.assertNotIn(secret, one.text + many.text)
        self.assertEqual(one.json()["patient_note"], "Tái khám sau 2 tuần")
        self.assertEqual([x["patient_note"] for x in many.json() if x["case_id"] == cid], ["Tái khám sau 2 tuần"])
        self.assertEqual(self.c.get(url, headers=me).status_code, 403)  # the doctor's case view stays closed to patients

    def test_profile_contact_only(self):
        pt, _, _ = self.study_with_ai_mask("PORTAL-PROF")
        self.c.patch(f"/api/v1/patients/{pt['id']}", headers=self.doc, json={"full_name": "Trần Thị Bình"})
        _, me = self.patient_login(pt)
        self.assertEqual(self.c.get("/api/v1/me/profile", headers=me).json()["full_name"], "Trần Thị Bình")
        r = self.c.patch("/api/v1/me/profile", headers=me, json={"phone": "0987654321", "full_name": "Hacked"})
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual((r.json()["phone"], r.json()["full_name"]), ("0987654321", "Trần Thị Bình"))  # name ignored
        self.assertEqual(self.c.get("/api/v1/me/profile", headers=self.doc).status_code, 403)

    def test_reset_password_revokes_sessions(self):
        pt, _, _ = self.study_with_ai_mask("PORTAL-C")
        account, me = self.patient_login(pt)
        r = self.c.post(f"/api/v1/patients/{pt['id']}/account/reset-password", headers=self.doc)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(self.c.get("/api/v1/auth/me", headers=me).status_code, 401)  # old session ended
        login = self.c.post("/api/v1/auth/login", json={"username": account["username"], "password": r.json()["temporary_password"]})
        self.assertTrue(login.json()["user"]["must_change_password"])
        self.assertEqual(self.c.get(f"/api/v1/patients/{pt['id']}", headers=self.doc).json()["has_account"], True)


if __name__ == "__main__":
    unittest.main()
