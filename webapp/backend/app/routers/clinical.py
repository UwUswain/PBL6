"""Doctor workflow: patients -> cases -> uploaded sequences -> segmentation jobs -> mask versions -> approval.

A doctor only sees their own patients; anything else answers 404 so existence is not revealed.
"""

from datetime import date, datetime, timedelta, timezone
import uuid

from fastapi import APIRouter, Depends, File, Form, Header, HTTPException, Request, Response, UploadFile
from fastapi.responses import FileResponse
import nibabel as nib
import numpy as np
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.deps import Page, Principal, audit, get_db, require_roles, system_settings
from app.models import (Approval, AuthSession, Case, CaseStatus, Job, JobKind, JobState, MaskSource, MaskVersion, ModelEntry, Patient,
                        Role, User, Volume)
from app.patient_code import new_code
from app.security import hash_password, temporary_password
from app.storage import case_dir, save_nifti_upload, send_mask

router = APIRouter(prefix="/api/v1", tags=["clinical"])
doctor = require_roles(Role.doctor)
MODALITIES = ("dwi", "adc", "flair")
ACTIVE_JOB = (JobState.queued, JobState.running)
# Dates typed by doctors are Vietnam dates; the server and containers run in UTC (7 h behind).
# A fixed UTC+7 offset: Vietnam has no daylight saving, and the slim image needs no tzdata for it.
VN_TZ = timezone(timedelta(hours=7), "Asia/Ho_Chi_Minh")


def _utcnow() -> datetime:  # tests patch this to move the server clock
    return datetime.now(timezone.utc)


def today_vn() -> date:
    return _utcnow().astimezone(VN_TZ).date()


# ---------- schemas ----------

class Orm(BaseModel):
    model_config = ConfigDict(from_attributes=True)


PHONE = r"^[0-9+ ().-]{6,20}$"


