"""Self-check of the case status around a job: the real claim() and run() on an in-memory database, with a stand-in for
the model. Run from webapp/:
  docker compose exec -T -e DATABASE_URL=sqlite:// worker python - < worker/check_case_status.py"""
from datetime import timedelta
from pathlib import Path
import tempfile
import uuid

import nibabel as nib
import numpy as np

import worker
from app.db import Base, SessionLocal, engine
from app.models import Approval, Case, Job, MaskVersion, Patient, User, Volume

assert engine.url.get_backend_name() == "sqlite", "refusing to run on a real database"
Base.metadata.create_all(engine)
tmp = tempfile.TemporaryDirectory()
worker.DATA_DIR = Path(tmp.name)
image = nib.Nifti1Image(np.ones((6, 6, 4), np.uint8), np.eye(4))
worker.predict = lambda paths, cfg: (image, {"voxel_spacing_mm": (1., 1., 1.)})
worker.safe_region_map = lambda path: None
CONFIG = {"models": {"m": {}}}
USER = uuid.uuid4()


def study(masks: int, *jobs: tuple[str, str], approved=False) -> uuid.UUID:
    """A case with its images, `masks` versions and the given (kind, state) jobs, oldest first."""
    with SessionLocal() as db:
        if db.get(User, USER) is None:
            db.add(User(id=USER, username="check", display_name="check", password_hash="-", role="doctor"))
        pt = Patient(id=uuid.uuid4(), owner_id=USER, code=uuid.uuid4().hex)
        c = Case(id=uuid.uuid4(), patient_id=pt.id, owner_id=USER, status="awaiting_review")
        db.add_all([pt, c])
        file = Path(tmp.name, f"{c.id}.nii.gz")
        nib.save(image, str(file))
        for m in ("dwi", "adc"):
            db.add(Volume(case_id=c.id, modality=m, path=str(file), sha256="-", size_bytes=1, shape=[], spacing_mm=[], uploaded_by=USER))
        versions = [MaskVersion(id=uuid.uuid4(), case_id=c.id, version_no=n + 1, source="doctor" if n else "ai", created_by=USER, path=str(file), stats={}) for n in range(masks)]
        db.add_all(versions)
        if approved:
            db.add(Approval(case_id=c.id, mask_version_id=versions[0].id, approved_by=USER))
        for n, (kind, state) in enumerate(jobs):
            db.add(Job(case_id=c.id, kind=kind, state=state, model_name=f"v{masks}" if kind == "recompute" else "m", created_by=USER,
                       created_at=worker.now() + timedelta(seconds=n)))
        db.commit()
        return c.id


def status(case_id) -> str:
    with SessionLocal() as db:
        return db.get(Case, case_id).status


def work(config=CONFIG) -> None:
    """One turn of main()."""
    job_id = worker.claim()
    try:
        worker.run(job_id, config)
    except Exception as e:
        with SessionLocal() as db:
            worker.finish_failed(db, db.get(Job, job_id), str(e))
            db.commit()


failed = []


def expect(what: str, case_id, want: str) -> None:
    got = status(case_id)
    print("ok  " if got == want else "FAIL", what, "->", got)
    if got != want:
        failed.append(what)


c = study(0, ("segment", "queued"))
job = worker.claim()
expect("AI claimed", c, "running")
worker.run(job, CONFIG)
expect("AI finished", c, "awaiting_review")

c = study(0, ("segment", "queued"))
work({"models": {}})
expect("first AI run failed", c, "failed")
c = study(1, ("segment", "queued"))
work({"models": {}})
expect("later AI run failed, a result exists", c, "awaiting_review")

c = study(2, ("recompute", "queued"))
work()
expect("edit computed", c, "awaiting_review")
c = study(1, ("recompute", "queued"))
Path(tmp.name, f"{c}.nii.gz").write_bytes(b"broken")
work()
expect("edit not computed", c, "awaiting_review")

# The API refuses a second job and an approval while one is active; if two requests race past that, do not lie about it.
c = study(2, ("recompute", "queued"), ("segment", "queued"))
work()
expect("edit computed, an AI run still waits", c, "queued")
work()
expect("that AI run finished too", c, "awaiting_review")
c = study(2, ("recompute", "queued"), ("segment", "running"))
work()
expect("edit computed, another job runs", c, "running")
c = study(2, ("recompute", "queued"), approved=True)
work()
expect("edit computed, the case is approved", c, "approved")

c = study(1, ("segment", "running"))
with SessionLocal() as db:
    db.query(Job).filter(Job.case_id == c).update({"lease_expires_at": worker.now() - timedelta(minutes=1)})
    db.get(Case, c).status = "running"
    db.commit()
worker.fail_stale_jobs()
expect("the worker died during a run", c, "awaiting_review")

assert not failed, failed
print("check_case_status: all passed")
