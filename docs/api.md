# GlobalPulse API

OpenAPI schemas are served at `http://127.0.0.1:8000/docs` in the Compose setup. Paths below are relative to the API host. Protected requests use `Authorization: Bearer <access_token>`. Unless stated otherwise, errors use `{"error":{"code":400,"message":"..."}}`; validation errors add `details`.

## Authentication and users

`POST /api/auth/register` accepts `{"username":"person","password":"at-least-8-characters"}` and creates a standard user (201). `POST /api/auth/login` takes the same body and returns `access_token`, `refresh_token`, `expires_in` (seconds), and `role`. Wrong usernames and wrong passwords both return 401 with `Invalid credentials`. `POST /api/auth/refresh` accepts `{"refresh_token":"..."}` and returns a fresh access token. `POST /api/auth/logout` accepts the same body and revokes that refresh token (204).

`GET`, `PUT`, and `DELETE /api/users/{id}` are available to the account owner or an admin; deletion is soft. `GET /api/users?page=1&limit=20&role=user` and `PUT /api/users/{id}/role` are admin-only. The latter accepts `{"role":"admin"}` or `{"role":"user"}`. List responses have `items`, `total`, `page`, and `limit`.

## Ingestion

Admin sources are `world_bank`, `who`, `cdc`, `cdc_travel`, `gdelt`, `gdacs`, and `usgs`. `POST /api/etl/{source}/run` returns 202 and `{"run_id":"...","status":"queued"}`. Repeating a request with the same `Idempotency-Key` header returns the same run. A source cooldown returns 429. `GET /api/etl/{source}/results` returns the latest run; `GET /api/etl/{source}/history?page=1&limit=20` returns paginated runs; `GET /api/etl/runs/{id}` returns one run. A run includes `status`, `started_at`, `ended_at`, `fetched`, `stored`, and `error`.

When `INGESTION_GRPC_URL` is configured, these REST routes call the internal ingestion service over gRPC. Its versioned contract is `backend/proto/ingestion.proto`. The client sets a five-second deadline. gRPC `INVALID_ARGUMENT`, `NOT_FOUND`, `RESOURCE_EXHAUSTED`, `UNAVAILABLE`, and `DEADLINE_EXCEEDED` map to HTTP 400, 404, 429, 503, and 504 respectively. The browser never calls gRPC directly.

## Analytics

All analytics read stored records and require login. `start=YYYY-MM-DD` and `end=YYYY-MM-DD` are optional on each route; an inverted range returns 400. Each response lists `incomplete_sources` so an absent source is visible.

- `GET /api/analytics/summary` returns `total_records`, `by_source`, and `by_country`. Example: `{"total_records":5,"by_source":{"who":3,"gdacs":2},"by_country":{"Spain":4},"incomplete_sources":["world_bank","cdc","cdc_travel","gdelt","usgs"]}`. Counts are stored records, not disease cases.
- `GET /api/analytics/countries/Spain` compares notice and hazard record counts and includes the latest stored World Bank life expectancy entry. This is geographic context, not a medical risk score.
- `GET /api/analytics/timeline?start=2026-01-01&end=2026-12-31&page=1&limit=30` aligns daily counts across sources. It returns `items` with a date and per-source counts, plus `total`, `page`, and `limit`.
- `GET /api/analytics/source-overlap` lists countries with notices from at least two publishers. A shared country alone does not confirm the same outbreak.
- `GET /api/analytics/hazard-context?page=1&limit=20` pairs notices and hazard records for the same country within 30 days. Co-occurrence does not imply causation. It returns paginated `items` and `total`.

## Administration, health, and quantum jobs

`GET /api/admin/records?source=who&page=1&limit=20` lists stored normalized records. `GET /api/admin/usage` aggregates requests, average latency, and errors by endpoint and requests by user. `GET /api/admin/sources` returns the latest run for each source. These routes require admin access.

`GET /health` (also `/api/health`) reports database, ingestion service, and external source run status. The public `/api/reports` and `/api/events` responses can serve stored records when providers fail; `stored_age_seconds` states their age.

`POST /api/quantum/jobs` is admin-only and accepts `{"items":["Spain","France","Germany","Italy"],"start":"2026-01-01","end":"2026-12-31"}`. It returns 202 and a job ID. `GET /api/quantum/jobs/{id}` returns queued, running, done or failed status and, when done, the groups, cut value, exact optimum, approximation ratio, and execution location. A country needs stored records in the chosen period. Simulator mode is the default.
