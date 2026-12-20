"""Scheduled, idempotent ingestion of normalized public-source records."""

import uuid
import threading
from datetime import datetime, timezone

from fastapi import APIRouter, BackgroundTasks, Depends, Header, HTTPException
from sqlalchemy import and_, func, select, update

from app.api import events, reports
from app.api.auth import require_admin
from app.db import engine, etl_runs, now, records

router = APIRouter(prefix="/api/etl", tags=["ingestion"])


def _countries() -> list[dict]:
    try:
        return reports._cached("countries", reports.timedelta(days=1), reports._countries)
    except (OSError, ValueError):
        return reports._offline_countries()


def _fetch(source: str) -> list[dict]:
    if source == "world_bank":
        return reports._indicators(_countries())
    if source == "who":
        return reports._reports(_countries())
    if source == "cdc":
        return reports._cdc_reports(_countries())
    if source == "cdc_travel":
        return reports._cdc_travel_reports(_countries())
    if source == "gdelt":
        return events._news()
    if source == "gdacs":
        return events._disasters()
    if source == "usgs":
        return events._earthquakes()
    raise ValueError("Unknown source")


SOURCES = ("world_bank", "who", "cdc", "cdc_travel", "gdelt", "gdacs", "usgs")
MIN_RUN_GAP = {"world_bank": 3600, "who": 3600, "cdc": 3600, "cdc_travel": 3600,
               "gdelt": 300, "gdacs": 300, "usgs": 60}


def _date(value: object) -> datetime | None:
    if value is None:
        return None
    raw = str(value)
    try:
        result = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        return result if result.tzinfo else result.replace(tzinfo=timezone.utc)
    except ValueError:
        try:
            from email.utils import parsedate_to_datetime
            return parsedate_to_datetime(raw)
        except (ValueError, TypeError):
            return None


def run_etl(run_id: str, source: str) -> None:
    try:
        items = _fetch(source)
        stored = 0
        with engine.begin() as connection:
            for item in items:
                external_id = str(item.get("id") or item.get("url") or item.get("code") or "")
                if not external_id:
                    continue
                key = and_(records.c.source == source, records.c.external_id == external_id)
                values = {"kind": item.get("kind", "indicator" if source == "world_bank" else "notice"),
                          "country": item.get("country"), "published": _date(item.get("published") or item.get("year")),
                          "value": item.get("value"), "payload": item, "stored_at": now()}
                if connection.execute(select(records.c.id).where(key)).first():
                    connection.execute(update(records).where(key).values(**values))
                else:
                    connection.execute(records.insert().values(source=source, external_id=external_id, **values))
                    stored += 1
            connection.execute(update(etl_runs).where(etl_runs.c.id == run_id).values(status="done", ended_at=now(), fetched=len(items), stored=stored))
    except Exception as error:
        with engine.begin() as connection:
            connection.execute(update(etl_runs).where(etl_runs.c.id == run_id).values(status="failed", ended_at=now(), error=str(error)[:1000]))


def start_run(source: str, background: BackgroundTasks | None = None, request_key: str | None = None, run_async: bool = False) -> str:
    if source not in SOURCES:
        raise HTTPException(404, "Unknown source")
    run_id = str(uuid.uuid4())
    with engine.begin() as connection:
        if request_key:
            previous = connection.scalar(select(etl_runs.c.id).where(etl_runs.c.request_key == request_key))
            if previous:
                return previous
        last = connection.scalar(select(etl_runs.c.started_at).where(etl_runs.c.source == source).order_by(etl_runs.c.started_at.desc()).limit(1))
        if last and (now().replace(tzinfo=None) - last.replace(tzinfo=None)).total_seconds() < MIN_RUN_GAP[source]:
            raise HTTPException(429, "Source cooldown is active")
        connection.execute(etl_runs.insert().values(id=run_id, source=source, request_key=request_key, status="queued", started_at=now(), fetched=0, stored=0))
    if background is None:
        if run_async:
            threading.Thread(target=run_etl, args=(run_id, source), daemon=True).start()
        else:
            run_etl(run_id, source)
    else:
        background.add_task(run_etl, run_id, source)
    return run_id


@router.post("/{source}/run", status_code=202)
def trigger(source: str, background: BackgroundTasks, idempotency_key: str | None = Header(default=None), admin: dict = Depends(require_admin)) -> dict:
    if idempotency_key and len(idempotency_key) > 100:
        raise HTTPException(400, "Idempotency key is too long")
    from app.grpc_client import client
    run_id = client.start(source, idempotency_key) if client.enabled else start_run(source, background, idempotency_key)
    return {"run_id": run_id, "status": "queued"}


def _run(row: dict) -> dict:
    return {key: value for key, value in row.items()}


@router.get("/runs/{run_id}")
def get_run(run_id: str, admin: dict = Depends(require_admin)) -> dict:
    from app.grpc_client import client
    if client.enabled:
        return client.get(run_id)
    with engine.connect() as connection:
        row = connection.execute(select(etl_runs).where(etl_runs.c.id == run_id)).mappings().first()
    if not row:
        raise HTTPException(404, "Run not found")
    return _run(dict(row))


@router.get("/{source}/results")
def latest(source: str, admin: dict = Depends(require_admin)) -> dict:
    if source not in SOURCES:
        raise HTTPException(404, "Unknown source")
    from app.grpc_client import client
    if client.enabled:
        items = client.list(source, 1, 1)["items"]
        if not items:
            raise HTTPException(404, "No runs yet")
        return items[0]
    with engine.connect() as connection:
        row = connection.execute(select(etl_runs).where(etl_runs.c.source == source).order_by(etl_runs.c.started_at.desc()).limit(1)).mappings().first()
    if not row:
        raise HTTPException(404, "No runs yet")
    return _run(dict(row))


@router.get("/{source}/history")
def history(source: str, page: int = 1, limit: int = 20, admin: dict = Depends(require_admin)) -> dict:
    if source not in SOURCES:
        raise HTTPException(404, "Unknown source")
    if page < 1 or limit < 1 or limit > 100:
        raise HTTPException(400, "Invalid pagination")
    from app.grpc_client import client
    if client.enabled:
        return client.list(source, page, limit)
    with engine.connect() as connection:
        total = connection.scalar(select(func.count()).select_from(etl_runs).where(etl_runs.c.source == source))
        rows = connection.execute(select(etl_runs).where(etl_runs.c.source == source).order_by(etl_runs.c.started_at.desc()).limit(limit).offset((page - 1) * limit)).mappings()
        return {"items": [_run(dict(row)) for row in rows], "total": total, "page": page, "limit": limit}
