"""Private gRPC ingestion service. Exposed only on the Compose network."""

import os
import hmac
import threading
import time
from concurrent import futures

import grpc
from fastapi import HTTPException
from sqlalchemy import func, select

import ingestion_pb2
import ingestion_pb2_grpc
from app.api.etl import SOURCES, start_run
from app.db import engine, etl_runs, init_db
from app.main import _schedule_ingestion


def _message(row) -> ingestion_pb2.Run:
    return ingestion_pb2.Run(run_id=row["id"], source=row["source"], status=row["status"],
                             fetched=row["fetched"], stored=row["stored"], error=row["error"] or "",
                             started_at=row["started_at"].isoformat(), ended_at=row["ended_at"].isoformat() if row["ended_at"] else "")


class Ingestion(ingestion_pb2_grpc.IngestionServicer):
    def _authorize(self, context) -> None:
        secret = os.getenv("INGESTION_SHARED_SECRET")
        supplied = dict(context.invocation_metadata()).get("x-ingestion-secret")
        if not secret or not supplied or not hmac.compare_digest(supplied, secret):
            context.abort(grpc.StatusCode.UNAUTHENTICATED, "Invalid service secret")

    def StartRun(self, request, context):
        self._authorize(context)
        if request.source not in SOURCES:
            context.abort(grpc.StatusCode.INVALID_ARGUMENT, "Unknown source")
        try:
            run_id = start_run(request.source, request_key=request.request_key or None, run_async=True)
        except HTTPException as error:
            context.abort(grpc.StatusCode.RESOURCE_EXHAUSTED if error.status_code == 429 else grpc.StatusCode.INVALID_ARGUMENT, str(error.detail))
        return self.GetRun(ingestion_pb2.GetRunRequest(run_id=run_id), context)

    def GetRun(self, request, context):
        self._authorize(context)
        with engine.connect() as connection:
            row = connection.execute(select(etl_runs).where(etl_runs.c.id == request.run_id)).mappings().first()
        if not row:
            context.abort(grpc.StatusCode.NOT_FOUND, "Run not found")
        return _message(row)

    def ListRuns(self, request, context):
        self._authorize(context)
        if request.source not in SOURCES or request.page < 1 or request.limit < 1 or request.limit > 100:
            context.abort(grpc.StatusCode.INVALID_ARGUMENT, "Invalid query")
        with engine.connect() as connection:
            total = connection.scalar(select(func.count()).select_from(etl_runs).where(etl_runs.c.source == request.source))
            rows = connection.execute(select(etl_runs).where(etl_runs.c.source == request.source).order_by(etl_runs.c.started_at.desc()).limit(request.limit).offset((request.page - 1) * request.limit)).mappings()
            return ingestion_pb2.RunList(items=[_message(row) for row in rows], total=total)

    def WatchRun(self, request, context):
        self._authorize(context)
        while context.is_active():
            row = self.GetRun(request, context)
            finished = row.status in ("done", "failed")
            yield ingestion_pb2.RunEvent(run_id=row.run_id, fetched=row.fetched, stored=row.stored,
                                         message=row.error or row.status, finished=finished)
            if finished:
                break
            time.sleep(1)


def main() -> None:
    if not os.getenv("INGESTION_SHARED_SECRET"):
        raise RuntimeError("INGESTION_SHARED_SECRET is required")
    init_db()
    threading.Thread(target=_schedule_ingestion, daemon=True).start()
    server = grpc.server(futures.ThreadPoolExecutor(max_workers=8))
    ingestion_pb2_grpc.add_IngestionServicer_to_server(Ingestion(), server)
    server.add_insecure_port("0.0.0.0:50051")
    server.start()
    server.wait_for_termination()


if __name__ == "__main__":
    main()
