"""Run inside the API container with docker compose exec -T api python - < benchmarks/hop.py."""

from concurrent.futures import ThreadPoolExecutor
from time import perf_counter
from statistics import median, quantiles
from app.db import database
from app.worker import message
from app.api.etl import invoke, pb

db = database()
run_id = db.runs.find_one({"status": "done"})["_id"]
request = pb.RunRequest(run_id=run_id)


def measure(grpc):
    start = perf_counter()
    if grpc:
        row = invoke("GetRun", request)
    else:
        row = message(db.runs.find_one({"_id": run_id}))
    assert row.run_id == run_id
    return (perf_counter() - start) * 1000


with ThreadPoolExecutor(10) as pool:
    for remote in (False, True):
        list(pool.map(measure, [remote] * 50))
        data = list(pool.map(measure, [remote] * 1000))
        print(
            "gRPC" if remote else "direct",
            "median_ms",
            round(median(data), 3),
            "p95_ms",
            round(quantiles(data, n=100)[94], 3),
        )
