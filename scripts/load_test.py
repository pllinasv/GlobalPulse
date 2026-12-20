"""Load only the local GlobalPulse API; records throughput, p50, p95 and errors."""

import json
import os
import statistics
import time
from concurrent.futures import ThreadPoolExecutor
from urllib.error import URLError
from urllib.request import Request, urlopen

BASE = os.getenv("LOAD_TEST_BASE", "http://127.0.0.1:8000").rstrip("/")
TOKEN = os.getenv("LOAD_TEST_TOKEN", "")
if not (BASE.startswith("http://127.0.0.1:") or BASE.startswith("http://localhost:")):
    raise SystemExit("Load tests are restricted to a local GlobalPulse server")
if not TOKEN:
    raise SystemExit("Set LOAD_TEST_TOKEN to a user access token")


def run(path: str, users: int, duration: int = 60) -> dict:
    deadline = time.monotonic() + duration

    def worker() -> list[tuple[float, bool]]:
        results = []
        while time.monotonic() < deadline:
            start = time.monotonic()
            request = Request(BASE + path, headers={"Authorization": "Bearer " + TOKEN})
            try:
                with urlopen(request, timeout=10) as response:
                    response.read()
                    okay = response.status < 400
            except (URLError, TimeoutError):
                okay = False
            results.append(((time.monotonic() - start) * 1000, okay))
        return results

    with ThreadPoolExecutor(max_workers=users) as pool:
        rows = [entry for future in [pool.submit(worker) for _ in range(users)] for entry in future.result()]
    latencies = sorted(latency for latency, _ in rows)
    errors = sum(not okay for _, okay in rows)
    return {"path": path, "users": users, "duration_seconds": duration, "requests": len(rows),
            "requests_per_second": round(len(rows) / duration, 2),
            "median_ms": round(statistics.median(latencies), 2),
            "p95_ms": round(latencies[int(0.95 * (len(latencies) - 1))], 2),
            "error_rate": round(errors / len(rows), 4)}


if __name__ == "__main__":
    for path in ("/health", "/api/analytics/summary"):
        for users in (10, 50):
            print(json.dumps(run(path, users)), flush=True)