class PatientContact(BaseModel):
    """Fields the patient may also edit from the portal."""
    phone: str | None = Field(default=None, pattern=PHONE)
    email: str | None = Field(default=None, max_length=200, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    address: str | None = Field(default=None, max_length=500)
    emergency_name: str | None = Field(default=None, max_length=200)
    emergency_phone: str | None = Field(default=None, pattern=PHONE)


class PatientUpdate(PatientContact):
    full_name: str | None = Field(default=None, max_length=200)
    date_of_birth: date | None = None
    birth_year: int | None = Field(default=None, ge=1900, le=2100)
    sex: str | None = Field(default=None, pattern=r"^[MFO]$")

    @field_validator("date_of_birth")
    @classmethod
    def not_in_future(cls, v: date | None) -> date | None:
        if v and v > today_vn():
            raise ValueError("date_of_birth is in the future")
        if v and v.year < 1900:  # same floor as birth_year, which follows this date
            raise ValueError("date_of_birth is before 1900")
        return v


class PatientIn(PatientUpdate):
    # Left out (the doctor form): the server issues a 9-digit code. Sent (older clients, imports): kept as typed.
    code: str | None = Field(default=None, min_length=1, max_length=50, pattern=r"^[A-Za-z0-9._-]+$")


class PatientDeleteIn(BaseModel):
    reason: str = Field(min_length=3, max_length=500)


class PatientOut(Orm):
    id: uuid.UUID
    code: str
    full_name: str | None
    date_of_birth: date | None
    birth_year: int | None
    sex: str | None
    phone: str | None
    email: str | None
    address: str | None
    emergency_name: str | None
    emergency_phone: str | None
    created_at: datetime
    deleted_at: datetime | None = None
    delete_reason: str | None = None
    has_account: bool = False
    case_count: int = 0


class CaseIn(BaseModel):
    study_date: date | None = None
    notes: str | None = Field(default=None, max_length=2000)

    @field_validator("study_date")
    @classmethod
    def not_in_future(cls, v: date | None) -> date | None:
        if v and v > today_vn():
            raise ValueError("study_date is in the future")
        return v


class CaseDeleteIn(BaseModel):
    reason: str = Field(min_length=3, max_length=500)


class VolumeOut(Orm):
    modality: str
    shape: list
    spacing_mm: list
    size_bytes: int
    uploaded_at: datetime


class JobOut(Orm):
    id: uuid.UUID
    case_id: uuid.UUID
    kind: JobKind
    model_name: str
    state: JobState
    stage: str | None
    error: str | None
    created_at: datetime
    started_at: datetime | None
    finished_at: datetime | None


class MaskOut(Orm):
    id: uuid.UUID
    version_no: int
    source: MaskSource
    model_name: str | None
    stats: dict
    note: str | None
    created_at: datetime


class ApprovalOut(Orm):
    id: uuid.UUID
    mask_version_id: uuid.UUID
    approved_by: uuid.UUID
    approved_at: datetime
    patient_note: str | None
    show_functions: bool
    approved_by_name: str = ""  # of the doctor who approved, not of whoever prints the report


class CaseOut(Orm):
    id: uuid.UUID
    patient_id: uuid.UUID
    patient_code: str = ""
    study_date: datetime | None
    notes: str | None
    status: CaseStatus
    created_at: datetime
    updated_at: datetime
    deleted_at: datetime | None = None
    delete_reason: str | None = None
    # Why the default model cannot run yet: "missing:ADC", "no_model", "jobs_paused", "job_active", "approved". Empty = can run.
    run_blockers: list[str] = []


class CaseDetail(CaseOut):
    volumes: list[VolumeOut]
    jobs: list[JobOut]
    masks: list[MaskOut]
    approval: ApprovalOut | None
    inputs_locked: bool


class JobIn(BaseModel):
    model_name: str = Field(min_length=1, max_length=64)


class ApproveIn(BaseModel):
    mask_version_id: uuid.UUID
    patient_note: str | None = Field(default=None, max_length=2000)
    show_functions: bool = True


class ModelOut(Orm):
    name: str
    label: str
    modalities: list
    required: list
    available: bool
    is_default: bool
    info: dict | None


# ---------- lookups with ownership ----------

# Lock order, so that two writes never wait on each other: the patient row first, then its case rows (by id). Every
# check that decides a write runs after its locks are held, on rows read again at that point.
def _patient(db: Session, p: Principal, patient_id: uuid.UUID, lock: bool = False) -> Patient:
    pt = db.get(Patient, patient_id, with_for_update=lock)
    if pt is None or pt.deleted_at is not None or pt.owner_id != p.user.id:
        raise HTTPException(404, "Patient not found")
    return pt


def _case(db: Session, p: Principal, case_id: uuid.UUID, lock: bool = False) -> Case:
    # lock: a write that checks the approval or the jobs first holds the case row, so two requests cannot both pass the check.
    # The patient is read after that lock: a delete_patient that got there first has committed (it holds the case rows).
    c = db.get(Case, case_id, with_for_update=lock)
    if c is None or c.deleted_at is not None or c.owner_id != p.user.id or db.get(Patient, c.patient_id).deleted_at:
        raise HTTPException(404, "Case not found")
    return c


def _active_approval(db: Session, case_id: uuid.UUID) -> Approval | None:
    return db.scalar(select(Approval).where(Approval.case_id == case_id, Approval.revoked_at.is_(None)))


def _approval_out(db: Session, a: Approval | None) -> ApprovalOut | None:
    if a is None:
        return None
    doctor = db.get(User, a.approved_by)
    return ApprovalOut.model_validate(a).model_copy(update={"approved_by_name": doctor.display_name if doctor else ""})


def _inputs_locked(db: Session, c: Case) -> bool:
    """Inputs are frozen once AI ran (results must match the images they came from) or a job is pending."""
    return bool(db.scalar(select(func.count()).select_from(MaskVersion).where(MaskVersion.case_id == c.id))
                or db.scalar(select(func.count()).select_from(Job).where(Job.case_id == c.id, Job.state.in_(ACTIVE_JOB))))


def _run_blockers(db: Session, cases: list[Case]) -> dict[uuid.UUID, list[str]]:
    """What stops the AI from running on each case, read before the doctor presses Run (C3).
    Judged on the default model when the worker can run it; otherwise, per case, on the runnable model that needs the
    fewest uploads (the study page lets the doctor pick any available model). "no_model" only when none can run.
    shortcut: start_job re-checks the model actually chosen."""
    ids = [c.id for c in cases]
    if not ids:
        return {}
    entries = db.scalars(select(ModelEntry).order_by(ModelEntry.is_default.desc(), ModelEntry.name)).all()
    runnable = [m for m in entries if m.available]
    if runnable and runnable[0].is_default:
        runnable = runnable[:1]  # the default can run: lists follow it, as the study page preselects it
    have: dict[uuid.UUID, set[str]] = {}
    for case_id, modality in db.execute(select(Volume.case_id, Volume.modality).where(Volume.case_id.in_(ids))):
        have.setdefault(case_id, set()).add(modality)
    busy = set(db.scalars(select(Job.case_id).where(Job.case_id.in_(ids), Job.state.in_(ACTIVE_JOB))))
    approved = set(db.scalars(select(Approval.case_id).where(Approval.case_id.in_(ids), Approval.revoked_at.is_(None))))
    paused = not system_settings(db).accept_jobs
    out = {}
    for c in cases:
        got = have.get(c.id, set())
        if runnable:
            need = min(([m for m in mo.required if m not in got] for mo in runnable), key=len)
            reasons = [f"missing:{m.upper()}" for m in need]
        else:
            fallback = entries[0].required if entries else ["dwi", "adc"]
            reasons = [f"missing:{m.upper()}" for m in fallback if m not in got] + ["no_model"]
        if paused:
            reasons.append("jobs_paused")
        if c.id in busy:
            reasons.append("job_active")
        if c.id in approved:
            reasons.append("approved")
        out[c.id] = reasons
    return out


def _case_outs(db: Session, rows: list[tuple[Case, str]]) -> list[CaseOut]:
    blockers = _run_blockers(db, [c for c, _ in rows])
    return [CaseOut(**CaseOut.model_validate(c).model_dump(exclude={"patient_code", "run_blockers"}),
                    patient_code=code, run_blockers=blockers[c.id]) for c, code in rows]


def _case_detail(db: Session, c: Case) -> CaseDetail:
    pt = db.get(Patient, c.patient_id)
    return CaseDetail(
        **CaseOut.model_validate(c).model_dump(exclude={"patient_code", "run_blockers"}),
        patient_code=pt.code,
        run_blockers=_run_blockers(db, [c])[c.id],
        volumes=db.scalars(select(Volume).where(Volume.case_id == c.id).order_by(Volume.modality)).all(),
        jobs=db.scalars(select(Job).where(Job.case_id == c.id).order_by(Job.created_at.desc())).all(),
        masks=db.scalars(select(MaskVersion).where(MaskVersion.case_id == c.id, MaskVersion.deleted_at.is_(None))
                         .order_by(MaskVersion.version_no.desc())).all(),
        approval=_approval_out(db, _active_approval(db, c.id)),
        inputs_locked=_inputs_locked(db, c),
    )


# ---------- patients ----------

def _with_birth_year(fields: dict) -> dict:
    if fields.get("date_of_birth"):
        fields["birth_year"] = fields["date_of_birth"].year
    return fields


@router.get("/patients", response_model=list[PatientOut])
def list_patients(response: Response, q: str = "", deleted: bool = False, page: Page = Depends(),
                  p: Principal = Depends(doctor), db: Session = Depends(get_db)):
    """Search by code, name or phone. deleted=true lists the doctor's deleted patients (to restore)."""
    counts = (select(Case.patient_id, func.count().label("n")).where(Case.deleted_at.is_(None))
              .group_by(Case.patient_id).subquery())
    like = f"%{q.strip()}%"
    stmt = (select(Patient, func.coalesce(counts.c.n, 0))
            .outerjoin(counts, counts.c.patient_id == Patient.id)
            .where(Patient.owner_id == p.user.id,
                   Patient.deleted_at.is_not(None) if deleted else Patient.deleted_at.is_(None),
                   or_(_code_matches(q), Patient.full_name.ilike(like), Patient.phone.ilike(like)))
            .order_by(Patient.created_at.desc(), Patient.id))  # id: a stable order, so pages never overlap
    rows = db.execute(page.apply(db, stmt, response)).all()
    return [PatientOut(**PatientOut.model_validate(pt).model_dump(exclude={"has_account", "case_count"}),
                       has_account=pt.user_id is not None, case_count=n) for pt, n in rows]


def _code_matches(q: str):
    """The stored code as typed, or with the spaces and dashes of a code read off a slip (482 910 379, 482-910-379)."""
    q = q.strip()
    compact = "".join(q.split()).replace("-", "")
    match = Patient.code.ilike(f"%{q}%")
    return or_(match, Patient.code.ilike(f"%{compact}%")) if compact and compact != q else match


def _code_clash(e: IntegrityError) -> bool:
    """Only the UNIQUE of patients.code: PostgreSQL names its constraint, SQLite only says which column."""
    diag = getattr(e.orig, "diag", None)
    return getattr(diag, "constraint_name", None) == "patients_code_key" or "patients.code" in str(e.orig)


CODE_TRIES = 5  # a clash among 90 million codes is rare; five in a row means something else is wrong


@router.post("/patients", response_model=PatientOut, status_code=201)
def create_patient(body: PatientIn, request: Request, p: Principal = Depends(doctor), db: Session = Depends(get_db)):
    if body.code and db.scalar(select(Patient.id).where(Patient.code == body.code)):
        raise HTTPException(409, "Patient code already exists")
    fields = _with_birth_year(body.model_dump())
    for _ in range(CODE_TRIES):
        pt = Patient(owner_id=p.user.id, **{**fields, "code": body.code or new_code()})
        db.add(pt)
        try:
            db.flush()
            break
        except IntegrityError as e:
            db.rollback()
            if not _code_clash(e):
                raise
            if body.code:  # a twin request (double click) took the typed code between our check and insert
                raise HTTPException(409, "Patient code already exists")
    else:
        raise RuntimeError(f"no free patient code after {CODE_TRIES} tries")
    audit(db, request, "patient.create", "patient", actor_id=p.user.id, resource_id=str(pt.id))
    db.commit()
    return pt


def _patient_out(db: Session, pt: Patient) -> PatientOut:
    n = db.scalar(select(func.count()).select_from(Case).where(Case.patient_id == pt.id, Case.deleted_at.is_(None)))
    return PatientOut(**PatientOut.model_validate(pt).model_dump(exclude={"has_account", "case_count"}),
                      has_account=pt.user_id is not None, case_count=n)


@router.get("/patients/{patient_id}", response_model=PatientOut)
def get_patient(patient_id: uuid.UUID, p: Principal = Depends(doctor), db: Session = Depends(get_db)):
    return _patient_out(db, _patient(db, p, patient_id))


def apply_update(db: Session, request: Request, actor_id: uuid.UUID, pt: Patient, fields: dict) -> None:
    """Shared by the doctor and the patient portal. The audit lists changed field names, never the personal values."""
    changed = sorted(k for k, v in _with_birth_year(fields).items() if getattr(pt, k) != v)
    for k in changed:
        setattr(pt, k, fields[k])
    audit(db, request, "patient.update", "patient", actor_id=actor_id, resource_id=str(pt.id), detail={"fields": changed})
    db.commit()


@router.patch("/patients/{patient_id}", response_model=PatientOut)
def update_patient(patient_id: uuid.UUID, body: PatientUpdate, request: Request, p: Principal = Depends(doctor),
                   db: Session = Depends(get_db)):
    pt = _patient(db, p, patient_id)
    apply_update(db, request, p.user.id, pt, body.model_dump(exclude_unset=True))
    return _patient_out(db, pt)


@router.post("/patients/{patient_id}/delete", response_model=PatientOut)
def delete_patient(patient_id: uuid.UUID, body: PatientDeleteIn, request: Request, p: Principal = Depends(doctor),
                   db: Session = Depends(get_db)):
    """Soft delete: the record, its cases and its portal results are hidden but kept, and can be restored."""
    pt = _patient(db, p, patient_id, lock=True)  # a case being created waits, then finds the patient deleted
    db.scalars(select(Case.id).where(Case.patient_id == pt.id).order_by(Case.id).with_for_update()).all()  # a starting AI run waits
    if db.scalar(select(Job.id).join(Case, Case.id == Job.case_id)
                 .where(Case.patient_id == pt.id, Job.state.in_(ACTIVE_JOB)).limit(1)):
        raise HTTPException(409, "A job is still queued or running for this patient")
    pt.deleted_at, pt.delete_reason = datetime.now(timezone.utc), body.reason
    audit(db, request, "patient.delete", "patient", actor_id=p.user.id, resource_id=str(pt.id), detail={"reason": body.reason})
    db.commit()
    return _patient_out(db, pt)


@router.post("/patients/{patient_id}/restore", response_model=PatientOut)
def restore_patient(patient_id: uuid.UUID, request: Request, p: Principal = Depends(doctor), db: Session = Depends(get_db)):
    pt = db.get(Patient, patient_id)
    if pt is None or pt.owner_id != p.user.id or pt.deleted_at is None:
        raise HTTPException(404, "Deleted patient not found")
    pt.deleted_at, pt.delete_reason = None, None
    audit(db, request, "patient.restore", "patient", actor_id=p.user.id, resource_id=str(pt.id))
    db.commit()
    return _patient_out(db, pt)


class AccountOut(BaseModel):
    username: str
    temporary_password: str  # shown once; the patient must change it at first sign-in


@router.post("/patients/{patient_id}/account", response_model=AccountOut, status_code=201)
def create_patient_account(patient_id: uuid.UUID, request: Request, p: Principal = Depends(doctor),
                           db: Session = Depends(get_db)):
    """The patient's own sign-in: it can only see this patient's approved studies."""
    pt = _patient(db, p, patient_id)
    if pt.user_id is not None:
        raise HTTPException(409, "This patient already has an account; reset its password instead")
    username = f"bn-{pt.code.lower()}"
    if db.scalar(select(User.id).where(User.username == username)):
        raise HTTPException(409, f"Username {username} is taken")
    temp = temporary_password()
    user = User(username=username, display_name=pt.full_name or pt.code, role=Role.patient, password_hash=hash_password(temp),
                must_change_password=True)
    db.add(user)
    db.flush()
    pt.user_id = user.id
    audit(db, request, "patient.account_create", "patient", actor_id=p.user.id, resource_id=str(pt.id))
    db.commit()
    return AccountOut(username=username, temporary_password=temp)


@router.post("/patients/{patient_id}/account/reset-password", response_model=AccountOut)
def reset_patient_password(patient_id: uuid.UUID, request: Request, p: Principal = Depends(doctor),
                           db: Session = Depends(get_db)):
    pt = _patient(db, p, patient_id)
    user = db.get(User, pt.user_id) if pt.user_id else None
    if user is None:
        raise HTTPException(404, "This patient has no account")
    temp = temporary_password()
    user.password_hash, user.must_change_password = hash_password(temp), True
    db.execute(update(AuthSession).where(AuthSession.user_id == user.id, AuthSession.revoked_at.is_(None))
               .values(revoked_at=datetime.now(timezone.utc), revoke_reason="password_reset"))
    audit(db, request, "patient.account_reset", "patient", actor_id=p.user.id, resource_id=str(pt.id))
    db.commit()
    return AccountOut(username=user.username, temporary_password=temp)


@router.get("/patients/{patient_id}/cases", response_model=list[CaseOut])
def list_cases(patient_id: uuid.UUID, deleted: bool = False, p: Principal = Depends(doctor), db: Session = Depends(get_db)):
    """deleted=true lists this patient's deleted cases (to restore)."""
    pt = _patient(db, p, patient_id)
    cases = db.scalars(select(Case).where(Case.patient_id == pt.id,
                                          Case.deleted_at.is_not(None) if deleted else Case.deleted_at.is_(None))
                       .order_by(Case.created_at.desc())).all()
    return _case_outs(db, [(c, pt.code) for c in cases])


def _study(d: date | None) -> datetime | None:
    return datetime.combine(d, datetime.min.time(), timezone.utc) if d else None


def _same_day(a: datetime | None, b: datetime | None) -> bool:
    return (a.date() if a else None) == (b.date() if b else None)


@router.post("/patients/{patient_id}/cases", response_model=CaseDetail, status_code=201)
def create_case(patient_id: uuid.UUID, body: CaseIn, request: Request, p: Principal = Depends(doctor),
                db: Session = Depends(get_db),
                idempotency_key: str | None = Header(default=None, max_length=64)):
    """A resent request with the same Idempotency-Key (double click, retry after a lost reply) returns the first case."""
    pt = _patient(db, p, patient_id, lock=True)  # not while the patient is being deleted

    def earlier() -> Case | None:
        c = db.scalar(select(Case).where(Case.owner_id == p.user.id, Case.idempotency_key == idempotency_key))
        if c is not None and c.patient_id != pt.id:
            raise HTTPException(409, "This Idempotency-Key was used for another patient")
        return c

    if idempotency_key and (c := earlier()):
        return _case_detail(db, c)
    c = Case(patient_id=pt.id, owner_id=p.user.id, study_date=_study(body.study_date), notes=body.notes,
             idempotency_key=idempotency_key)
    db.add(c)
    try:
        db.flush()
    except IntegrityError:  # the twin request committed between our check and insert
        db.rollback()
        return _case_detail(db, earlier())
    audit(db, request, "case.create", "case", actor_id=p.user.id, resource_id=str(c.id))
    db.commit()
    return _case_detail(db, c)


# ---------- cases ----------

def _my_cases(p: Principal):
    return (select(Case, Patient.code).join(Patient, Patient.id == Case.patient_id)
            .where(Case.owner_id == p.user.id, Case.deleted_at.is_(None), Patient.deleted_at.is_(None)))


@router.get("/cases", response_model=list[CaseOut])
def list_my_cases(response: Response, status: str | None = None, q: str = "", page: Page = Depends(),
                  p: Principal = Depends(doctor), db: Session = Depends(get_db)):
    """All my cases, last changed first. ?status=awaiting_review is the review queue; several: ?status=queued,running.
    q searches the patient's code or name."""
    stmt = _my_cases(p).order_by(Case.updated_at.desc(), Case.id)
    if status:
        stmt = stmt.where(Case.status.in_(status.split(",")))
    if q.strip():
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(_code_matches(q), Patient.full_name.ilike(like)))
    return _case_outs(db, db.execute(page.apply(db, stmt, response)).all())


