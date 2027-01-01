"""PBL6 platform API (phase 7). Run: uvicorn app.main:app (from webapp/backend)."""

from contextlib import asynccontextmanager
import logging

import shutil
import uuid

from fastapi import FastAPI, Request, Response
from fastapi.exception_handlers import http_exception_handler
from fastapi.responses import JSONResponse
from sqlalchemy import func, select, text
from starlette.exceptions import HTTPException as StarletteHTTPException

from app import config
from app.db import SessionLocal, engine
from app.errors import code_for
from app.models import Role, User
from app.routers import admin, auth, clinical, portal
from app.security import hash_password
from app.storage import DATA_DIR

log = logging.getLogger("pbl6")


def bootstrap_admin() -> None:
    """First start only: create the admin from BOOTSTRAP_ADMIN_* when the users table is empty."""
    if not (config.BOOTSTRAP_ADMIN_USERNAME and config.BOOTSTRAP_ADMIN_PASSWORD):
        return
    with SessionLocal() as db:
        if db.scalar(select(func.count()).select_from(User)):
            return
        db.add(User(username=config.BOOTSTRAP_ADMIN_USERNAME.lower(), display_name="Administrator", role=Role.admin,
                    password_hash=hash_password(config.BOOTSTRAP_ADMIN_PASSWORD), must_change_password=True))
        db.commit()
        log.warning("Bootstrap admin '%s' created; the password must be changed at first login.",
                    config.BOOTSTRAP_ADMIN_USERNAME)


@asynccontextmanager
async def lifespan(_: FastAPI):
    bootstrap_admin()
    yield


app = FastAPI(title="PBL6 Stroke Platform API", version="0.3.0", lifespan=lifespan)


@app.middleware("http")
async def no_store(request: Request, call_next):
    """API answers hold patient data (JSON and NIfTI files): keep them out of the browser's disk cache, which
    outlives sign-out on a shared or lost phone. FileResponse adds Last-Modified, which alone allows caching."""
    response = await call_next(request)
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response


@app.exception_handler(StarletteHTTPException)
async def http_error(request: Request, exc: StarletteHTTPException):
    """FastAPI's default answer plus a stable "code" (app/errors.py) next to the unchanged "detail"."""
    code = code_for(exc.detail) if isinstance(exc.detail, str) else None
    if code is None:
        return await http_exception_handler(request, exc)
    return JSONResponse({"detail": exc.detail, "code": code}, status_code=exc.status_code, headers=exc.headers)


app.include_router(auth.router)
app.include_router(admin.router)
app.include_router(clinical.router)
app.include_router(portal.router)


@app.get("/api/v1/health/live")
def live():
    return {"status": "ok"}


@app.get("/api/v1/health/ready")
def ready(response: Response):
    """503 with blocking_reasons until the database answers and image storage is writable; docker compose
    healthcheck uses this. Low disk space is reported as a warning only (reads still work)."""
    blocking, warnings = [], []
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
    except Exception as e:
        blocking.append(f"database unavailable: {type(e).__name__}")
    try:
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        probe = DATA_DIR / f".ready-{uuid.uuid4().hex}"
        probe.write_bytes(b"")
        probe.unlink()
        free = shutil.disk_usage(DATA_DIR).free
        if free < 2 * 2**30:
            warnings.append(f"low disk space: {free // 2**20} MB free")
    except OSError as e:
        blocking.append(f"image storage not writable: {type(e).__name__}")
    if blocking:
        response.status_code = 503
    return {"status": "not_ready" if blocking else "ready", "blocking_reasons": blocking, "warnings": warnings}
