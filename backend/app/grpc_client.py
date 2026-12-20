"""REST-to-ingestion gRPC bridge with deadlines and one status mapping."""

import os

import grpc
from fastapi import HTTPException


STATUS_TO_HTTP = {
    grpc.StatusCode.INVALID_ARGUMENT: 400,
    grpc.StatusCode.NOT_FOUND: 404,
    grpc.StatusCode.ALREADY_EXISTS: 409,
    grpc.StatusCode.RESOURCE_EXHAUSTED: 429,
    grpc.StatusCode.UNAUTHENTICATED: 503,
    grpc.StatusCode.UNAVAILABLE: 503,
    grpc.StatusCode.DEADLINE_EXCEEDED: 504,
}


class IngestionClient:
    @property
    def enabled(self) -> bool:
        return bool(os.getenv("INGESTION_GRPC_URL"))

    def _call(self, method: str, request):
        import ingestion_pb2_grpc
        address = os.environ["INGESTION_GRPC_URL"]
        secret = os.getenv("INGESTION_SHARED_SECRET", "")
        if not secret:
            raise HTTPException(503, "Ingestion secret is not configured")
        try:
            with grpc.insecure_channel(address) as channel:
                stub = ingestion_pb2_grpc.IngestionStub(channel)
                return getattr(stub, method)(request, timeout=5, metadata=(("x-ingestion-secret", secret),))
        except grpc.RpcError as error:
            raise HTTPException(STATUS_TO_HTTP.get(error.code(), 503), f"Ingestion service: {error.code().name.lower()}") from error

    def start(self, source: str, key: str | None) -> str:
        import ingestion_pb2
        return self._call("StartRun", ingestion_pb2.StartRunRequest(source=source, request_key=key or "")).run_id

    def list(self, source: str, page: int, limit: int) -> dict:
        import ingestion_pb2
        response = self._call("ListRuns", ingestion_pb2.ListRunsRequest(source=source, page=page, limit=limit))
        return {"items": [self._run(item) for item in response.items], "total": response.total, "page": page, "limit": limit}

    def get(self, run_id: str) -> dict:
        import ingestion_pb2
        return self._run(self._call("GetRun", ingestion_pb2.GetRunRequest(run_id=run_id)))

    @staticmethod
    def _run(item) -> dict:
        return {"id": item.run_id, "source": item.source, "status": item.status, "fetched": item.fetched,
                "stored": item.stored, "error": item.error or None, "started_at": item.started_at, "ended_at": item.ended_at or None}


client = IngestionClient()