@router.get("/cases/counts", response_model=dict[str, int])
def case_counts(p: Principal = Depends(doctor), db: Session = Depends(get_db)):
    """My cases per status, for the overview cards. Declared before /cases/{case_id}, which would take 'counts'."""
    sub = _my_cases(p).with_only_columns(Case.status).subquery()
    return {status: n for status, n in db.execute(select(sub.c.status, func.count()).group_by(sub.c.status))}


@router.get("/cases/{case_id}", response_model=CaseDetail)
def get_case(case_id: uuid.UUID, p: Principal = Depends(doctor), db: Session = Depends(get_db)):
    return _case_detail(db, _case(db, p, case_id))


@router.patch("/cases/{case_id}", response_model=CaseDetail)
def update_case(case_id: uuid.UUID, body: CaseIn, request: Request, p: Principal = Depends(doctor),
                db: Session = Depends(get_db)):
    """Fix a wrong study date or note. Once approved the patient sees the study date, so changing it needs the
    approval withdrawn first; the note stays editable (the patient never sees it)."""
    c = _case(db, p, case_id, lock=True)
    fields = body.model_dump(exclude_unset=True)
    if "study_date" in fields:
        fields["study_date"] = _study(fields["study_date"])
    # The page always sends both fields: compare values, and study dates by day (SQLite returns them without a zone).
    changed = sorted(k for k, v in fields.items()
                     if not (_same_day(c.study_date, v) if k == "study_date" else getattr(c, k) == v))
    if "study_date" in changed and _active_approval(db, c.id):
        raise HTTPException(409, "Withdraw the approval before changing the study date")
    for k in changed:
        setattr(c, k, fields[k])
    audit(db, request, "case.update", "case", actor_id=p.user.id, resource_id=str(c.id), detail={"fields": changed})
    db.commit()
    return _case_detail(db, c)


