# GlobalPulse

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

The map uses Natural Earth boundaries at 1:50 million via world-atlas, projected with D3. Locations are approximate and the map does not provide street-level detail.
