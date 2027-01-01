"""Request dependencies: DB session, current user from the Bearer token, role checks, audit log."""

from collections.abc import Iterator
from dataclasses import dataclass
from datetime import datetime, timezone
import uuid

from fastapi import Depends, HTTPException, Query, Request, Response
import jwt
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db import SessionLocal
from app.models import AuditEvent, AuthSession, Role, SystemSettings, User
from app.security import decode_access_token


def get_db() -> Iterator[Session]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


class Page:
    """?limit=&offset= on a list endpoint. The body stays a plain list (older callers keep working);
    the total goes in the X-Total-Count header, so a caller can tell when there is more than one page."""

    def __init__(self, limit: int = Query(100, ge=1, le=100), offset: int = Query(0, ge=0)):
        self.limit, self.offset = limit, offset  # no limit sent = the largest page, never the whole table

    def apply(self, db: Session, stmt, response: Response):
        response.headers["X-Total-Count"] = str(db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery())))
        return stmt.limit(self.limit).offset(self.offset)


def system_settings(db: Session) -> SystemSettings:
    """The settings row; created with the defaults on first use."""
    s = db.get(SystemSettings, 1)
    if s is None:
        s = SystemSettings(id=1, accept_jobs=True, max_upload_mb=600, version=1)
        db.add(s)
        db.flush()
    return s


def client_ip(request: Request) -> str:
    # nginx sets X-Forwarded-For; only trust its first hop because the API port is not published.
    forwarded = request.headers.get("x-forwarded-for")
    return (forwarded.split(",")[0].strip() if forwarded else None) or (request.client.host if request.client else "unknown")


def audit(db: Session, request: Request, action: str, resource_type: str, outcome: str = "success",
          actor_id: uuid.UUID | None = None, resource_id: str | None = None, detail: dict | None = None) -> None:
    db.add(AuditEvent(actor_id=actor_id, action=action, resource_type=resource_type, resource_id=resource_id,
                      outcome=outcome, ip_address=client_ip(request), detail=detail))


@dataclass
class Principal:
    user: User
    session_id: uuid.UUID


def _principal(request: Request, db: Session) -> Principal:
    header = request.headers.get("authorization", "")
    if not header.lower().startswith("bearer "):
        raise HTTPException(401, "Not authenticated", headers={"WWW-Authenticate": "Bearer"})
    try:
        claims = decode_access_token(header[7:])
    except jwt.PyJWTError:
        raise HTTPException(401, "Invalid or expired token", headers={"WWW-Authenticate": "Bearer"})
    # The session lookup makes logout, password change and account lock take effect immediately.
    session = db.get(AuthSession, uuid.UUID(claims["sid"]))
    now = datetime.now(timezone.utc)
    if session is None or session.revoked_at is not None or _aware(session.expires_at) <= now:
        raise HTTPException(401, "Session ended", headers={"WWW-Authenticate": "Bearer"})
    user = db.get(User, uuid.UUID(claims["sub"]))
    if user is None or not user.is_active:
        raise HTTPException(401, "Account disabled", headers={"WWW-Authenticate": "Bearer"})
    return Principal(user, session.id)


def _aware(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)  # SQLite returns naive datetimes


def current_principal_any(request: Request, db: Session = Depends(get_db)) -> Principal:
    """Authenticated, even if the password must still be changed (for /me, change-password, logout)."""
    return _principal(request, db)


def current_principal(request: Request, db: Session = Depends(get_db)) -> Principal:
    p = _principal(request, db)
    if p.user.must_change_password:
        raise HTTPException(403, "Password change required")
    return p


def require_roles(*roles: Role):
    def check(p: Principal = Depends(current_principal)) -> Principal:
        if p.user.role not in roles:
            raise HTTPException(403, "Forbidden")
        return p
    return check