@router.post("/cases/{case_id}/delete", response_model=CaseOut)
def delete_case(case_id: uuid.UUID, body: CaseDeleteIn, request: Request, p: Principal = Depends(doctor),
                db: Session = Depends(get_db)):
    """Soft delete, like patients: images, masks and history stay on disk and in the database, and can be restored."""
    c = _case(db, p, case_id, lock=True)
    if db.scalar(select(func.count()).select_from(Job).where(Job.case_id == c.id, Job.state.in_(ACTIVE_JOB))):
        raise HTTPException(409, "A job is still queued or running for this case")
    if _active_approval(db, c.id):  # the patient can see it: withdrawing must be a deliberate, separate step
        raise HTTPException(409, "Withdraw the approval before deleting")
    c.deleted_at, c.delete_reason = datetime.now(timezone.utc), body.reason
    audit(db, request, "case.delete", "case", actor_id=p.user.id, resource_id=str(c.id), detail={"reason": body.reason})
    db.commit()
    return _case_outs(db, [(c, db.get(Patient, c.patient_id).code)])[0]


@router.post("/cases/{case_id}/restore", response_model=CaseOut)
def restore_case(case_id: uuid.UUID, request: Request, p: Principal = Depends(doctor), db: Session = Depends(get_db)):
    c = db.get(Case, case_id)
    pt = db.get(Patient, c.patient_id) if c else None
    if c is None or c.owner_id != p.user.id or c.deleted_at is None or pt.deleted_at is not None:
        raise HTTPException(404, "Deleted case not found")
    c.deleted_at, c.delete_reason = None, None
    audit(db, request, "case.restore", "case", actor_id=p.user.id, resource_id=str(c.id))
    db.commit()
    return _case_outs(db, [(c, pt.code)])[0]


