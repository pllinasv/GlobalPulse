# GlobalPulse

GlobalPulse is a global health monitoring and outbreak simulation app. It brings together a map of health-related reports and an interactive environment for exploring hypothetical disease-spread scenarios and response measures.

The app includes a live map and a separate simulation workspace.

1. **Global health map** — browse recent health and humanitarian reports by country or region, with filters, source links, and publication dates.
2. **World outbreak game and forest fire simulator** — a turn-based fictional world game where each daily choice changes spread and the world response, plus a separate fire simulation on a map of Lleida.

The simulator is for education and exploration. Its outputs are hypothetical, depend on simplified assumptions, and are not forecasts or medical advice.

## Infrastructure

[![GlobalPulse services, Docker networks, data sources and persistence](docs/infrastructure.svg)](docs/infrastructure.pdf)

[Print the diagram (PDF)](docs/infrastructure.pdf) · [High-resolution image (PNG)](docs/infrastructure.png) · [Editable diagram (Excalidraw)](docs/infrastructure.excalidraw) · [Vector image (SVG)](docs/infrastructure.svg) · [Service details](docs/platform.md)

## Data sources

- The classic map at `/classic` uses [OpenStreetMap standard tiles](https://operations.osmfoundation.org/policies/tiles/) through Leaflet. `frontend/public/world-land.svg` is a local fallback generated from [Natural Earth 1:110m land data](https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_110m_land.geojson), so geography remains visible if tiles fail to load. Review the tile usage policy before production deployment.
- [WHO Disease Outbreak News](https://www.who.int/emergencies/disease-outbreak-news) — official outbreak notices, queried through WHO's public JSON endpoint. No API key or app name is required. Notices without a country name recognizable in the title are omitted from the country map.
- [CDC Outbreaks RSS](https://www.cdc.gov/outbreaks/) — current outbreaks covered by CDC. This feed is US-focused, so its entries are mapped to the United States.
- [CDC Travel Health Notices RSS](https://wwwnc.cdc.gov/travel/page/rss) — current destination health notices, including disease outbreaks and other travel risks. WHO notices are marked as corroborated only when the country and a disease-specific title term also match a CDC travel notice.
- [World Bank Country API](https://api.worldbank.org/v2/country?format=json) — country names, codes, regions, and available coordinates for organizing and locating information. This endpoint does not require an API key.

The endpoint `GET /api/reports` combines World Bank country locations and life expectancy indicators with WHO Disease Outbreak News, CDC Outbreaks, and CDC Travel Health Notices. The ingestion service refreshes countries and indicators daily and notices every six hours. These providers require no API credentials. WHO notices are marked as corroborated only when the country and at least one disease-specific title term match a CDC travel notice; this is a source cross-reference, not a definitive epidemiological status. Life expectancy years vary by country. Notices are not a complete real-time case count or prediction.

Select **Hotspots** in the explorer to see thermal detections from [NASA FIRMS](https://firms.modaps.eosdis.nasa.gov/content/active_fire/). The map shows up to 500 MODIS detections from the global 24-hour file, ranked by fire radiative power among observations with confidence of at least 80/100. Select a marker or search the feed for satellite, UTC time, coordinates and power in megawatts. One fire can generate multiple detections and other heat sources can trigger detections. Country labels use simplified boundaries.

The separate endpoint `GET /api/events` combines GDELT monitored news articles, GDACS disaster alerts, and significant earthquakes from USGS. News is media coverage, while GDACS alerts and USGS earthquake records are event data; each result includes its source. MongoDB keeps the most recent successful snapshots. These feeds are not a complete record of everything happening worldwide.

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

## Project report

Read the [English report](report/GlobalPulse.pdf) or download the [LaTeX project with figures](report/GlobalPulse-LaTeX.zip). To rebuild the PDF, run `tectonic GlobalPulse.tex` from the `report` directory.

## Run from a clean checkout

If upgrading from YugabyteDB, read the [storage transition notes](PROJECT_STATUS.md) first. Existing data is not automatically migrated.

Install Docker with Compose v2.20.2 or newer and OpenSSL. Run from the repository root in a POSIX shell.

```sh
./start.sh
```

Open [GlobalPulse](http://localhost:3000). Initial downloads and the MongoDB election can take several minutes. Use **Create an account** for standard access. The bootstrap administrator email and generated password are the `ADMIN_EMAIL` and `ADMIN_PASSWORD` entries of the local, ignored `.env`. Keep them private. Changing the file after the first launch does not reset an existing password. Use the profile form to change it. Never share the output of `docker compose config` with resolved secrets.

- [Dashboard](http://localhost:3000/dashboard) shows analytics, profile and source freshness. Administrators also get accounts, ingestion, usage and quantum jobs.
- [Service status](http://127.0.0.1:8000/api/health) reports MongoDB, gRPC and provider health. A new database starts empty. Refresh the explorer after the initial ingestion.
- [Interactive OpenAPI](http://127.0.0.1:8000/docs) includes request examples and abbreviated responses. The service uses the `/api` prefix to share the browser origin with Next.js.
- [Design, API examples and demo](docs/platform.md) and [measured load, resilience, gRPC and QAOA results](docs/evaluation.md).

Stop with `docker compose down` to retain the data. The local Compose stack exposes only the web and API ports on loopback. Its isolated replica set has no database credentials. Do not expose it on a public network. Keep the environment file and volumes together when moving this local installation.

## Example API calls

After startup, check service health without signing in.

```sh
base=http://127.0.0.1:8000/api
curl -fsS "$base/health"
```

For authenticated requests, create an account in the web app and run this block in the same terminal. Python 3 prompts for your credentials so the password stays out of shell history. The example uses a temporary cookie file and discards the login response containing tokens.

```sh
(
  set -e
  jar=$(mktemp)
  trap 'rm -f "$jar"' EXIT
  printf 'Account email: '
  read -r email
  python3 -c 'import getpass,json,sys; print(json.dumps(dict(email=sys.argv[1], password=getpass.getpass())))' "$email" |
    curl -fsS -c "$jar" -o /dev/null -H 'Content-Type: application/json' --data-binary @- "$base/auth/login"

  curl -fsS -b "$jar" "$base/auth/me"
  curl -fsS -b "$jar" "$base/analytics/global-summary"
  curl -fsS -b "$jar" "$base/analytics/trends?country=ESP&start=2020-01-01&end=2025-12-31"
  curl -fsS -b "$jar" -X POST "$base/auth/logout"
)
```

The trends query returns annual counts for Spain from the stored feeds. Results may be empty until the first ingestion finishes. See [administrator examples](docs/platform.md#rest-examples) for ingestion and quantum jobs.

## Tests

```sh
(cd backend && uv run --python 3.13 --frozen python -m unittest discover -s tests)
(cd frontend && pnpm install --frozen-lockfile && pnpm lint && node --test tests/*.mjs)
docker compose run --rm --no-deps quantum python -m unittest test_worker
```

Use Node 22.18+ and pnpm 10.28.2 for local frontend tests. The backend tests use isolated MongoDB fixtures and mocked providers. The last command requires the initial Compose build.

## Simulations

Open **Simulations** from the map or visit `/simulations`. The game runs locally. Administrators can optionally use stored World Bank data to select groups. Choose one of twelve countries as the origin. Each day, spend fictional evolution points on local growth, network reach, or a slower world response, or save the points. Advancing a day updates the map, awards points and records new countries reached. The run ends when every game country has been reached with at least 50% average spread, the world response reaches 100, or 45 days pass. The route network and percentages are invented game rules, not a population or disease model.

Each country's spread level increases by 4, plus 3 per local-reach upgrade, a small level bonus and a fixed pseudo-random variation. Linked countries become active after the source reaches level 30; the activation chance rises with travel-network upgrades and falls as the fictional response grows. Each day awards two points plus one for each newly reached country. Response grows with total spread, new arrivals and travel upgrades, and falls with low-profile upgrades. The exact rules are in `frontend/src/app/simulations/world-game.ts`; a fixed draw makes the same choices reproducible. Country links are a hand-built game network, not actual travel or transmission data.

### Travel and interventions

Start the world game, select a country and advance a turn. Turquoise lines show outbound routes from the selection. Amber arrows trace the actual new arrivals in the game that day. Traveler counts are fictional and illustrate movement on open links. Their magnitude does not set the arrival probability.

**Close borders** blocks incoming and outgoing routes. **Health response** halves local growth, rounded up. Both controls persist by country for the current game. **Compare scenarios** projects the next 3, 7 or 14 days with and without the selected measures, saving points on each turn. The table shows each run’s last day, which may be earlier if that game ends. Neither projection changes the live game.

Administrators can open **Quantum · country groups** and submit an eight-country Max-Cut job. The existing worker uses shared years from 2015–2024. The player can apply either local QAOA simulator group to replace the current health response selection. The grouping is an educational example based on life expectancy. It does not estimate intervention effectiveness.

### Forest fire in Lleida

Select **Forest fire** to explore a 64 × 38 grid over Lleida. The streets, parks, Segre river and Seu Vella outline come from [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under the ODbL. Vegetation and slope are synthetic. The model excludes river cells from ignition and spread.

Run, pause, step, reset or scrub its timeline. Editing a setting starts a new run. Save up to four snapshots in the current browser and origin. Load a snapshot to restore its settings and timeline position.

Choose **Use current weather** to restart with [Open-Meteo](https://open-meteo.com/) conditions for Lleida. The display uses local time. At each restart the model fixes wind and dryness for the whole run. Save the original scenario first to compare both outcomes. Suppression and slope stay unchanged.

Four cells near the Seu Vella start burning. Each turn, an active cell has one chance to affect each untouched neighboring land cell, including diagonals. Updates take effect on the next turn. Fixed pseudo-random draws make runs repeatable. Water blocks spread. A run ends when no active cells remain or after 60 turns.

Each turn represents one hour. A cell burns for three hours. The baseline chance is 0.32 × dryness × (1 − suppression). Wind favors travel downwind. The bearing indicates where the wind comes from. The slope control increases the effect of elevation differences on spread.

These are uncalibrated educational rules. They cannot forecast real outbreaks or fires. Run both simulation test suites from `frontend` with `node --test tests/*.mjs` on Node 22.18+ with native TypeScript support.

## Deployment considerations

Check source terms before redistributing data. The dashboard reports freshness and failures for each feed. Country names in headlines remain a heuristic.

Improve accessibility and small-screen layouts across the maps and data panels.

## Map explorer

The vector atlas opens at `/`. The previous `/preview` link still works. Visit `/classic` for the Leaflet map. Use the wheel, pinch, double-click or the zoom buttons to magnify the map. Drag to pan. With the map focused, use the arrow keys to pan, + and − to zoom and Home to reset.

The atlas fills the viewport. Drag any window by its grip, or focus the grip and use the arrow keys. Shift moves it in larger steps. **Manage windows** on the right restores individual windows, hides them all or resets the layout. Use the corner grip to resize windows and the minus button to minimize them. Search and timeline resize horizontally. Choose one of three numbered layouts under **Manage windows**. Each saves positions, sizes and visibility for the signed-in account on this browser. The layer selector switches datasets. Search, select a country or open a marker to read records without leaving the map.

Open the **GlobalPulse** menu for these tools.

- **Presentation** hides map controls and requests full screen when available. Press Escape to return. The replay speed button cycles through 0.5×, 1×, 2× and 4×. Each step represents a publication timestamp, so playback intervals do not represent elapsed calendar time.
- **Global search** is available with Cmd+K or Ctrl+K on signed-in pages. Search pages, countries, notices and events.
- **Compare countries** overlays World Bank life expectancy histories and lists annual values. Gaps indicate missing data.
- **Alerts** watches new records for a layer and optional location. The visible atlas checks feeds every minute. A badge on the menu shows unread matches. Rules and read state stay on this browser for this account.
- **Export report** uses the current filters and selected location. Download a CSV or choose Save as PDF in the browser print dialog.

Dashed rings group nearby locations at the current zoom. Their numbers count records across the group. Select a group to zoom in or a single marker to read the underlying records. The timeline filters by publication date. Optional arcs link notices to their publishers and do not represent transmission.

The map uses Natural Earth boundaries at 1:50 million via world-atlas, projected with D3. Locations are approximate and the map does not provide street-level detail.
