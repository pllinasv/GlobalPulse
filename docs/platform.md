# Operating GlobalPulse

## Services

```mermaid
flowchart LR
  Browser --> Web[Next.js]
  Web -->|/api| API[FastAPI]
  API -->|JWT sessions, analytics, usage| DB[(MongoDB replica set)]
  API -->|internal gRPC| ETL[Ingestion worker]
  ETL -->|HTTP and RSS| Feeds[External providers]
  ETL -->|runs and snapshots| DB
  API -->|durable job queue| DB
  Quantum[Qiskit worker] --> DB
  Quantum -. optional final sample .-> IBM[IBM Quantum]
```

The three voting MongoDB nodes use separate persistent volumes and majority writes. Replication protects against a single member failure. All members share one host and cannot survive its loss. Run a single ingestion worker and a single quantum worker per database. The web service is outside the private database network. The worker has outbound network access to providers and no published port.

Each ETL stores a bounded source snapshot with the selected original fields, cleaned rows, last success, run ID and latest failure. A successful upsert replaces the snapshot by source, preventing repeated downloads from multiplying rows. Run history is append-only across runs. Repeated notices are keyed by destination, source and URL. World Bank data uses country code and year. Only the most recent provider window is available for analysis, so historical publication counts are incomplete. The last ten annual indicator observations are requested together per country. The API reads stored data and never triggers public API calls during analytics.

## Data sources and polling

No key is used for these read-only feeds. The intervals below are local polling choices, not guaranteed provider quotas. Manual runs require an administrator, have a 30-second per-source cooldown and refuse overlapping requests. The scheduler retries failed runs after two minutes. HTTP transport allows three attempts with 15-second I/O timeouts. Transient errors use one and two seconds of backoff. Long Retry-After instructions end the attempt. Other 4xx responses stop immediately.

