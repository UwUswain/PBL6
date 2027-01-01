"""Admin: user accounts, the audit log and job/model monitoring. Accounts are only created here (no self sign-up)."""

from datetime import date, datetime, timedelta, timezone
import shutil
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select, update
from sqlalchemy.orm import Session, aliased

from app.deps import Page, Principal, audit, get_db, require_roles, system_settings
from app.models import (Approval, AuditEvent, AuthSession, Case, Evaluation, EvaluationSet, Job, JobState, ModelEntry, Patient,
                        Role, SystemSettings, User, Volume)
from app.storage import DATA_DIR, MAX_UPLOAD_BYTES
from app.schemas import AuditEventOut, UserCreatedOut, UserCreateIn, UserOut, UserUpdateIn
from app.security import hash_password, temporary_password

router = APIRouter(prefix="/api/v1/admin", tags=["admin"])
admin_only = require_roles(Role.admin)


def _revoke_all(db: Session, user_id: uuid.UUID, reason: str) -> None:
    db.execute(update(AuthSession).where(AuthSession.user_id == user_id, AuthSession.revoked_at.is_(None))
               .values(revoked_at=datetime.now(timezone.utc), revoke_reason=reason))


def _get_user(db: Session, user_id: uuid.UUID) -> User:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(404, "User not found")
    return user


@router.get("/users", response_model=list[UserOut])
def list_users(response: Response, q: str = "", role: Role | None = None,
               active: bool | None = None, page: Page = Depends(), _: Principal = Depends(admin_only),
               db: Session = Depends(get_db)):
    """q matches username or display name; role and active narrow it down."""
    stmt = select(User).order_by(User.role, User.username)
    if q.strip():
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(User.username.ilike(like), User.display_name.ilike(like)))
    if role:
        stmt = stmt.where(User.role == role)
    if active is not None:
        stmt = stmt.where(User.is_active == active)
    return db.scalars(page.apply(db, stmt, response)).all()


@router.post("/users", response_model=UserCreatedOut, status_code=201)
def create_user(body: UserCreateIn, request: Request, p: Principal = Depends(admin_only), db: Session = Depends(get_db)):
    username = body.username.lower()
    if db.scalar(select(User.id).where(User.username == username)):
        raise HTTPException(409, "Username already exists")
    temp = temporary_password()
    user = User(username=username, display_name=body.display_name.strip(), role=body.role,
                password_hash=hash_password(temp), must_change_password=True)
    db.add(user)
    db.flush()
    audit(db, request, "admin.user_create", "user", actor_id=p.user.id, resource_id=str(user.id),
          detail={"username": username, "role": body.role})
    db.commit()
    return UserCreatedOut(user=UserOut.model_validate(user), temporary_password=temp)


@router.patch("/users/{user_id}", response_model=UserOut)
def update_user(user_id: uuid.UUID, body: UserUpdateIn, request: Request, p: Principal = Depends(admin_only),
                db: Session = Depends(get_db)):
    user = _get_user(db, user_id)
    if user.id == p.user.id and (body.is_active is False or (body.role and body.role != Role.admin)):
        raise HTTPException(400, "You cannot disable or demote your own account")
    if body.role and body.role != user.role and Role.patient in (body.role, user.role):
        # A patient promoted to staff would see clinical data; a staff account turned patient has no record.
        raise HTTPException(400, "Patient accounts cannot change role")
    changes = body.model_dump(exclude_none=True)
    for field, value in changes.items():
        setattr(user, field, value)
    if body.is_active is False:
        _revoke_all(db, user.id, "account_disabled")
    audit(db, request, "admin.user_update", "user", actor_id=p.user.id, resource_id=str(user.id), detail=changes)
    db.commit()
    return user


@router.post("/users/{user_id}/reset-password", response_model=UserCreatedOut)
def reset_password(user_id: uuid.UUID, request: Request, p: Principal = Depends(admin_only), db: Session = Depends(get_db)):
    user = _get_user(db, user_id)
    temp = temporary_password()
    user.password_hash = hash_password(temp)
    user.must_change_password = True
    _revoke_all(db, user.id, "password_reset")
    audit(db, request, "admin.password_reset", "user", actor_id=p.user.id, resource_id=str(user.id))
    db.commit()
    return UserCreatedOut(user=UserOut.model_validate(user), temporary_password=temp)