@router.put("/cases/{case_id}/volumes/{modality}", response_model=CaseDetail)
def upload_volume(case_id: uuid.UUID, modality: str, request: Request, file: UploadFile = File(...),
                  p: Principal = Depends(doctor), db: Session = Depends(get_db)):
    if modality not in MODALITIES:
        raise HTTPException(404, "Unknown sequence")
    c = _case(db, p, case_id, lock=True)
    if _inputs_locked(db, c):
        raise HTTPException(409, "Images are locked after the AI ran; create a new case for new images")
    settings = system_settings(db)
    if settings.storage_quota_gb:
        # shortcut: checked before the upload, so the last file may pass the quota by its own size; fine for a soft limit
        used = db.scalar(select(func.coalesce(func.sum(Volume.size_bytes), 0)))
        if used >= settings.storage_quota_gb * 2**30:
            raise HTTPException(507, "Storage quota reached; ask the administrator")
    # DWI and ADC come from the same acquisition: the model needs them on one grid. FLAIR is resampled later.
    partner = {"dwi": "adc", "adc": "dwi"}.get(modality)
    other = db.scalar(select(Volume).where(Volume.case_id == c.id, Volume.modality == partner)) if partner else None

    def same_grid(shape, affine):
        if other is None:
            return
        other_img = nib.load(other.path)
        if list(other_img.shape[:3]) != shape or not np.allclose(other_img.affine, affine, atol=1e-3):
            raise HTTPException(400, f"{modality.upper()} is not on the same grid as {partner.upper()}")

    path, sha, size, shape, spacing, affine = save_nifti_upload(file, case_dir(c.id) / "inputs", modality, same_grid,
                                                                max_bytes=settings.max_upload_mb * 2**20)

    vol = db.scalar(select(Volume).where(Volume.case_id == c.id, Volume.modality == modality))
    if vol is None:
        vol = Volume(case_id=c.id, modality=modality)
        db.add(vol)
    vol.path, vol.sha256, vol.size_bytes = str(path), sha, size
    vol.shape, vol.spacing_mm, vol.uploaded_by = shape, spacing, p.user.id
    vol.uploaded_at = datetime.now(timezone.utc)
    db.flush()
    have = set(db.scalars(select(Volume.modality).where(Volume.case_id == c.id)))
    c.status = CaseStatus.ready if {"dwi", "adc"} <= have else CaseStatus.draft
    audit(db, request, "case.upload", "case", actor_id=p.user.id, resource_id=str(c.id),
          detail={"modality": modality, "sha256": sha, "shape": shape})
    db.commit()
    return _case_detail(db, c)


