# Local evaluation · 20 December 2026

## Failure and recovery

With ingestion stopped, health reported the database live and ingestion unavailable. The map API still returned 87 stored notices. In a separate test, forcing WHO offline produced an accepted request (202) followed by a failed run with zero writes. Repeating the request with its original key returned the same run ID. The previous snapshot was marked stale at age 60 seconds and all 87 notices remained available. After restoring ingestion, a new run fetched 100 records, stored 61 and returned WHO to live status. See the [demonstration steps](platform.md#live-demonstration).

## HTTP load

Start the default local stack and wait for ingestion. Run `./benchmarks/run.sh` from the repository root with Docker and curl. The script recreates the API with each cache setting and finishes with the default 10 seconds. Each k6 run uses one temporary account. Each virtual user calls both analytics routes in sequence and waits 400 ms. Only local endpoints receive load. Setup and teardown are excluded. Rates divide each route's completed requests by 60 seconds. [Raw measurements](../benchmarks/results.json) include counts and error fractions.

| Cache TTL | Users | Route under /api/analytics/ | Requests/s | Median ms | p95 ms | Errors |
|---|---:|---|---:|---:|---:|---:|
| Off | 10 | global-summary | 22.98 | 14.87 | 46.22 | 0% |
| Off | 10 | trends | 22.98 | 13.24 | 37.66 | 0% |
| Off | 30 | global-summary | 67.97 | 9.29 | 62.64 | 0% |
| Off | 30 | trends | 67.97 | 9.33 | 56.22 | 0% |
| 10 s | 10 | global-summary | 22.50 | 29.35 | 48.97 | 0% |
| 10 s | 10 | trends | 22.50 | 16.33 | 43.11 | 0% |
| 10 s | 30 | global-summary | 70.42 | 9.60 | 36.83 | 0% |
| 10 s | 30 | trends | 70.42 | 9.12 | 34.53 | 0% |

Repeated MongoDB reads and decoding of unchanged snapshots were the suspected bottleneck. The indicator snapshot alone held 2,110 rows. The per-process cache trades up to ten seconds of freshness for fewer repeated reads. At 30 users p95 fell by 41% for summary and 39% for trends. At 10 users both medians and p95 increased. One run per setting on a shared machine cannot establish a consistent benefit. Set ANALYTICS_CACHE_SECONDS to 0 to disable the cache.

## Internal gRPC cost

After at least one successful ingestion, run `docker compose exec -T api python - < benchmarks/hop.py`. Ten threads read the same completed run. Each mode warms up with 50 calls and times 1,000 more. Both paths query MongoDB and construct the same protobuf response. The test excludes REST authentication and HTTP.

| GetRun path | Median ms | p95 ms |
|---|---:|---:|
| Direct | 1.519 | 2.992 |
| gRPC | 3.429 | 4.673 |

The extra process, dispatch, serialization and network round trip added 1.91 ms at the median. The split lets the API scale independently, keeps provider work outside web processes and supplies a typed progress stream. It also introduces another deployment and failure mode. If ingestion stops, new runs cannot start until it recovers. Existing snapshots remain readable.

## Weighted Max-Cut

In the administrator dashboard, open Quantum and submit ESP, FRA, IND, BRA, JPN and USA for 2015–2024. The World Bank life expectancy means over the ten shared years were 83.29, 82.54, 70.36, 75.12, 84.15 and 78.11 years respectively. For each pair, divide the absolute difference between means by the range across countries. Maximize the sum of weights crossing the partition. This measures differences in average longevity and discards yearly variation.

Following the [IBM QAOA tutorial](https://quantum.cloud.ibm.com/docs/en/tutorials/quantum-approximate-optimization-algorithm), the worker initializes six qubits with Hadamards. One layer applies RZZ(−γw) to each weighted pair and RX(2β) to each qubit. A local statevector search over 12 × 7 angle pairs maximized expected cut at γ = π/4 and β = 3π/32. The simulator used seed 42. The ratio divides the best observed cut by the maximum over all 64 assignments.

| Method | Cut | Ratio | Queue s | Execution s | Shots |
|---|---:|---:|---:|---:|---:|
| Exhaustive | 5.741117 | 1.000 | — | 0.000060 | — |
| Qiskit simulator | 5.741117 | 1.000 | 0.277 | 0.065816 | 1,024 |
| IBM hardware disabled | — | — | — | — | 0 |

Both local methods grouped IND, BRA and USA opposite ESP, FRA and JPN. The exact timing is the median per solve across five batches of 1,000 calls to problem and cut in the worker container. Simulator time includes score construction, angle search and sampling. Queue time measures local pickup. No hardware job was submitted. There are no measured hardware results or noise estimates.

Exact search was much faster here. The simulator itself enumerates all scores. A useful larger experiment would need a scalable objective estimator, enough low-error qubits and a comparison with strong classical heuristics including queue and network time.

### Remote job precautions

Keep IBM_ENABLED false for routine tests. For an authorized hardware run, configure IBM_API_KEY and IBM_INSTANCE in the local environment, set IBM_ENABLED=true and set IBM_JOB_LIMIT to a cumulative ceiling for this database within the team's remaining allowance. Recreate the quantum service with `docker compose up -d --no-deps quantum`. Only the final circuit is sampled remotely, once per job with 1,024 shots. The database reserves a slot before submission and caps the local total at five. Coordinate across machines and preserve the volumes. Independent databases cannot enforce a shared team limit.

The worker saves the local result first. It records the remote job identifier when available so it can resume polling after a restart. A 120-second local timeout returns the simulator result with a fallback reason. The remote job may still be queued. Check its status before spending another slot. A lost acknowledgement can make submission uncertain, so a reserved slot without an identifier is never automatically resubmitted.
