"""Admin: user accounts, the audit log and job/model monitoring. Accounts are only created here (no self sign-up)."""

from datetime import datetime, timezone
import uuid

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.deps import Principal, audit, get_db, require_roles
from app.models import AuditEvent, AuthSession, Evaluation, EvaluationSet, Job, ModelEntry, User
from app.schemas import AuditEventOut, UserCreatedOut, UserCreateIn, UserOut, UserUpdateIn
from app.security import hash_password, temporary_password

router = APIRouter(prefix="/api/v1/admin", tags=["admin"])
admin_only = require_roles("admin")


def _revoke_all(db: Session, user_id: uuid.UUID, reason: str) -> None:
    db.execute(update(AuthSession).where(AuthSession.user_id == user_id, AuthSession.revoked_at.is_(None))
               .values(revoked_at=datetime.now(timezone.utc), revoke_reason=reason))


def _get_user(db: Session, user_id: uuid.UUID) -> User:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(404, "User not found")
    return user


@router.get("/users", response_model=list[UserOut])
def list_users(_: Principal = Depends(admin_only), db: Session = Depends(get_db)):
    return db.scalars(select(User).order_by(User.role, User.username)).all()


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
    if user.id == p.user.id and (body.is_active is False or (body.role and body.role != "admin")):
        raise HTTPException(400, "You cannot disable or demote your own account")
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
def audit_events(limit: int = 100, offset: int = 0, _: Principal = Depends(admin_only), db: Session = Depends(get_db)):
    limit = max(1, min(limit, 500))
    return db.scalars(select(AuditEvent).order_by(AuditEvent.created_at.desc()).limit(limit).offset(max(0, offset))).all()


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
            w["running" if j.state == "running" else "done"] += 1

    sets = {s.name: s.label for s in db.scalars(select(EvaluationSet))}
    scored = {name: {"set": sets.get(set_name, set_name), "n": summary["n"], "dice_mean": summary["dice_mean"]}
              for name, set_name, summary in db.execute(
                  select(Evaluation.model_name, Evaluation.set_name, Evaluation.summary)
                  .where(Evaluation.state == "succeeded").order_by(Evaluation.created_at))}  # the latest one wins
    models = []
    for m in db.scalars(select(ModelEntry).order_by(ModelEntry.is_default.desc(), ModelEntry.name)):
        runs = per_model.get(m.name, [])
        times = [secs(j) for j in runs if j.state == "succeeded" and secs(j) is not None]
        models.append({
            "name": m.name, "label": m.label, "available": m.available, "is_default": m.is_default,
            "modalities": m.modalities, "metrics": (m.info or {}).get("metrics"),
            "provenance": (m.info or {}).get("provenance"), "evaluation": scored.get(m.name),
            "runs": len(runs), "succeeded": sum(j.state == "succeeded" for j in runs),
            "failed": sum(j.state == "failed" for j in runs),
            "avg_seconds": round(sum(times) / len(times), 1) if times else None,
        })

    return {
        "counts": counts,
        "stale": sum(j.state == "running" and j.lease_expires_at is not None and j.lease_expires_at < now for j in jobs),
        "workers": sorted(workers.values(), key=lambda w: w["last_seen"] or now, reverse=True),
        "models": models,
        "recent": [{"id": j.id, "case_id": j.case_id, "model_name": j.model_name, "state": j.state, "stage": j.stage,
                    "error": j.error, "worker_id": j.worker_id, "created_at": j.created_at, "seconds": secs(j)}
                   for j in jobs[:50]],
    }


ACTIVE = ("queued", "running")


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
                   .values(state="cancelled", finished_at=datetime.now(timezone.utc))).rowcount
    audit(db, request, "admin.evaluation_cancel", "evaluation", actor_id=p.user.id, detail={"cancelled": n})
    db.commit()
    return {"cancelled": n}