@router.get("/cases/{case_id}/volumes/{modality}/file")
def volume_file(case_id: uuid.UUID, modality: str, p: Principal = Depends(doctor), db: Session = Depends(get_db)):
    c = _case(db, p, case_id)
    vol = db.scalar(select(Volume).where(Volume.case_id == c.id, Volume.modality == modality))
    if vol is None:
        raise HTTPException(404, "Not uploaded")
    return FileResponse(vol.path, media_type="application/octet-stream", filename=f"{modality}{''.join(_suffixes(vol.path))}")


def _suffixes(path: str) -> list[str]:
    return [".nii.gz"] if path.endswith(".nii.gz") else [".nii"]


# ---------- models and jobs ----------

@router.get("/models", response_model=list[ModelOut])
def list_models(_: Principal = Depends(doctor), db: Session = Depends(get_db)):
    return db.scalars(select(ModelEntry).order_by(ModelEntry.is_default.desc(), ModelEntry.name)).all()


@router.post("/cases/{case_id}/jobs", response_model=JobOut, status_code=202)
def start_job(case_id: uuid.UUID, body: JobIn, request: Request, p: Principal = Depends(doctor),
              db: Session = Depends(get_db)):
    c = _case(db, p, case_id, lock=True)
    if not system_settings(db).accept_jobs:  # running and queued jobs are left alone
        raise HTTPException(409, "New AI jobs are paused by the administrator")
    model = db.get(ModelEntry, body.model_name)
    if model is None or not model.available:
        raise HTTPException(400, "Model not available on the worker")
    have = set(db.scalars(select(Volume.modality).where(Volume.case_id == c.id)))
    missing = [m for m in model.required if m not in have]
    if missing:
        raise HTTPException(400, f"Upload first: {', '.join(m.upper() for m in missing)}")
    if db.scalar(select(func.count()).select_from(Job).where(Job.case_id == c.id, Job.state.in_(ACTIVE_JOB))):
        raise HTTPException(409, "A job is already queued or running for this case")
    if _active_approval(db, c.id):
        raise HTTPException(409, "Withdraw the approval before running the AI again")
    job = Job(case_id=c.id, model_name=model.name, created_by=p.user.id)
    db.add(job)
    c.status = CaseStatus.queued
    db.flush()
    audit(db, request, "job.create", "job", actor_id=p.user.id, resource_id=str(job.id), detail={"model": model.name})
    db.commit()
    return job


