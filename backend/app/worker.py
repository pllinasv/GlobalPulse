"""One ingestion service, a bounded pool and durable run identifiers."""

import logging
import os
import secrets
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Lock, Thread
from uuid import uuid4

import grpc
from pymongo.errors import PyMongoError
from app.api import environment, events, reports
from app.transport import raw
from app.db import database, now
from app.sources import INTERVALS, rows, snapshots
from app.rpc import ingestion_pb2 as pb, ingestion_pb2_grpc as rpc

pool = ThreadPoolExecutor(5)
lock = Lock()
log = logging.getLogger("ingestion")


def collect(source):
    if os.getenv("FAIL_SOURCE") == source:
        raise ConnectionError("controlled outage")
    providers = {
        "weather": environment.weather,
        "firms": environment.hotspots,
        "countries": reports._countries,
        "news": events._news,
        "disasters": events._disasters,
        "earthquakes": events._earthquakes,
    }
    if source in providers:
        return providers[source]()
    countries = rows(snapshots(["countries"]), "countries")
    if not countries:
        raise RuntimeError("Country metadata unavailable")
    return {
        "indicators": reports._indicators,
        "who": reports._reports,
        "cdc": reports._cdc_reports,
        "travel": reports._cdc_travel_reports,
    }[source](countries)


def normalize(source, items):
    if source in ("countries", "indicators", "who") and not items:
        raise ValueError("Empty provider response")
    if source in ("who", "cdc", "travel"):
        return reports._unique_reports(items)

    def identity(item):
        if source == "countries":
            return item["code"]
        if source == "indicators":
            return (item["code"], item["year"])
        return item.get("id") or item["url"]

    return list({identity(item): item for item in items}.values())


def execute(run):
    db = database()
    source = run["source"]

    def progress(**fields):
        db.runs.update_one({"_id": run["_id"]}, {"$set": fields})

    try:
        progress(status="running")
        raw.items = None
        items = collect(source)
        original = raw.items if raw.items is not None else items
        progress(fetched=len(original))
        clean = normalize(source, items)
        db.snapshots.update_one(
            {"_id": source},
            {
                "$set": {
                    "rows": clean,
                    "raw": original,
                    "updated": now(),
                    "error": None,
                    "run_id": run["_id"],
                }
            },
            upsert=True,
        )
        progress(stored=len(clean), status="done", ended=now(), finished=True)
    except Exception as exc:
        error = type(exc).__name__ + (
            f" HTTP {exc.code}" if hasattr(exc, "code") else ""
        )
        progress(status="failed", error=error, ended=now(), finished=True)
        db.snapshots.update_one(
            {"_id": source},
            {"$set": {"error": error, "last_error": error, "failed_at": now()}},
            upsert=True,
        )


def start(source, key):
    db = database()
    with lock:
        previous = db.runs.find_one({"source": source, "key": key})
        if previous:
            return previous
        busy = db.runs.find_one({"source": source, "finished": False})
        if busy:
            raise TimeoutError("A run is already active")
        last = db.runs.find_one({"source": source}, sort=[("started", -1)])
        if last and (now() - last["started"]).total_seconds() < 30:
            raise TimeoutError("Wait 30 seconds between runs")
        run = {
            "_id": uuid4().hex,
            "key": key,
            "source": source,
            "status": "queued",
            "started": now(),
            "fetched": 0,
            "stored": 0,
            "finished": False,
        }
        db.runs.insert_one(run)
        pool.submit(execute, run)
        return run


def schedule():
    while True:
        try:
            db = database()
            for source, period in INTERVALS.items():
                if source in (
                    "indicators",
                    "who",
                    "cdc",
                    "travel",
                ) and not db.snapshots.find_one(
                    {"_id": "countries", "updated": {"$exists": True}}, {"_id": 1}
                ):
                    continue
                last = db.runs.find_one({"source": source}, sort=[("started", -1)])
                if last and (
                    not last["finished"]
                    or now() - last["started"]
                    < timedelta(seconds=period if last["status"] == "done" else 120)
                ):
                    continue
                start(source, "auto-" + uuid4().hex)
        except (PyMongoError, TimeoutError) as exc:
            log.warning(type(exc).__name__)
        time.sleep(5)


def verify(context):
    secret = dict(context.invocation_metadata()).get("x-secret", "")
    if not secrets.compare_digest(secret, os.environ["GRPC_SECRET"]):
        context.abort(grpc.StatusCode.UNAUTHENTICATED, "Invalid service credentials")


def message(row):
    return pb.Run(
        run_id=row["_id"],
        started=row["started"].isoformat(),
        ended=row["ended"].isoformat() if row.get("ended") else "",
        **{
            k: row[k]
            for k in ("source", "status", "stored", "fetched", "finished", "error")
            if k in row
        },
    )


class Ingestion(rpc.IngestionServicer):
    def StartRun(self, request, context):
        verify(context)
        if request.source not in INTERVALS or not 1 <= len(request.request_key) <= 128:
            context.abort(
                grpc.StatusCode.INVALID_ARGUMENT, "Invalid source or request key"
            )
        try:
            return message(start(request.source, request.request_key))
        except TimeoutError as e:
            context.abort(grpc.StatusCode.RESOURCE_EXHAUSTED, str(e))
        except PyMongoError:
            context.abort(grpc.StatusCode.UNAVAILABLE, "Storage unavailable")

    def GetRun(self, request, context):
        verify(context)
        row = database().runs.find_one({"_id": request.run_id})
        if not row:
            context.abort(grpc.StatusCode.NOT_FOUND, "Unknown run")
        return message(row)

    def ListRuns(self, request, context):
        verify(context)
        if (
            request.source not in INTERVALS
            or not 1 <= request.limit <= 100
            or not request.page
        ):
            context.abort(grpc.StatusCode.INVALID_ARGUMENT, "Invalid history filters")
        store = database().runs
        query = {"source": request.source}
        entries = (
            store.find(query)
            .sort("started", -1)
            .skip((request.page - 1) * request.limit)
            .limit(request.limit)
        )
        return pb.History(
            total=store.count_documents(query), items=[message(row) for row in entries]
        )

    def WatchRun(self, request, context):
        last = None
        while context.is_active():
            state = self.GetRun(request, context)
            if state != last:
                yield state
            if state.finished:
                return
            last = state
            time.sleep(0.25)


if __name__ == "__main__":
    db = database()
    db.runs.create_index([("source", 1), ("key", 1)], unique=True)
    db.runs.create_index([("source", 1), ("started", -1)])
    db.runs.update_many(
        {"finished": False},
        {
            "$set": {
                "finished": True,
                "ended": now(),
                "status": "failed",
                "error": "Worker restarted",
            }
        },
    )
    server = grpc.server(ThreadPoolExecutor(16))
    rpc.add_IngestionServicer_to_server(Ingestion(), server)
    server.add_insecure_port("[::]:50051")
    server.start()
    if os.getenv("ETL_SCHEDULE", "true") == "true":
        Thread(target=schedule, daemon=True).start()
    server.wait_for_termination()