@router.get("/audit-events", response_model=list[AuditEventOut])
def audit_events(response: Response, limit: int = 100, offset: int = 0, actor: str = "", action: str = "",
                 outcome: str | None = Query(None, pattern=r"^(success|failure)$"),
                 date_from: date | None = None, date_to: date | None = None,
                 _: Principal = Depends(admin_only), db: Session = Depends(get_db)):
    """Newest first. actor: username (contains); action: prefix such as "case." or "auth.login";
    date_from/date_to: whole days in UTC, both included. Total matching rows in X-Total-Count."""
    limit = max(1, min(limit, 500))
    who = aliased(User)
    stmt = (select(AuditEvent, who.username).outerjoin(who, who.id == AuditEvent.actor_id)
            .order_by(AuditEvent.created_at.desc(), AuditEvent.id))
    if actor.strip():
        stmt = stmt.where(who.username.ilike(f"%{actor.strip()}%"))
    if action.strip():
        stmt = stmt.where(AuditEvent.action.startswith(action.strip()))
    if outcome:
        stmt = stmt.where(AuditEvent.outcome == outcome)
    if date_from:
        stmt = stmt.where(AuditEvent.created_at >= datetime.combine(date_from, datetime.min.time(), timezone.utc))
    if date_to:
        stmt = stmt.where(AuditEvent.created_at < datetime.combine(date_to + timedelta(days=1), datetime.min.time(), timezone.utc))
    response.headers["X-Total-Count"] = str(db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery())))
    rows = db.execute(stmt.limit(limit).offset(max(0, offset))).all()
    return [AuditEventOut(**AuditEventOut.model_validate(e).model_dump(exclude={"actor_username"}), actor_username=name)
            for e, name in rows]


@router.get("/audit-actions", response_model=list[str])
def audit_actions(_: Principal = Depends(admin_only), db: Session = Depends(get_db)):
    """Distinct action names, for the filter's drop-down."""
    return db.scalars(select(AuditEvent.action).distinct().order_by(AuditEvent.action)).all()


# ---------- overview (D1) ----------

@router.get("/overview")
def overview(_: Principal = Depends(admin_only), db: Session = Depends(get_db)):
    """Counts only, never names or codes: the admin does not see clinical data."""
    now = datetime.now(timezone.utc)
    users: dict[str, dict[str, int]] = {}
    for role, is_active, n in db.execute(select(User.role, User.is_active, func.count()).group_by(User.role, User.is_active)):
        users.setdefault(role, {"active": 0, "disabled": 0})["active" if is_active else "disabled"] += n
    live_cases = (select(Case.status).join(Patient, Patient.id == Case.patient_id)
                  .where(Case.deleted_at.is_(None), Patient.deleted_at.is_(None)).subquery())
    cases = {s: n for s, n in db.execute(select(live_cases.c.status, func.count()).group_by(live_cases.c.status))}
    jobs_now = {s: n for s, n in db.execute(select(Job.state, func.count()).where(Job.state.in_(ACTIVE))
                                             .group_by(Job.state))}
    day = now - timedelta(days=1)
    jobs_24h = {s: n for s, n in db.execute(select(Job.state, func.count()).where(Job.finished_at >= day).group_by(Job.state))}
    seen = [db.scalar(select(func.max(Job.started_at))), db.scalar(select(func.max(Job.finished_at))),
            db.scalar(select(func.max(ModelEntry.updated_at)))]
    seen = [s.replace(tzinfo=s.tzinfo or timezone.utc) for s in seen if s]
    try:
        disk = shutil.disk_usage(DATA_DIR)
        disk_out = {"total_bytes": disk.total, "free_bytes": disk.free}
    except OSError:
        disk_out = None
    settings = system_settings(db)
    return {
        "users": users,
        "patients": db.scalar(select(func.count()).select_from(Patient).where(Patient.deleted_at.is_(None))),
        "patient_accounts": db.scalar(select(func.count()).select_from(Patient)
                                      .where(Patient.deleted_at.is_(None), Patient.user_id.is_not(None))),
        "cases": cases,
        "approved_visible": db.scalar(select(func.count()).select_from(Approval).where(Approval.revoked_at.is_(None))),
        "jobs_now": jobs_now,
        "jobs_24h": jobs_24h,
        # shortcut: the worker sends no heartbeat, so this is its last trace (a job or its start-up); idle looks old
        "worker_last_seen": max(seen) if seen else None,
        "models_available": db.scalar(select(func.count()).select_from(ModelEntry).where(ModelEntry.available)),
        "uploads_bytes": db.scalar(select(func.coalesce(func.sum(Volume.size_bytes), 0))),
        "disk": disk_out,
        "settings": {"accept_jobs": settings.accept_jobs, "storage_quota_gb": settings.storage_quota_gb},
    }