@router.get("/jobs/{job_id}", response_model=JobOut)
def get_job(job_id: uuid.UUID, p: Principal = Depends(doctor), db: Session = Depends(get_db)):
    job = db.get(Job, job_id)
    if job is None:
        raise HTTPException(404, "Job not found")
    _case(db, p, job.case_id)  # ownership
    return job


@router.post("/jobs/{job_id}/cancel", response_model=JobOut)
def cancel_job(job_id: uuid.UUID, request: Request, p: Principal = Depends(doctor), db: Session = Depends(get_db)):
    job = db.scalar(select(Job).where(Job.id == job_id).with_for_update())
    if job is None:
        raise HTTPException(404, "Job not found")
    c = _case(db, p, job.case_id)
    if job.state != JobState.queued:
        raise HTTPException(409, "Only a queued job can be cancelled")  # a GPU run cannot be stopped midway
    job.state, job.finished_at = JobState.cancelled, datetime.now(timezone.utc)
    has_masks = db.scalar(select(func.count()).select_from(MaskVersion).where(MaskVersion.case_id == c.id))
    c.status = CaseStatus.awaiting_review if has_masks else CaseStatus.ready
    audit(db, request, "job.cancel", "job", actor_id=p.user.id, resource_id=str(job.id))
    db.commit()
    return job


# ---------- masks and approval ----------

@router.get("/masks/{mask_id}/file")
def mask_file(mask_id: uuid.UUID, p: Principal = Depends(doctor), db: Session = Depends(get_db)):
    m = db.get(MaskVersion, mask_id)
    if m is None or m.deleted_at is not None:
        raise HTTPException(404, "Mask not found")
    _case(db, p, m.case_id)
    return send_mask(m.path, f"mask_v{m.version_no}.nii.gz")


