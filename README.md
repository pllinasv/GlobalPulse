# GlobalPulse

## Project 2 platform

Run the complete three-node YugabyteDB, ingestion, API and web stack from a clean clone with `./start.sh`. The script creates an ignored `.env` with random JWT and service secrets and prints the initial admin password once. Docker Compose or Podman Compose is required. The dashboard is at `http://localhost:3000/dashboard`; the API OpenAPI page is at `http://127.0.0.1:8000/docs`. The three database nodes share one container host for local demonstration; production resilience needs nodes on separate hosts.

The API stores normalized records and ETL run logs in YugabyteDB's distributed SQL database. `POST /api/etl/{source}/run` queues an admin-triggered ingestion; `/results`, `/history`, and `/runs/{id}` show progress. The scheduler ingests source data in the background. The browser-facing API sends these requests to an internal gRPC service with a 5-second deadline and a shared secret. The service is not published outside the Docker network. Generated protobuf Python files are built from `backend/proto/ingestion.proto` by the backend Dockerfile.

Users register and sign in at `/dashboard`. Access tokens expire in 30 minutes; refresh tokens expire in seven days and are invalidated at logout. Admin accounts are bootstrapped from the ignored `.env`. Stored analytics are available at `/api/analytics/summary`, `/countries/{country}`, `/timeline`, `/source-overlap`, and `/hazard-context`. Source-overlap and hazard-context show source co-occurrence, not confirmed disease cases or causal effects. Admins can inspect raw records, request statistics, source runs, and users.

Optional quantum jobs use 4–10 countries' weekly stored report counts over a selected period. Edge weight is `1 − correlation` of the two weekly series, with explicit handling of flat series. Depth-one QAOA runs locally on a statevector and is compared with the exact Max-Cut over at most 1,024 assignments. `POST /api/quantum/jobs` returns 202 and a job ID; `GET /api/quantum/jobs/{id}` shows the stored result. Hardware is disabled unless `ENABLE_IBM_HARDWARE=1` and both `IBM_QUANTUM_API_KEY` and `IBM_QUANTUM_INSTANCE` are supplied to the backend. The platform caps hardware submissions at five jobs with 1,024 shots each. Hardware failures fall back to the local simulator.

For local development without Docker, use `DATABASE_URL=sqlite:///./globalpulse.db`, set a 32-character `JWT_SECRET`, then run `cd backend && uv sync && uv run uvicorn app.main:app --reload`. In another terminal run `cd frontend && pnpm install && pnpm dev`. To run the separate ingestion service locally, generate protobuf bindings with `cd backend && uv run python -m grpc_tools.protoc -Iproto --python_out=. --grpc_python_out=. proto/ingestion.proto`, then set `INGESTION_SHARED_SECRET` and start `uv run python -m app.ingestion_server`. Set `INGESTION_GRPC_URL=127.0.0.1:50051` for the REST API to use it. These variables are listed in `.env.example`.

Backend checks: `cd backend && uv run python -m unittest discover -s tests -v`. Frontend checks: `cd frontend && pnpm lint && pnpm build`. `scripts/load_test.py` runs four 60-second tests against a local instance only; set `LOAD_TEST_TOKEN` to a user access token before running it.

GlobalPulse is a global health monitoring and outbreak simulation app. It brings together a map of health-related reports and an interactive environment for exploring hypothetical disease-spread scenarios and response measures.

The app includes a live map and a separate simulation workspace.

1. **Global health map** — browse recent health and humanitarian reports by country or region, with filters, source links, and publication dates.
2. **Outbreak and forest fire simulators** — a retro-inspired 2D game where users run fictional scenarios, advance a timeline, and explore how model inputs and response measures can affect simulated outcomes. A stylized map can show the simulation spreading over time, with a side panel for scenario settings and indicators.

The simulator is for education and exploration. Its outputs are hypothetical, depend on simplified assumptions, and are not forecasts or medical advice.

## Data sources