# ---------- settings (D2) ----------

class SettingsIn(BaseModel):
    accept_jobs: bool
    max_upload_mb: int = Field(ge=1, le=MAX_UPLOAD_BYTES // 2**20)
    storage_quota_gb: int | None = Field(default=None, ge=1, le=100_000)
    version: int  # the version the admin loaded; a newer one in the database means someone else saved meanwhile


def _settings_out(db: Session, s: SystemSettings) -> dict:
    by = db.get(User, s.updated_by) if s.updated_by else None
    return {"accept_jobs": s.accept_jobs, "max_upload_mb": s.max_upload_mb, "storage_quota_gb": s.storage_quota_gb,
            "version": s.version, "updated_at": s.updated_at, "updated_by": by.username if by else None,
            "max_upload_mb_limit": MAX_UPLOAD_BYTES // 2**20}


@router.get("/settings")
def get_settings(_: Principal = Depends(admin_only), db: Session = Depends(get_db)):
    s = system_settings(db)
    db.commit()
    return _settings_out(db, s)


@router.put("/settings")
def put_settings(body: SettingsIn, request: Request, p: Principal = Depends(admin_only), db: Session = Depends(get_db)):
    s = system_settings(db)
    db.commit()
    fields = body.model_dump(exclude={"version"})
    changed = {k: v for k, v in fields.items() if getattr(s, k) != v}
    # Compare-and-set in one statement: of two saves based on the same version, exactly one matches.
    n = db.execute(update(SystemSettings).where(SystemSettings.id == 1, SystemSettings.version == body.version)
                   .values(**fields, version=body.version + 1, updated_at=datetime.now(timezone.utc), updated_by=p.user.id)
                   ).rowcount
    if n == 0:
        db.rollback()
        raise HTTPException(409, "Settings were changed by another administrator; reload to see them")
    audit(db, request, "admin.settings_update", "settings", actor_id=p.user.id, detail=changed)
    db.commit()
    db.refresh(s)
    return _settings_out(db, s)


@router.get("/monitor")
def monitor(_: Principal = Depends(admin_only), db: Session = Depends(get_db)):
    """Queue state, workers seen in jobs, and per-model run statistics next to the validation metrics."""
    # shortcut: aggregates the last 2000 jobs in Python (works on SQLite and Postgres); move to SQL if jobs grow large
    jobs = db.scalars(select(Job).order_by(Job.created_at.desc()).limit(2000)).all()
    now = datetime.now(timezone.utc)
    secs = lambda j: (j.finished_at - j.started_at).total_seconds() if j.started_at and j.finished_at else None

    counts: dict[str, int] = {}
    workers: dict[str, dict] = {}
    per_model: dict[str, list[Job]] = {}
    for j in jobs:
        counts[j.state] = counts.get(j.state, 0) + 1
        per_model.setdefault(j.model_name, []).append(j)
        if j.worker_id:
            w = workers.setdefault(j.worker_id, {"worker_id": j.worker_id, "last_seen": None, "running": 0, "done": 0})
            seen = max(filter(None, [j.started_at, j.finished_at]), default=None)
            if seen and (w["last_seen"] is None or seen > w["last_seen"]):
                w["last_seen"] = seen
            w["running" if j.state == JobState.running else "done"] += 1

    sets = {s.name: s.label for s in db.scalars(select(EvaluationSet))}
    scored = {name: {"set": sets.get(set_name, set_name), "n": summary["n"], "dice_mean": summary["dice_mean"]}
              for name, set_name, summary in db.execute(
                  select(Evaluation.model_name, Evaluation.set_name, Evaluation.summary)
                  .where(Evaluation.state == JobState.succeeded).order_by(Evaluation.created_at))}  # the latest one wins
    models = []
    for m in db.scalars(select(ModelEntry).order_by(ModelEntry.is_default.desc(), ModelEntry.name)):
        runs = per_model.get(m.name, [])
        times = [secs(j) for j in runs if j.state == JobState.succeeded and secs(j) is not None]
        models.append({
            "name": m.name, "label": m.label, "available": m.available, "is_default": m.is_default,
            "modalities": m.modalities, "metrics": (m.info or {}).get("metrics"),
            "provenance": (m.info or {}).get("provenance"), "evaluation": scored.get(m.name),
            "runs": len(runs), "succeeded": sum(j.state == JobState.succeeded for j in runs),
            "failed": sum(j.state == JobState.failed for j in runs),
            "avg_seconds": round(sum(times) / len(times), 1) if times else None,
        })

    return {
        "counts": counts,
        "stale": sum(j.state == JobState.running and j.lease_expires_at is not None and j.lease_expires_at < now for j in jobs),
        "workers": sorted(workers.values(), key=lambda w: w["last_seen"] or now, reverse=True),
        "models": models,
        "recent": [{"id": j.id, "case_id": j.case_id, "model_name": j.model_name, "state": j.state, "stage": j.stage,
                    "error": j.error, "worker_id": j.worker_id, "created_at": j.created_at, "seconds": secs(j)}
                   for j in jobs[:50]],
    }


ACTIVE = (JobState.queued, JobState.running)


class EvaluationIn(BaseModel):
    set_name: str = Field(max_length=64)
    model_names: list[str] = Field(min_length=1, max_length=50)


@router.get("/evaluations")
def list_evaluations(_: Principal = Depends(admin_only), db: Session = Depends(get_db)):
    """Test sets, models, and the latest run of every (set, model) pair."""
    latest: dict[tuple[str, str], Evaluation] = {}
    for e in db.scalars(select(Evaluation).order_by(Evaluation.created_at)):
        latest[e.set_name, e.model_name] = e
    return {
        "sets": [{"name": s.name, "label": s.label, "case_count": s.case_count}
                 for s in db.scalars(select(EvaluationSet).order_by(EvaluationSet.name))],
        "models": [{"name": m.name, "label": m.label, "available": m.available, "is_default": m.is_default}
                   for m in db.scalars(select(ModelEntry).order_by(ModelEntry.name))],
        "runs": [{"id": e.id, "set_name": e.set_name, "model_name": e.model_name, "state": e.state, "done": len(e.cases),
                  "total": e.total, "checkpoints_used": e.checkpoints_used, "checkpoints_total": e.checkpoints_total,
                  "summary": e.summary, "error": e.error, "created_at": e.created_at, "finished_at": e.finished_at}
                 for e in latest.values()],
    }


@router.post("/evaluations", status_code=201)
def start_evaluations(body: EvaluationIn, request: Request, p: Principal = Depends(admin_only), db: Session = Depends(get_db)):
    test_set = db.get(EvaluationSet, body.set_name)
    if test_set is None or not test_set.case_count:
        raise HTTPException(404, "Test set not found or empty")
    names = list(dict.fromkeys(body.model_names))
    known = set(db.scalars(select(ModelEntry.name).where(ModelEntry.name.in_(names), ModelEntry.available)))
    if len(known) != len(names):
        raise HTTPException(400, "Unknown or unavailable model")
    active = set(db.scalars(select(Evaluation.model_name).where(
        Evaluation.set_name == test_set.name, Evaluation.state.in_(ACTIVE))))
    queued = [n for n in names if n not in active]
    if not queued:
        raise HTTPException(409, "These models are already being evaluated")
    for name in queued:
        db.add(Evaluation(set_name=test_set.name, model_name=name, created_by=p.user.id))
    audit(db, request, "admin.evaluation_start", "evaluation", actor_id=p.user.id,
          detail={"set": test_set.name, "models": queued})
    db.commit()
    return {"queued": queued}


@router.post("/evaluations/cancel")
def cancel_evaluations(request: Request, p: Principal = Depends(admin_only), db: Session = Depends(get_db)):
    """Stop everything queued or running; finished results stay."""
    n = db.execute(update(Evaluation).where(Evaluation.state.in_(ACTIVE))
                   .values(state=JobState.cancelled, finished_at=datetime.now(timezone.utc))).rowcount
    audit(db, request, "admin.evaluation_cancel", "evaluation", actor_id=p.user.id, detail={"cancelled": n})
    db.commit()
    return {"cancelled": n}
