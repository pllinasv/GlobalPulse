# GlobalPulse

GlobalPulse is a global health monitoring and outbreak simulation app. It brings together a map of health-related reports and an interactive environment for exploring hypothetical disease-spread scenarios and response measures.

The project is being built as two connected experiences:

1. **Global health map** — browse recent health and humanitarian reports by country or region, with filters, source links, and publication dates.
2. **Outbreak simulator** — a retro-inspired 2D game where users run fictional scenarios, advance a timeline, and explore how model inputs and response measures can affect simulated outcomes. A stylized map can show the simulation spreading over time, with a side panel for scenario settings and indicators.

The simulator is for education and exploration. Its outputs are hypothetical, depend on simplified assumptions, and are not forecasts or medical advice.

## Data sources

- The interactive map uses [OpenStreetMap standard tiles](https://operations.osmfoundation.org/policies/tiles/) through Leaflet. `frontend/public/world-land.svg` is a local fallback generated from [Natural Earth 1:110m land data](https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_110m_land.geojson), so geography remains visible if tiles fail to load. Review the tile usage policy before production deployment.
- [ReliefWeb API](https://apidoc.reliefweb.int/) — reports and disaster-related information that can provide context for the map. Reports should not automatically be interpreted as verified disease case counts. ReliefWeb requires an approved `appname` on API requests.
- [World Bank Country API](https://api.worldbank.org/v2/country?format=json) — country names, codes, regions, and available coordinates for organizing and locating information. This endpoint does not require an API key.

The app should display source attribution and report dates wherever source data is shown. These sources provide reporting and country reference data; the simulator will use its own documented rules and assumptions.

## API credentials

Keep provider credentials and configuration on the backend. Do not put secret keys in frontend code or commit them to the repository. Use backend environment variables and a local, untracked `.env` file for development. Add only the variable names (without real values) to any example configuration.

For the APIs currently planned, ReliefWeb requires an approved `appname`; its documentation does not require a secret API key for ordinary read/search requests. The World Bank country endpoint is keyless. If additional providers are added later and issue API keys, store each key as a separate backend environment variable.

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

## Planned development

1. Build the map, country selection, and report feed.
2. Integrate and normalize country metadata and ReliefWeb reports in the backend.
3. Add source attribution, publication dates, and filters.
4. Implement a transparent, fictional outbreak simulation with a retro 2D game interface, map, and timeline.
5. Add scenario comparison and refine the interface.
