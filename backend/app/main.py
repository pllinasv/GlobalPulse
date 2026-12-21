import json
import os
import time
from contextlib import asynccontextmanager
from uuid import uuid4
from fastapi import Depends, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pymongo.errors import PyMongoError
from starlette.exceptions import HTTPException
from app.api import (
    environment,
    records,
    auth,
    health,
    reports,
    events,
    etl,
    analytics,
    quantum,
)
from app.schema import schema
from app.db import database, now
from starlette.concurrency import run_in_threadpool


@asynccontextmanager
async def lifespan(app):
    auth.bootstrap()
    database().usage.create_index("time", expireAfterSeconds=2592000)
    yield


app = FastAPI(title="GlobalPulse API", lifespan=lifespan)
origin = os.getenv("UI_ORIGIN", "http://localhost:3000")
origins = [origin, origin.replace("localhost", "127.0.0.1")]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["Content-Type", "Authorization", "Idempotency-Key"],
)


def error(request, status, message):
    return JSONResponse(
        {
            "error": {
                "status": status,
                "message": message,
                "request_id": request.state.request_id,
            }
        },
        status_code=status,
    )


@app.exception_handler(HTTPException)
async def http_error(request, exc):
    return error(request, exc.status_code, str(exc.detail))


@app.exception_handler(RequestValidationError)
async def invalid(request, exc):
    first = exc.errors()[0]
    return error(request, 400, "Invalid " + ".".join(map(str, first["loc"])))


def record(row):
    try:
        database().usage.insert_one(row)
    except PyMongoError:
        pass


@app.middleware("http")
async def audit(request: Request, call_next):
    request.state.request_id = uuid4().hex
    start = time.monotonic()
    try:
        if (
            request.method not in ("GET", "OPTIONS", "HEAD")
            and request.headers.get("origin", origin) not in origins
        ):
            response = error(request, 403, "Invalid origin")
        else:
            response = await call_next(request)
    except PyMongoError:
        response = error(request, 503, "Database unavailable")
    except Exception as exc:
        print(
            json.dumps(
                {"request_id": request.state.request_id, "error": type(exc).__name__}
            )
        )
        response = error(request, 500, "Unexpected server error")
    response.headers["X-Request-ID"] = request.state.request_id
    row = {
        "time": now(),
        "request_id": request.state.request_id,
        "method": request.method,
        "endpoint": getattr(request.scope.get("route"), "path", "unknown"),
        "user": getattr(request.state, "user_id", None),
        "status": response.status_code,
        "ms": round((time.monotonic() - start) * 1000, 2),
    }
    print(json.dumps(row, default=str))
    if response.status_code != 503:
        await run_in_threadpool(record, row)
    return response


app.add_api_route(
    "/health", health.health_check, methods=["GET"], include_in_schema=False
)
for router in (health.router, auth.router, etl.router, quantum.router):
    app.include_router(router, prefix="/api")
for router in (
    environment.router,
    reports.router,
    events.router,
    analytics.router,
    records.router,
):
    app.include_router(router, prefix="/api", dependencies=[Depends(auth.current)])

app.openapi = lambda: schema(app)
