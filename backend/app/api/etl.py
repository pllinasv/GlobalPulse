import os
import json
from functools import lru_cache

import grpc
from fastapi import APIRouter, Depends, HTTPException, Query, Header
from fastapi.responses import StreamingResponse
from google.protobuf.json_format import MessageToDict
from app.api.auth import admin
from app.db import database
from app.sources import INTERVALS
from app.rpc import ingestion_pb2 as pb, ingestion_pb2_grpc as rpc

router = APIRouter(tags=["ingestion"], dependencies=[Depends(admin)])
STATUS = {
    grpc.StatusCode.INVALID_ARGUMENT: 400,
    grpc.StatusCode.NOT_FOUND: 404,
    grpc.StatusCode.UNAVAILABLE: 503,
    grpc.StatusCode.DEADLINE_EXCEEDED: 504,
    grpc.StatusCode.RESOURCE_EXHAUSTED: 429,
    grpc.StatusCode.UNAUTHENTICATED: 502,
}


@lru_cache
def channel():
    return grpc.insecure_channel(os.getenv("GRPC_TARGET", "ingestion:50051"))


def invoke(method, request, timeout=4):
    try:
        return getattr(rpc.IngestionStub(channel()), method)(
            request,
            timeout=timeout,
            metadata=(("x-secret", os.environ["GRPC_SECRET"]),),
        )
    except grpc.RpcError as e:
        raise HTTPException(
            STATUS.get(e.code(), 502), "Ingestion: " + e.code().name
        ) from e


def encode(message):
    return MessageToDict(
        message,
        preserving_proto_field_name=True,
        always_print_fields_with_no_presence=True,
    )


def validate(source):
    if source not in INTERVALS:
        raise HTTPException(404, "Unknown source")


@router.post("/etl/{source}/run", status_code=202)
def start(
    source: str,
    key: str = Header(alias="Idempotency-Key", min_length=1, max_length=128),
):
    validate(source)
    return encode(invoke("StartRun", pb.StartRequest(source=source, request_key=key)))


@router.get("/etl/{source}/results")
def latest(source: str):
    validate(source)
    row = database().runs.find_one({"source": source}, sort=[("started", -1)])
    if not row:
        raise HTTPException(404, "No runs yet")
    return encode(invoke("GetRun", pb.RunRequest(run_id=row["_id"])))


@router.get("/etl/{source}/history")
def history(
    source: str,
    page: int = Query(1, ge=1, le=1000000),
    limit: int = Query(20, ge=1, le=100),
):
    validate(source)
    return encode(
        invoke("ListRuns", pb.HistoryRequest(source=source, page=page, limit=limit))
    )


@router.get("/etl/runs/{run_id}")
def get_run(run_id: str):
    """Read the stored progress for one ingestion run."""
    return encode(invoke("GetRun", pb.RunRequest(run_id=run_id)))


@router.get("/runs/{run_id}/watch")
def watch(run_id: str):
    request = pb.RunRequest(run_id=run_id)
    invoke("GetRun", request)

    def stream():
        try:
            for update in invoke("WatchRun", request, 90):
                yield "data: " + json.dumps(encode(update)) + "\n\n"
        except grpc.RpcError as e:
            yield (
                "data: "
                + json.dumps(
                    {"status": "disconnected", "finished": True, "error": e.code().name}
                )
                + "\n\n"
            )

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