| Sources | Frequency | Retained fields and attribution |
|---|---|---|
| countries, indicators | daily | Country metadata and life expectancy at birth, World Bank WDI SP.DYN.LE00.IN. [Terms and third-party exceptions](https://data.worldbank.org/summary-terms-of-use) |
| who | six hours | Disease Outbreak News titles, links, identifiers and dates. [WHO permissions](https://www.who.int/about/policies/publishing/copyright) |
| cdc, travel | six hours | CDC RSS titles, identifiers, links and publication dates. [Travel notices](https://wwwnc.cdc.gov/travel/page/rss) |
| news | five minutes | Links and headline metadata from [GDELT](https://gdeltproject.org/data.html). Publishers retain rights in articles. |
| disasters | 15 minutes | Alerts, dates and coordinates from the Global Disaster Awareness and Coordination System, GDACS. [Terms](https://www.gdacs.org/documents/2025/GDACS_Terms_of_use_Mar_25.pdf) |
| weather | 15 minutes | [Open-Meteo current conditions](https://open-meteo.com/en/docs) for Lleida. The free endpoint is for [non-commercial use](https://open-meteo.com/en/terms). |
| firms | one hour | [NASA LANCE FIRMS](https://firms.modaps.eosdis.nasa.gov/content/active_fire/) global Terra and Aqua MODIS Collection 6.1 24-hour CSV. Only selected detections are retained. |
| earthquakes | one minute | Significant earthquakes from the [USGS GeoJSON feed](https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php) |

### Provider usage check (20 December 2026)

The intervals above account for the published update cadence where one is given. A public endpoint without a published numeric quota is **not** an unlimited quota: the worker limits each source to one active run, imposes a 30-second manual cooldown, and backs off on HTTP 429. Keep the requested fields small and recheck provider rules before changing polling or deploying outside the course setting.

| Provider | Published request guidance | Storage and reuse relevant to this app |
|---|---|---|
| World Bank | The [API terms](https://www.worldbank.org/ext/en/legal/terms-conditions) require reasonable request volume; no numeric quota is given for these endpoints. Daily polling uses one country request and one indicator request. | The [dataset terms](https://data.worldbank.org/summary-terms-of-use) generally permit copying and redistribution under CC BY 4.0 with attribution. Some third-party indicators have additional terms, so check the indicator metadata before broader redistribution. |
| WHO Disease Outbreak News | No numeric quota is published for the accessed endpoint. One bounded request every six hours and HTTP 429 backoff limit demand. | The [WHO website copyright notice](https://www.who.int/about/policies/copyright-notice) permits extracts for research or private study with WHO and article-URL acknowledgement. Commercial use or substantial reproduction needs prior permission. This app retains notice titles, identifiers, dates and links, not article bodies. |
| CDC outbreak and travel RSS | No numeric quota is published for these feeds. They are fetched every six hours. | [CDC reuse guidance](https://www.cdc.gov/other/agencymaterials.html) says most CDC website information is public domain, but third-party material can be restricted. This app retains feed metadata and links with CDC attribution. |
| GDELT DOC | The [GDELT API](https://api.gdeltproject.org/api/v2/doc/doc) can return HTTP 429; no fixed numeric quota is published for this endpoint. One request every five minutes and exponential backoff limit demand. | [GDELT terms](https://www.gdeltproject.org/about.html#termsofuse) permit dataset reuse with a GDELT citation and link. Linked news articles remain subject to publisher rights; this app stores headline metadata and article links, not article bodies. |
| GDACS | The [API quick start](https://www.gdacs.org/Documents/2025/GDACS_API_quickstart_v2.pdf) describes free API access without a numeric quota. Polling is every 15 minutes. | The quick start asks for acknowledgement as “Global Disaster Awareness and Coordination System, GDACS” and points to its [disclaimer](https://www.gdacs.org/documents/2025/GDACS_Terms_of_use_Mar_25.pdf). |
| USGS significant earthquake feed | The [feed documentation](https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php) says it updates every minute; polling matches that cadence. No numeric request quota is stated there. | [USGS reuse guidance](https://www.usgs.gov/information-policies-and-instructions/copyrights-and-credits) describes USGS-produced data as U.S. public domain and asks for credit. Third-party material can have separate rights. |

The stored data consists of selected metadata and normalized fields, not complete provider responses. Source names and source links are returned alongside records. The project is educational; the rules above do not establish permission for a future commercial deployment.

## REST examples

Use the login endpoint with an account you created. The browser uses HttpOnly SameSite cookies. API clients can instead use a bearer token. Access tokens last 15 minutes. A refresh token is single-use, expires after seven days and is revoked at logout. Passwords are hashed with Argon2. Changing roles, deleting the user or updating a password invalidates the account's existing tokens. A soft-deleted email remains reserved.

```sh
base=http://127.0.0.1:8000/api
curl -s "$base/health"
# Supply your own JSON credentials on standard input and keep the result private.
curl -s "$base/auth/login" -H 'Content-Type: application/json' --data-binary @-
# Use an access token stored in TOKEN in a private local shell.
curl -s "$base/analytics/trends?country=ESP&start=2020-01-01&end=2025-12-31" -H "Authorization: Bearer $TOKEN"
curl -s -X POST "$base/etl/who/run" -H "Authorization: Bearer $TOKEN" -H "Idempotency-Key: $(openssl rand -hex 16)"
curl -s "$base/etl/who/history?page=1&limit=10" -H "Authorization: Bearer $TOKEN"
curl -s "$base/quantum/jobs" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{"items":["ESP","FRA","IND","BRA","JPN","USA"],"start":2015,"end":2024}'
```

A successful run or job submission returns HTTP 202. Example error body:

```json
{"error":{"status":403,"message":"Administrator required","request_id":"example"}}
```

Every request gets a request ID in the header, error body if applicable and structured log. Only the method, route template, account ID, response status, time and latency are recorded. Request bodies, query strings, tokens and credentials are excluded. The usage collection has a 30-day TTL. The usage screen groups by endpoint or user, with error percentage equal to 100 × errors / requests, counting HTTP statuses of 400 and above. API access logs use structured JSON. Container startup messages are separate.

All five data analytics routes accept optional ISO dates and an ISO alpha-3 country code. Lists accept page and limit, up to 100 rows per page. Dates are inclusive in UTC. Indicators use the surrounding calendar years. Responses include last successful timestamps and source completeness. Empty periods represent missing coverage, not an absence of disease.

- `global-summary` counts notices, locations and indicator coverage.
- `country-profile` joins notice counts with the latest country estimate in the period.
- `regional-comparison` compares notice totals with an unweighted mean of the available country estimates.
- `source-comparison` reports countries covered by both WHO and CDC. Overlap does not establish that the reports describe the same incident.
- `trends` aligns yearly publication counts across WHO and both CDC feeds.
- `my-usage` groups requests for the current authenticated account.

## Internal service

The versioned contract lives at `backend/app/rpc/ingestion.proto`. Regenerate the Python bindings from `backend` with `uv run --python 3.13 python -m grpc_tools.protoc -I. --python_out=. --grpc_python_out=. app/rpc/ingestion.proto`.

StartRun deduplicates by source and caller-generated request key. GetRun reads a stored state. ListRuns returns paginated history. WatchRun streams state changes, relayed at `/api/runs/{run_id}/watch` as SSE. The REST client sends a shared secret in metadata and sets 4-second unary and 90-second stream deadlines. The local private network uses plaintext gRPC. The status mapping is centralized in `backend/app/api/etl.py`.

| gRPC | HTTP |
|---|---|
| INVALID_ARGUMENT | 400 |
| NOT_FOUND | 404 |
| RESOURCE_EXHAUSTED | 429 |
| UNAVAILABLE | 503 |
| DEADLINE_EXCEEDED | 504 |
| UNAUTHENTICATED and other upstream faults | 502 |

## Live demonstration

1. Sign in, filter the dashboard, inspect the WHO and CDC chart and open a country in the atlas. Show the account's own API usage.
2. As administrator open Ingestion, run countries and WHO in turn, watch progress and inspect the raw fields and history. Check Sources.
3. Run `docker compose stop ingestion`, refresh Sources and the atlas. Restore with `docker compose start ingestion`. Stored analytics remain available.
4. Open Quantum. Submit the default six-country job and compare both partitions with the exhaustive optimum. A previous job remains accessible after restarting the API.
5. For a provider-only failure, run `FAIL_SOURCE=who docker compose up -d --no-deps ingestion`, then trigger WHO after its cooldown. Inspect stale data and age. Restore with `docker compose up -d --no-deps ingestion` and wait for recovery or retry manually.
