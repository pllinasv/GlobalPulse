"""Admin views of stored raw records, source runs, and API usage."""

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import Integer, func, select

from app.api.auth import require_admin
from app.api.etl import SOURCES
from app.db import engine, etl_runs, records, request_logs

router = APIRouter(prefix="/api/admin", tags=["administration"], dependencies=[Depends(require_admin)])


@router.get("/records")
def raw_records(source: str | None = None, page: int = Query(1, ge=1), limit: int = Query(20, ge=1, le=100)) -> dict:
    if source and source not in SOURCES:
        raise HTTPException(400, "Unknown source")
    condition = records.c.source == source if source else None
    query = select(records).order_by(records.c.stored_at.desc()).limit(limit).offset((page - 1) * limit)
    count = select(func.count()).select_from(records)
    if condition is not None:
        query = query.where(condition)
        count = count.where(condition)
    with engine.connect() as connection:
        return {"items": [dict(row) for row in connection.execute(query).mappings()], "total": connection.scalar(count), "page": page, "limit": limit}


@router.get("/usage")
def usage() -> dict:
    with engine.connect() as connection:
        paths = connection.execute(select(request_logs.c.path, func.count().label("requests"), func.avg(request_logs.c.duration_ms).label("avg_ms"),
                                          func.sum((request_logs.c.status >= 400).cast(Integer)).label("errors"))
                                   .group_by(request_logs.c.path).order_by(func.count().desc())).mappings()
        users = connection.execute(select(request_logs.c.user_id, func.count().label("requests")).where(request_logs.c.user_id.is_not(None)).group_by(request_logs.c.user_id)).mappings()
        return {"by_endpoint": [dict(row) for row in paths], "by_user": [dict(row) for row in users]}


@router.get("/sources")
def source_health() -> dict:
    with engine.connect() as connection:
        rows = connection.execute(select(etl_runs).order_by(etl_runs.c.started_at.desc())).mappings()
        latest = {}
        for row in rows:
            latest.setdefault(row["source"], dict(row))
    return {"sources": {source: latest.get(source) for source in SOURCES}}
