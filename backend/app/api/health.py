from fastapi import APIRouter
from pymongo.errors import PyMongoError
import grpc
from app.sources import snapshots, metadata, INTERVALS
from app.api.etl import channel

router = APIRouter(tags=["health"])


@router.get("/health")
def health_check():
    state = {"status": "ok", "database": "live", "ingestion": "live"}
    try:
        state["sources"] = metadata(snapshots(metadata_only=True), INTERVALS)
    except PyMongoError:
        state.update(database="unavailable", sources=metadata({}, INTERVALS))
    try:
        grpc.channel_ready_future(channel()).result(timeout=0.6)
    except grpc.FutureTimeoutError:
        state["ingestion"] = "unavailable"
    if (
        state["database"] != "live"
        or state["ingestion"] != "live"
        or any(s["status"] != "live" for s in state["sources"].values())
    ):
        state["status"] = "degraded"
    return state