@router.get("/cases/{case_id}/regions/file")
def regions_file(case_id: uuid.UUID, p: Principal = Depends(doctor), db: Session = Depends(get_db)):
    """The study's atlas region map (made by the AI run on the DWI grid; images are locked after it), for per-lesion regions."""
    path = case_dir(_case(db, p, case_id).id) / "regions.nii.gz"
    if not path.is_file():
        raise HTTPException(404, "No region map for this study")
    return FileResponse(path, media_type="application/gzip", filename="regions.nii.gz")


@router.post("/cases/{case_id}/masks", response_model=MaskOut, status_code=201)
def save_edited_mask(case_id: uuid.UUID, request: Request, file: UploadFile = File(...), note: str | None = Form(None),
                     p: Principal = Depends(doctor), db: Session = Depends(get_db)):
    """A doctor's edit becomes a new version; the worker recomputes its volume and brain regions (job 'recompute')."""
    c = _case(db, p, case_id, lock=True)
    if _active_approval(db, c.id):
        raise HTTPException(409, "Withdraw the approval before editing")
    if db.scalar(select(func.count()).select_from(Job).where(Job.case_id == c.id, Job.state.in_(ACTIVE_JOB))):
        raise HTTPException(409, "Wait for the running job to finish")
    dwi = db.scalar(select(Volume).where(Volume.case_id == c.id, Volume.modality == "dwi"))
    if dwi is None or not db.scalar(select(func.count()).select_from(MaskVersion).where(MaskVersion.case_id == c.id)):
        raise HTTPException(409, "Run the AI first; edits start from an existing mask")
    dwi_img = nib.load(dwi.path)

    def same_grid_as_dwi(shape, affine):
        if list(dwi_img.shape[:3]) != shape or not np.allclose(dwi_img.affine, affine, atol=1e-2):
            raise HTTPException(400, "The edited mask is not on the DWI grid")

    version_no = (db.scalar(select(func.max(MaskVersion.version_no)).where(MaskVersion.case_id == c.id)) or 0) + 1
    mask_id = uuid.uuid4()
    path, *_ = save_nifti_upload(file, case_dir(c.id) / "masks", f"v{version_no}_{mask_id.hex[:8]}", same_grid_as_dwi)
    m = MaskVersion(id=mask_id, case_id=c.id, version_no=version_no, source=MaskSource.doctor, created_by=p.user.id,
                    path=str(path), stats={"pending": True}, note=(note or "").strip()[:1000] or None)
    db.add(m)
    db.add(Job(case_id=c.id, kind=JobKind.recompute, model_name=f"v{version_no}", created_by=p.user.id))
    audit(db, request, "mask.edit", "case", actor_id=p.user.id, resource_id=str(c.id), detail={"version": version_no})
    db.commit()
    return m


@router.post("/cases/{case_id}/approve", response_model=CaseDetail)
def approve(case_id: uuid.UUID, body: ApproveIn, request: Request, p: Principal = Depends(doctor),
            db: Session = Depends(get_db)):
    c = _case(db, p, case_id, lock=True)
    m = db.get(MaskVersion, body.mask_version_id)
    if m is None or m.case_id != c.id or m.deleted_at is not None:
        raise HTTPException(400, "Mask version does not belong to this case")
    if m.stats.get("pending"):  # an edit whose recompute has not finished (or failed): patients would see no numbers
        raise HTTPException(409, "This version's volume and regions are not computed yet")
    if _active_approval(db, c.id):
        raise HTTPException(409, "Already approved; withdraw first")
    if db.scalar(select(func.count()).select_from(Job).where(Job.case_id == c.id, Job.state.in_(ACTIVE_JOB))):
        raise HTTPException(409, "Wait for the running job to finish")
    db.add(Approval(case_id=c.id, mask_version_id=m.id, approved_by=p.user.id,
                    patient_note=body.patient_note, show_functions=body.show_functions))
    c.status = CaseStatus.approved
    audit(db, request, "case.approve", "case", actor_id=p.user.id, resource_id=str(c.id),
          detail={"mask_version": m.version_no})
    db.commit()
    return _case_detail(db, c)


@router.post("/cases/{case_id}/unapprove", response_model=CaseDetail)
def unapprove(case_id: uuid.UUID, request: Request, p: Principal = Depends(doctor), db: Session = Depends(get_db)):
    c = _case(db, p, case_id, lock=True)
    a = _active_approval(db, c.id)
    if a is None:
        raise HTTPException(409, "Not approved")
    a.revoked_at, a.revoked_by = datetime.now(timezone.utc), p.user.id
    c.status = CaseStatus.awaiting_review
    audit(db, request, "case.unapprove", "case", actor_id=p.user.id, resource_id=str(c.id))
    db.commit()
    return _case_detail(db, c)
