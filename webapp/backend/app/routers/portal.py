"""Patient portal: a patient account sees only its own studies, only after a doctor approved them,
and only the approved mask version (never drafts, other versions or other patients)."""

from datetime import datetime
import uuid

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.deps import Principal, audit, get_db, require_roles
from app.models import Approval, Case, MaskSource, MaskVersion, Patient, Role, User, Volume
from app.routers.clinical import PatientContact, PatientOut, apply_update
from app.storage import send_mask

router = APIRouter(prefix="/api/v1/me", tags=["patient portal"])
patient_only = require_roles(Role.patient)
SHARED_STATS = ("volume_ml", "lesion_count", "hemisphere", "regions", "atlas_fit")
ATLAS_MIN_FIT = 0.8  # project software rule, same as the patient page and the PDF; not a clinical threshold


def _shared_stats(stats: dict) -> dict:
    out = {k: stats[k] for k in SHARED_STATS if k in stats}
    if not (out.get("atlas_fit") or 0) >= ATLAS_MIN_FIT:  # missing or low fit: region names could be wrong
        out.pop("regions", None)
    return out


class ResultOut(BaseModel):
    case_id: uuid.UUID
    study_date: datetime | None
    approved_at: datetime
    doctor_name: str
    patient_note: str | None
    show_functions: bool
    edited_by_doctor: bool
    stats: dict


def _me(db: Session, p: Principal) -> Patient:
    pt = db.scalar(select(Patient).where(Patient.user_id == p.user.id, Patient.deleted_at.is_(None)))
    if pt is None:
        raise HTTPException(404, "No patient record")
    return pt


@router.get("/profile", response_model=PatientOut)
def my_profile(p: Principal = Depends(patient_only), db: Session = Depends(get_db)):
    return _me(db, p)


@router.patch("/profile", response_model=PatientOut)
def update_my_profile(body: PatientContact, request: Request, p: Principal = Depends(patient_only),
                      db: Session = Depends(get_db)):
    """Contact details only; name, birth date and sex stay with the doctor."""
    pt = _me(db, p)
    apply_update(db, request, p.user.id, pt, body.model_dump(exclude_unset=True))
    return pt


def _approved(db: Session, p: Principal, case_id: uuid.UUID | None = None):
    """(case, approval, mask) rows for this patient's approved studies, newest first."""
    stmt = (select(Case, Approval, MaskVersion)
            .join(Patient, Patient.id == Case.patient_id)
            .join(Approval, (Approval.case_id == Case.id) & Approval.revoked_at.is_(None))
            .join(MaskVersion, MaskVersion.id == Approval.mask_version_id)
            .where(Patient.user_id == p.user.id, Patient.deleted_at.is_(None), Case.deleted_at.is_(None))
            .order_by(Approval.approved_at.desc()))
    if case_id is not None:
        stmt = stmt.where(Case.id == case_id)
    return db.execute(stmt).all()


def _out(db: Session, case: Case, approval: Approval, mask: MaskVersion) -> ResultOut:
    doctor = db.get(User, approval.approved_by)
    return ResultOut(case_id=case.id, study_date=case.study_date, approved_at=approval.approved_at,
                     doctor_name=doctor.display_name if doctor else "", patient_note=approval.patient_note,
                     show_functions=approval.show_functions, edited_by_doctor=mask.source == MaskSource.doctor,
                     stats=_shared_stats(mask.stats))


def _one(db: Session, p: Principal, case_id: uuid.UUID):
    rows = _approved(db, p, case_id)
    if not rows:
        raise HTTPException(404, "Result not found")  # not approved, withdrawn, or not this patient's
    return rows[0]


@router.get("/results", response_model=list[ResultOut])
def my_results(p: Principal = Depends(patient_only), db: Session = Depends(get_db)):
    return [_out(db, *row) for row in _approved(db, p)]


@router.get("/results/{case_id}", response_model=ResultOut)
def my_result(case_id: uuid.UUID, request: Request, p: Principal = Depends(patient_only), db: Session = Depends(get_db)):
    row = _one(db, p, case_id)
    audit(db, request, "patient.view_result", "case", actor_id=p.user.id, resource_id=str(case_id))
    db.commit()
    return _out(db, *row)


@router.get("/results/{case_id}/dwi")
def my_dwi(case_id: uuid.UUID, p: Principal = Depends(patient_only), db: Session = Depends(get_db)):
    case, _, _ = _one(db, p, case_id)
    vol = db.scalar(select(Volume).where(Volume.case_id == case.id, Volume.modality == "dwi"))
    if vol is None:
        raise HTTPException(404, "Image not found")
    return FileResponse(vol.path, media_type="application/octet-stream")


@router.get("/results/{case_id}/mask")
def my_mask(case_id: uuid.UUID, p: Principal = Depends(patient_only), db: Session = Depends(get_db)):
    _, _, mask = _one(db, p, case_id)
    return send_mask(mask.path, "mask.nii.gz")
