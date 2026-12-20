import os
import threading
import json
import logging
import uuid
import time
from datetime import timedelta

import jwt
from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import select

from app.api.auth import router as auth_router, hasher
from app.api.analytics import router as analytics_router
from app.api.admin import router as admin_router
from app.api.quantum import router as quantum_router, solve_job
from app.api.etl import SOURCES, router as etl_router, start_run
from app.api.health import router as health_router
from app.api.events import router as events_router
from app.api.reports import router as reports_router
from app.db import engine, etl_runs, init_db, now, quantum_jobs, request_logs, users

app = FastAPI(title="GlobalPulse API")
app.add_middleware(CORSMiddleware, allow_origins=os.getenv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(","), allow_methods=["GET", "POST", "PUT", "DELETE"], allow_headers=["Authorization", "Content-Type", "X-Request-ID"])


@app.middleware("http")
async def request_log(request: Request, call_next):
    request_id = request.headers.get("X-Request-ID") or str(uuid.uuid4())
    request.state.request_id = request_id
    started = time.monotonic()
    try:
        response = await call_next(request)
    except Exception:
        logging.getLogger("globalpulse").exception(json.dumps({"request_id": request_id, "path": request.url.path, "event": "request_failed"}))
        raise
    response.headers["X-Request-ID"] = request_id
    user_id = None
    try:
        token = request.headers.get("Authorization", "").removeprefix("Bearer ")
        if token and os.getenv("JWT_SECRET"):
            user_id = int(jwt.decode(token, os.environ["JWT_SECRET"], algorithms=["HS256"])["sub"])
    except (jwt.PyJWTError, ValueError, KeyError):
        pass
    try:
        with engine.begin() as connection:
            connection.execute(request_logs.insert().values(request_id=request_id, path=request.url.path, method=request.method,
                                                             status=response.status_code, user_id=user_id,
                                                             duration_ms=(time.monotonic() - started) * 1000, created_at=now()))
    except Exception:
        logging.getLogger("globalpulse").exception(json.dumps({"request_id": request_id, "event": "usage_log_failed"}))
    logging.getLogger("globalpulse").info(json.dumps({"request_id": request_id, "path": request.url.path, "method": request.method, "status": response.status_code}))
    return response


@app.exception_handler(HTTPException)
async def http_error(request: Request, error: HTTPException):
    return JSONResponse({"error": {"code": error.status_code, "message": error.detail}}, status_code=error.status_code)


@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, error: RequestValidationError):
    return JSONResponse({"error": {"code": 422, "message": "Invalid request", "details": error.errors()}}, status_code=422)


@app.exception_handler(Exception)
async def unexpected_error(request: Request, error: Exception):
    logging.getLogger("globalpulse").exception(json.dumps({"request_id": getattr(request.state, "request_id", None), "path": request.url.path, "event": "unexpected_error"}))
    return JSONResponse({"error": {"code": 500, "message": "Internal server error"}}, status_code=500)
app.include_router(auth_router)
app.include_router(analytics_router)
app.include_router(admin_router)
app.include_router(quantum_router)
app.include_router(etl_router)
app.include_router(health_router, prefix="/api")
app.include_router(health_router)
app.include_router(events_router, prefix="/api")
app.include_router(reports_router, prefix="/api")
_stop_scheduler = threading.Event()


def _schedule_ingestion() -> None:
    intervals = {"gdelt": 900, "gdacs": 900, "usgs": 300}
    while not _stop_scheduler.is_set():
        for source in SOURCES:
            with engine.connect() as connection:
                last = connection.execute(select(etl_runs.c.started_at).where(etl_runs.c.source == source).order_by(etl_runs.c.started_at.desc()).limit(1)).scalar()
            elapsed = (now().replace(tzinfo=None) - last.replace(tzinfo=None)).total_seconds() if last else float("inf")
            if elapsed >= intervals.get(source, int(timedelta(hours=6).total_seconds())):
                threading.Thread(target=start_run, args=(source,), daemon=True).start()
        _stop_scheduler.wait(60)


@app.on_event("startup")
def prepare_database() -> None:
    init_db()
    with engine.connect() as connection:
        interrupted = connection.execute(select(quantum_jobs.c.id).where(quantum_jobs.c.status.in_(["queued", "running"]))).scalars().all()
    for job_id in interrupted:
        threading.Thread(target=solve_job, args=(job_id, False), daemon=True).start()
    admin_name = os.getenv("ADMIN_USERNAME")
    admin_password = os.getenv("ADMIN_PASSWORD")
    if admin_name and admin_password:
        with engine.begin() as connection:
            if not connection.execute(select(users.c.id).where(users.c.username == admin_name)).first():
                connection.execute(users.insert().values(username=admin_name, password_hash=hasher.hash(admin_password), role="admin", deleted=False, created_at=now()))
    if not os.getenv("INGESTION_GRPC_URL"):
        _stop_scheduler.clear()
        threading.Thread(target=_schedule_ingestion, daemon=True).start()


@app.on_event("shutdown")
def stop_ingestion() -> None:
    _stop_scheduler.set()
