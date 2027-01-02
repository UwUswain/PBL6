"""Two requests on one case at the same moment (two tabs, a double click): at most one approval stays active.

PostgreSQL only: SQLite runs one write at a time, so the race cannot happen there. CI runs it (job backend-postgres);
locally, with a throw-away database:
  DATABASE_URL=postgresql+psycopg://race:race@127.0.0.1:55432/race python -m unittest tests.test_webapp_approval_race
"""

from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
import os
from pathlib import Path
import tempfile
import threading
import time
import unittest
import uuid

from tests.webapp_env import ADC, DWI
from tests import test_webapp_clinical  # a module, so its own tests are not collected here again

ClinicalFlowTest = test_webapp_clinical.ClinicalFlowTest

WAIT = 2.0  # seconds the first request waits for the second one to catch up
HOLD = 1.0  # seconds the first request keeps its locks in in_order(), long enough for the second to reach them


@unittest.skipUnless(os.environ.get("DATABASE_URL", "").startswith("postgresql"), "needs PostgreSQL")
class ApprovalRaceTest(unittest.TestCase):
    # The doctor accounts and helpers of the clinical tests, without running those tests again.
    setUpClass, tearDownClass = ClinicalFlowTest.__dict__["setUpClass"], ClinicalFlowTest.__dict__["tearDownClass"]
    _signin, _make_doctor = ClinicalFlowTest.__dict__["_signin"], ClinicalFlowTest.__dict__["_make_doctor"]
    setUp, upload, new_case = ClinicalFlowTest.setUp, ClinicalFlowTest.upload, ClinicalFlowTest.new_case
    add_model, add_mask = ClinicalFlowTest.add_model, ClinicalFlowTest.add_mask

    @contextmanager
    def side_by_side(self, *actions):
        """Hold each request just before it commits until the other one arrives, so both have done their checks."""
        from app.routers import clinical

        barrier, real = threading.Barrier(2), clinical.audit

        def held(db, request, action, *args, **kwargs):
            if action in actions:
                try:
                    barrier.wait(timeout=WAIT)
                except threading.BrokenBarrierError:
                    pass  # the other request is still waiting for the case row: the lock works
            return real(db, request, action, *args, **kwargs)

        clinical.audit = held
        try:
            yield
        finally:
            clinical.audit = real

    def send(self, call):
        method, url, kwargs = call
        return getattr(self.TestClient(self.app, raise_server_exceptions=False), method)(url, headers=self.doc_a, **kwargs).status_code

    def both(self, *calls):
        with ThreadPoolExecutor(2) as pool:
            return sorted(pool.map(self.send, calls))

    def in_order(self, first, second, action):
        """first has done its checks and holds its locks (it reached `action`, just before commit) when second starts.
        It waits a fixed time, never for second, so a second request that blocks on the lock cannot deadlock the test."""
        from app.routers import clinical

        reached, real = threading.Event(), clinical.audit

        def held(db, request, act, *args, **kwargs):
            if act == action and not reached.is_set():
                reached.set()
                time.sleep(HOLD)
            return real(db, request, act, *args, **kwargs)

        clinical.audit = held
        try:
            with ThreadPoolExecutor(2) as pool:
                a = pool.submit(self.send, first)
                self.assertTrue(reached.wait(10), f"the first request never reached {action}")
                b = pool.submit(self.send, second)
                return a.result(timeout=30), b.result(timeout=30)
        finally:
            clinical.audit = real

    def cases_after_delete(self, pid):
        """Cases of this patient made after it was deleted (none may exist)."""
        from sqlalchemy import func, select

        from app.db import SessionLocal
        from app.models import Case, Patient

        with SessionLocal() as db:
            deleted_at = db.get(Patient, uuid.UUID(pid)).deleted_at
            return deleted_at and db.scalar(select(func.count()).select_from(Case)
                                            .where(Case.patient_id == uuid.UUID(pid), Case.created_at > deleted_at))

    def study(self, code, masks=1):
        from app.db import SessionLocal
        from app.models import MaskVersion

        pt, case = self.new_case(code)
        self.add_model("m1")
        self.upload(case["id"], "dwi", DWI)
        self.upload(case["id"], "adc", ADC)
        ids = [self.add_mask(case["id"], n) for n in range(1, masks + 1)]
        with SessionLocal() as db:  # version n reports n mL, so the patient's numbers tell which version they see
            for n, mid in enumerate(ids, 1):
                db.get(MaskVersion, uuid.UUID(mid)).stats = {"volume_ml": float(n)}
            db.commit()
        account = self.c.post(f"/api/v1/patients/{pt['id']}/account", headers=self.doc_a).json()
        me = self._signin(account["username"], account["temporary_password"], "Patient-Pass-123")
        return case["id"], ids, me

    def assert_consistent(self, cid, me, approved):
        from sqlalchemy import func, select

        from app.db import SessionLocal
        from app.models import Approval, Case, Job

        with SessionLocal() as db:
            active = db.scalar(select(func.count()).select_from(Approval)
                               .where(Approval.case_id == uuid.UUID(cid), Approval.revoked_at.is_(None)))
            jobs = db.scalar(select(func.count()).select_from(Job)
                             .where(Job.case_id == uuid.UUID(cid), Job.state.in_(("queued", "running"))))
            status = db.get(Case, uuid.UUID(cid)).status
        seen = [r for r in self.c.get("/api/v1/me/results", headers=me).json() if r["case_id"] == cid]
        self.assertEqual(active, 1 if approved else 0)
        self.assertEqual(status == "approved", approved, status)
        self.assertEqual(len(seen), active)  # the patient sees the case once, as approved, or not at all
        self.assertFalse(active and jobs, "an approved case must not have an AI run waiting")
        return seen

    def active_jobs(self, cid):
        from sqlalchemy import func, select

        from app.db import SessionLocal
        from app.models import Job

        with SessionLocal() as db:
            return db.scalar(select(func.count()).select_from(Job)
                             .where(Job.case_id == uuid.UUID(cid), Job.state.in_(("queued", "running"))))

    def ready_case(self, code):
        """A case the AI can run on (both sequences uploaded), and its patient."""
        pt, case = self.new_case(code)
        self.add_model("m1")
        self.upload(case["id"], "dwi", DWI)
        self.upload(case["id"], "adc", ADC)
        return pt["id"], case["id"]

    def test_same_version_twice(self):
        cid, (m1,), me = self.study("RACE-SAME")
        approve = ("post", f"/api/v1/cases/{cid}/approve", {"json": {"mask_version_id": m1}})
        with self.side_by_side("case.approve"):
            self.assertEqual(self.both(approve, approve), [200, 409])
        self.assertEqual(self.assert_consistent(cid, me, approved=True)[0]["stats"]["volume_ml"], 1.0)

    def test_two_versions(self):
        cid, (m1, m2), me = self.study("RACE-TWO", masks=2)
        with self.side_by_side("case.approve"):
            codes = self.both(("post", f"/api/v1/cases/{cid}/approve", {"json": {"mask_version_id": m1}}),
                              ("post", f"/api/v1/cases/{cid}/approve", {"json": {"mask_version_id": m2}}))
        self.assertEqual(codes, [200, 409])
        detail = self.c.get(f"/api/v1/cases/{cid}", headers=self.doc_a).json()
        approved = next(m for m in detail["masks"] if m["id"] == detail["approval"]["mask_version_id"])
        seen = self.assert_consistent(cid, me, approved=True)[0]
        self.assertEqual(seen["stats"]["volume_ml"], approved["version_no"])  # doctor and patient see the same version

    def test_approve_while_withdrawing(self):
        cid, (m1, m2), me = self.study("RACE-UNDO", masks=2)
        self.assertEqual(self.c.post(f"/api/v1/cases/{cid}/approve", headers=self.doc_a,
                                     json={"mask_version_id": m1}).status_code, 200)
        with self.side_by_side("case.approve", "case.unapprove"):
            codes = self.both(("post", f"/api/v1/cases/{cid}/unapprove", {}),
                              ("post", f"/api/v1/cases/{cid}/approve", {"json": {"mask_version_id": m2}}))
        # Either order is fine: withdraw then approve v2 (both 200), or approve refused then withdraw.
        self.assertIn(codes, ([200, 200], [200, 409]))
        self.assert_consistent(cid, me, approved=codes == [200, 200])

    def test_approve_while_starting_ai(self):
        cid, (m1,), me = self.study("RACE-JOB")
        with self.side_by_side("case.approve", "job.create"):
            codes = self.both(("post", f"/api/v1/cases/{cid}/approve", {"json": {"mask_version_id": m1}}),
                              ("post", f"/api/v1/cases/{cid}/jobs", {"json": {"model_name": "m1"}}))
        self.assertIn(codes, ([200, 409], [202, 409]))
        self.assert_consistent(cid, me, approved=200 in codes)

    def test_two_ai_runs_at_once(self):
        _, cid = self.ready_case("RACE-RUN2")
        run = ("post", f"/api/v1/cases/{cid}/jobs", {"json": {"model_name": "m1"}})
        with self.side_by_side("job.create"):
            self.assertEqual(self.both(run, run), [202, 409])
        self.assertEqual(self.active_jobs(cid), 1)

    def test_delete_case_while_starting_ai(self):
        _, cid = self.ready_case("RACE-DELC")
        with self.side_by_side("case.delete", "job.create"):
            codes = self.both(("post", f"/api/v1/cases/{cid}/delete", {"json": {"reason": "race test"}}),
                              ("post", f"/api/v1/cases/{cid}/jobs", {"json": {"model_name": "m1"}}))
        self.assertIn(codes, ([200, 404], [202, 409]))  # deleted first: no case to run; run first: delete refused
        deleted = self.c.get(f"/api/v1/cases/{cid}", headers=self.doc_a).status_code == 404
        self.assertFalse(deleted and self.active_jobs(cid), "a deleted case must not have an AI run waiting")

    def test_delete_patient_while_starting_ai(self):
        pid, cid = self.ready_case("RACE-DELP")
        with self.side_by_side("patient.delete", "job.create"):
            codes = self.both(("post", f"/api/v1/patients/{pid}/delete", {"json": {"reason": "race test"}}),
                              ("post", f"/api/v1/cases/{cid}/jobs", {"json": {"model_name": "m1"}}))
        deleted = self.c.get(f"/api/v1/patients/{pid}", headers=self.doc_a).status_code == 404
        self.assertFalse(deleted and self.active_jobs(cid), f"a deleted patient must not have an AI run waiting {codes}")
        self.assertIn(codes, ([200, 404], [202, 409]))

    def test_delete_patient_then_start_ai(self):
        pid, cid = self.ready_case("ORDER-DEL-RUN")
        codes = self.in_order(("post", f"/api/v1/patients/{pid}/delete", {"json": {"reason": "race test"}}),
                              ("post", f"/api/v1/cases/{cid}/jobs", {"json": {"model_name": "m1"}}), "patient.delete")
        self.assertEqual(codes, (200, 404))  # the run waits for the delete, then finds no case
        self.assertEqual(self.active_jobs(cid), 0)

    def test_start_ai_then_delete_patient(self):
        pid, cid = self.ready_case("ORDER-RUN-DEL")
        codes = self.in_order(("post", f"/api/v1/cases/{cid}/jobs", {"json": {"model_name": "m1"}}),
                              ("post", f"/api/v1/patients/{pid}/delete", {"json": {"reason": "race test"}}), "job.create")
        self.assertEqual(codes, (202, 409))  # the delete waits for the run, then sees its job
        self.assertEqual(self.c.get(f"/api/v1/patients/{pid}", headers=self.doc_a).status_code, 200)
        self.assertEqual(self.active_jobs(cid), 1)

    def test_delete_patient_then_new_case(self):
        pid, _ = self.ready_case("ORDER-DEL-NEW")
        codes = self.in_order(("post", f"/api/v1/patients/{pid}/delete", {"json": {"reason": "race test"}}),
                              ("post", f"/api/v1/patients/{pid}/cases", {"json": {}}), "patient.delete")
        self.assertEqual(codes, (200, 404))
        self.assertFalse(self.cases_after_delete(pid), "a case was added to a deleted patient")

    def test_new_case_then_delete_patient(self):
        pid, _ = self.ready_case("ORDER-NEW-DEL")
        codes = self.in_order(("post", f"/api/v1/patients/{pid}/cases", {"json": {}}),
                              ("post", f"/api/v1/patients/{pid}/delete", {"json": {"reason": "race test"}}), "case.create")
        self.assertEqual(codes, (201, 200))  # the new case existed before the delete: it is hidden with the patient
        self.assertFalse(self.cases_after_delete(pid), "a case was added to a deleted patient")

    def test_two_edits_get_two_versions(self):
        import nibabel as nib
        import numpy as np

        cid, _, me = self.study("RACE-EDIT")
        ref = nib.load(DWI)
        path = Path(tempfile.mkdtemp()) / "edit.nii.gz"
        nib.save(nib.Nifti1Image(np.zeros(ref.shape, np.uint8), ref.affine), path)
        edit = ("post", f"/api/v1/cases/{cid}/masks", {"files": {"file": ("edit.nii.gz", path.read_bytes())}})
        with self.side_by_side("mask.edit"):
            codes = self.both(edit, edit)
        # The second edit waits for the first one's recompute; it never fails on a duplicate version number.
        self.assertEqual(codes, [201, 409])
        versions = [m["version_no"] for m in self.c.get(f"/api/v1/cases/{cid}", headers=self.doc_a).json()["masks"]]
        self.assertEqual(sorted(versions), [1, 2])
        self.assert_consistent(cid, me, approved=False)


del ClinicalFlowTest  # or unittest would run the clinical tests a second time from this module

if __name__ == "__main__":
    unittest.main()
