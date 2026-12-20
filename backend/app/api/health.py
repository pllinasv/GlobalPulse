from fastapi import APIRouter
import os
import grpc
from sqlalchemy import select, text

from app.db import engine, etl_runs

router = APIRouter(tags=["health"])


@router.get("/health")
def health_check() -> dict:
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
            rows = connection.execute(select(etl_runs).order_by(etl_runs.c.started_at.desc())).mappings()
            sources = {}
            for row in rows:
                source = sources.setdefault(row["source"], {"last_success": None, "last_error": None})
                if row["status"] == "done" and source["last_success"] is None:
                    source["last_success"] = row["ended_at"]
                if row["status"] == "failed" and source["last_error"] is None:
                    source["last_error"] = {"at": row["ended_at"], "message": row["error"]}
        ingestion = "local"
        address = os.getenv("INGESTION_GRPC_URL")
        if address:
            try:
                with grpc.insecure_channel(address) as channel:
                    grpc.channel_ready_future(channel).result(timeout=0.3)
                ingestion = "ok"
            except grpc.FutureTimeoutError:
                ingestion = "unavailable"
        return {"status": "ok" if ingestion != "unavailable" else "degraded", "database": "ok", "ingestion_service": ingestion, "sources": sources}
    except Exception:
        return {"status": "degraded", "database": "unavailable", "sources": {}}