- The classic map at `/classic` uses [OpenStreetMap standard tiles](https://operations.osmfoundation.org/policies/tiles/) through Leaflet. `frontend/public/world-land.svg` is a local fallback generated from [Natural Earth 1:110m land data](https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_110m_land.geojson), so geography remains visible if tiles fail to load. Review the tile usage policy before production deployment.
- [WHO Disease Outbreak News](https://www.who.int/emergencies/disease-outbreak-news) — official outbreak notices, queried through WHO's public JSON endpoint. No API key or app name is required. Notices without a country name recognizable in the title are omitted from the country map.
- [CDC Outbreaks RSS](https://www.cdc.gov/outbreaks/) — current outbreaks covered by CDC. This feed is US-focused, so its entries are mapped to the United States.
- [CDC Travel Health Notices RSS](https://wwwnc.cdc.gov/travel/page/rss) — current destination health notices, including disease outbreaks and other travel risks. WHO notices are marked as corroborated only when the country and a disease-specific title term also match a CDC travel notice.
- [World Bank Country API](https://api.worldbank.org/v2/country?format=json) — country names, codes, regions, and available coordinates for organizing and locating information. This endpoint does not require an API key.

The endpoint `GET /api/reports` combines World Bank country locations and life expectancy indicators with WHO Disease Outbreak News, CDC Outbreaks, and CDC Travel Health Notices. Country and indicator data are cached for one day; outbreak notices are cached for six hours. These providers require no API credentials. WHO notices are marked as corroborated only when the country and at least one disease-specific title term match a CDC travel notice; this is a source cross-reference, not a definitive epidemiological status. Life expectancy years vary by country. Notices are not a complete real-time case count or prediction.

The separate endpoint `GET /api/events` combines GDELT monitored news articles, GDACS disaster alerts, and significant earthquakes from USGS. News is media coverage, while GDACS alerts and USGS earthquake records are event data; each result includes its source. Results are cached briefly to limit upstream requests. These feeds are not a complete record of everything happening worldwide.

The app should display source attribution and report dates wherever source data is shown. These sources provide reporting and country reference data; the simulator uses its own documented rules and assumptions.

## API credentials

Keep provider credentials and configuration on the backend. Do not put secret keys in frontend code or commit them to the repository. Use backend environment variables and a local, untracked `.env` file for development. Add only the variable names (without real values) to any example configuration.

The current World Bank and WHO endpoints do not require API credentials. If additional providers are added later and issue API keys, store each key as a separate backend environment variable.

## Project structure

```text
frontend/             Next.js application (App Router and TypeScript)
  src/app/            Pages, layout, and global styles
backend/              FastAPI application
  app/api/            API route modules
  app/main.py         Application entry point
```

## Development setup

Requirements: Node.js 20.9 or newer, pnpm, uv, and Python 3.10 or newer. Install [pnpm](https://pnpm.io/installation) and [uv](https://docs.astral.sh/uv/getting-started/installation/) using their official instructions.

Start the API in one terminal:

```bash
cd backend
uv sync
uv run uvicorn app.main:app --reload
```

Start the frontend in another terminal:

```bash
cd frontend
pnpm install
pnpm dev
```

Open http://localhost:3000. The backend runs at http://127.0.0.1:8000, and its interactive API documentation is at http://127.0.0.1:8000/docs. The frontend proxies `/api/*` to the backend, so http://localhost:3000/api/health reaches the health endpoint. Set `BACKEND_URL` in `frontend/.env.local` if the backend is hosted elsewhere, then restart Next.js.

## Simulations

Open **Simulations** from the map or visit `/simulations`. Both models use a fictional island, independent of the live feeds. Run, pause, step, reset or scrub the timeline. Editing a setting starts a new run. Save up to four snapshots per model in the current browser and origin. Load a snapshot to restore its settings and timeline position. Compare snapshots at the same turn for a fair comparison.

Five cells start active. Each turn, an active cell has one chance to affect each untouched neighboring land cell, including diagonals. Updates take effect on the next turn. Fixed pseudo-random draws make runs repeatable. Water blocks spread. A run ends when no active cells remain or after 60 turns.

- **Outbreak** uses one person per cell and one day per turn. The per-neighbor chance is 0.23 × transmission × (1 − contact reduction), with percentages expressed as fractions. Recovered cells stay immune.
- **Forest fire** uses one hour per turn. A cell burns for three hours. The baseline chance is 0.32 × dryness × (1 − suppression). Eastward wind favors eastward spread and reduces westward spread. The slope control increases the effect of elevation differences on spread.

These are uncalibrated educational rules. They cannot forecast real outbreaks or fires. Run the model tests from `frontend` with `node --test tests/simulation.test.mjs` on Node 22.18+ with native TypeScript support.

## Next steps for development

**Finish and harden the data feeds** — verify provider behavior in the deployed environment, improve country and location matching, and show clear per-source update times and availability.

Improve accessibility and small-screen layouts across the maps and data panels.

## Map explorer

The vector atlas opens at `/`. The previous `/preview` link still works. Visit `/classic` for the Leaflet map. Use the wheel, pinch, double-click or the zoom buttons to magnify the map. Drag to pan. With the map focused, use the arrow keys to pan, + and − to zoom and Home to reset.

Dashed rings group nearby locations at the current zoom. Their numbers count records across the group. Select a group to zoom in or a single marker to read the underlying records. The timeline filters by publication date. Optional arcs link notices to their publishers and do not represent transmission.

The map uses Natural Earth boundaries at 1:110 million via world-atlas, projected with D3. Locations are approximate and the map does not provide street-level detail.
