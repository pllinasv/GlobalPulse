# GlobalPulse API

OpenAPI schemas are served at `http://127.0.0.1:8000/docs` in the Compose setup. Paths below are relative to the API host. Protected requests use `Authorization: Bearer <access_token>`. Errors include a status, message and request identifier. The browser uses HTTP-only cookies.

## Authentication and users

Register with `POST /api/auth/register` and a JSON object containing name, email and a password of 10–128 characters. Login uses email and password at `POST /api/auth/login`. The response contains access and refresh tokens, expiry, role and user. Refresh rotates tokens. Logout revokes the refresh token. Both accept the refresh cookie or a JSON body containing refresh_token.

`GET`, `PUT`, and `DELETE /api/users/{id}` are available to the account owner or an admin; deletion is soft. `GET /api/users?page=1&limit=20&role=user` and `PUT /api/users/{id}/role` are admin-only. The latter accepts `{"role":"admin"}` or `{"role":"user"}`. List responses have `items`, `total`, `page`, and `limit`.

## Ingestion

Admin sources are `countries`, `indicators`, `who`, `cdc`, `travel`, `news`, `disasters`, `earthquakes`, `weather` and `firms`. Send a unique Idempotency-Key header with `POST /api/etl/{source}/run`. A successful request returns 202 and a run ID. Reuse the key on retry. Read the latest run at `GET /api/etl/{source}/results`, the paginated history at `GET /api/etl/{source}/history` and individual runs at `GET /api/etl/runs/{id}`. See the [internal service guide](platform.md#internal-service) for streaming and error mapping.

## Analytics

All analytics read stored records and require login. `start=YYYY-MM-DD` and `end=YYYY-MM-DD` are optional on the five routes below; an inverted range returns 400. Each response includes `sources`, keyed by provider label, with status, last success, age in seconds and last error. `incomplete_sources` lists providers whose snapshots are unavailable or stale; a healthy provider with no matching records is not listed. `period_coverage` echoes the requested dates and marks the period incomplete because only the latest provider snapshots are retained. Empty results cannot establish that no event occurred.

- `GET /api/analytics/summary` returns `total_records`, `by_source`, and `by_country`. Example: `{"total_records":5,"by_source":{"who":3,"gdacs":2},"by_country":{"Spain":4},"incomplete_sources":["cdc"],"sources":{"who":{"status":"live","age_seconds":42},"cdc":{"status":"stale","age_seconds":8200}},"period_coverage":{"from":null,"to":null,"complete":false,"reason":"Only the latest provider snapshots are retained; earlier publications may be missing."}}` (other source entries omitted). Counts are stored records, not disease cases.
- `GET /api/analytics/countries/Spain` compares notice and hazard record counts and includes the latest stored World Bank life expectancy entry. This is geographic context, not a medical risk score.
- `GET /api/analytics/timeline?start=2026-01-01&end=2026-12-31&page=1&limit=30` aligns daily counts across sources. It returns `items` with a date and per-source counts, plus `total`, `page`, and `limit`.
- `GET /api/analytics/source-overlap` lists countries with notices from at least two publishers. A shared country alone does not confirm the same outbreak.
- `GET /api/analytics/hazard-context?page=1&limit=20` pairs notices and hazard records for the same country within 30 days. Co-occurrence does not imply causation. It returns paginated `items` and `total`.

These five routes retain the original source labels. World Bank observations use January 1 of the reference year for date filters. The dashboard also uses [country, region, source and trend views](platform.md) with ISO country codes.

## Administration, health and quantum jobs

Administrators can query normalized data at `GET /api/admin/records?source=who&page=1&limit=20`. Its source filter accepts world_bank, who, cdc, cdc_travel, gdelt, gdacs and usgs. Use the ingestion names for `GET /api/admin/raw/{source}`. Usage and latest runs are at `/api/admin/usage` and `/api/admin/sources`.

`GET /health` and `GET /api/health` report database, ingestion and provider status. The authenticated reports and events routes include age_seconds per source.

Administrators can submit `{"items":["ESP","FRA","DEU","ITA"],"start":2015,"end":2024}` to `POST /api/quantum/jobs` and poll `GET /api/quantum/jobs/{id}`. Inputs are country codes and years. Jobs use shared life expectancy observations. See the [evaluation](evaluation.md) for the objective and hardware controls.

## Environment

Both routes require login. Each returns the latest successful snapshot with status, age_seconds and last_success. On provider failure the previous values remain available with a stale status. Before the first successful download the status is unavailable.

- `GET /api/weather/lleida` returns current conditions at 41.6176° N, 0.6200° E or a null current field. The model rounds and clamps dryness to 0–100 using `100 − humidity_pct + (temperature_c − 20) / 2 − 10 × precipitation_mm`. Wind strength is twice the speed in km/h capped at 100. The wind blows from the supplied compass bearing. These conversions are illustrative assumptions.
- `GET /api/hotspots` returns items and a limit of 500. The ingestion service deduplicates MODIS observations by satellite, time and coordinates. It retains the strongest detections above or equal to 80/100 confidence. The selected raw records are available at `/api/admin/raw/firms`. The time window refers to the provider file and can lag the current time. Use published for each detection's UTC acquisition time.
