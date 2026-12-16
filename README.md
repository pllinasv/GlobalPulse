# GlobalPulse

GlobalPulse is a global health monitoring and outbreak simulation app. It brings together a map of health-related reports and an interactive environment for exploring hypothetical disease-spread scenarios and response measures.

The project is being built as two connected experiences:

1. **Global health map** — browse recent health and humanitarian reports by country or region, with filters, source links, and publication dates.
2. **Outbreak simulator** — a retro-inspired 2D game where users run fictional scenarios, advance a timeline, and explore how model inputs and response measures can affect simulated outcomes. A stylized map can show the simulation spreading over time, with a side panel for scenario settings and indicators.

The simulator is for education and exploration. Its outputs are hypothetical, depend on simplified assumptions, and are not forecasts or medical advice.

## Data sources

- The interactive map uses [OpenStreetMap standard tiles](https://operations.osmfoundation.org/policies/tiles/) through Leaflet. `frontend/public/world-land.svg` is a local fallback generated from [Natural Earth 1:110m land data](https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_110m_land.geojson), so geography remains visible if tiles fail to load. Review the tile usage policy before production deployment.
- [WHO Disease Outbreak News](https://www.who.int/emergencies/disease-outbreak-news) — official outbreak notices, queried through WHO's public JSON endpoint. No API key or app name is required. Notices without a country name recognizable in the title are omitted from the country map.
- [CDC Outbreaks RSS](https://www.cdc.gov/outbreaks/) — current outbreaks covered by CDC. This feed is US-focused, so its entries are mapped to the United States.
- [CDC Travel Health Notices RSS](https://wwwnc.cdc.gov/travel/page/rss) — current destination health notices, including disease outbreaks and other travel risks. WHO notices are marked as corroborated only when the country and a disease-specific title term also match a CDC travel notice.
- [World Bank Country API](https://api.worldbank.org/v2/country?format=json) — country names, codes, regions, and available coordinates for organizing and locating information. This endpoint does not require an API key.

The endpoint `GET /api/reports` combines World Bank country locations and life expectancy indicators with WHO Disease Outbreak News, CDC Outbreaks, and CDC Travel Health Notices. Country and indicator data are cached for one day; outbreak notices are cached for six hours. These providers require no API credentials. WHO notices are marked as corroborated only when the country and at least one disease-specific title term match a CDC travel notice; this is a source cross-reference, not a definitive epidemiological status. Life expectancy years vary by country. Notices are not a complete real-time case count or prediction.

The separate endpoint `GET /api/events` combines GDELT monitored news articles, GDACS disaster alerts, and significant earthquakes from USGS. News is media coverage, while GDACS alerts and USGS earthquake records are event data; each result includes its source. Results are cached briefly to limit upstream requests. These feeds are not a complete record of everything happening worldwide.

The app should display source attribution and report dates wherever source data is shown. These sources provide reporting and country reference data; the simulator will use its own documented rules and assumptions.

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

## Next steps for development

The health report map and global events feed are in place. Continue development in these areas:

1. **Finish and harden the data feeds** — verify provider behavior in the deployed environment, improve country and location matching, and show clear per-source update times and availability.
2. **Build the outbreak simulator** — create a fictional, educational scenario with a map, timeline, configurable transmission and response assumptions, and controls to pause, advance, or reset the simulation. Explain the model and its limitations in the interface. Do not present its output as a real outbreak forecast or medical advice.
3. **Build a forest-fire simulator** — create a separate fictional scenario on a grid or map where fire can spread between fuel cells. Let users adjust wind, fuel dryness, terrain, and response actions; show how those assumptions affect the simulated spread over time. Clearly state that the simplified simulation is for exploration and is not a wildfire prediction or emergency guidance.
4. **Compare and save scenarios** — allow users to compare outbreak or fire scenarios and their assumptions without mixing simulated results with live reports or hazard observations.
5. **Improve accessibility and small-screen layouts** across the maps, data panels, and both simulators.
