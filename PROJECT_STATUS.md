# GlobalPulse project status

This page is a handoff for the project team. It summarizes the implementation in this repository and the work that still needs to be completed. The separate project report is not included here.

## Implemented

- **Source data:** Existing WHO, CDC, CDC travel notices, World Bank, GDELT, GDACS and USGS integrations feed normalized reports and records. Upstream requests retry transient failures and existing report and event routes can fall back to stored data.
- **ETL:** Scheduled and administrator-triggered ingestion stores records and run history. Idempotency keys and source cooldowns are supported. Admin endpoints expose run status and history.
- **Database:** SQLAlchemy persistence supports local SQLite and the Compose deployment targets a three-node YugabyteDB YSQL cluster.
- **Authentication and roles:** Registration, login, short-lived access tokens, refresh and logout, user administration, and admin-only operations are implemented.
- **Analytics:** Five authenticated views cover summary totals, country context, timelines, source overlap and hazard context. These describe source reports and events, not verified disease case counts.
- **Web interface:** `/dashboard` includes sign-in, analytics, ETL controls and run status, user administration, stored records, request statistics and quantum job controls.
- **Service API:** A private gRPC ingestion service defines StartRun, GetRun, ListRuns and WatchRun in a versioned protobuf file. The REST API calls it with a deadline and shared secret.
- **Quantum option:** Users can submit stored Max-Cut jobs. A local Qiskit statevector QAOA run is compared with an exact classical solution. IBM hardware support is optional and disabled by default; demo operation is simulator-only.
- **Operations:** JSON request logs include request IDs; the health endpoint reports database, ingestion-service and source-run status. Docker and Podman Compose deployment files, a startup script, environment example and API notes are present.
- **Other app features:** Existing map, report-year filtering and fictional educational simulators remain in the application.

## Pending work

- **Run the full deployment:** The Compose file parses, but the full Podman build was interrupted while downloading/building images. Start it with `./start.sh`, then verify the database reaches three nodes, all services become healthy, and the dashboard and API work together.
- **Check startup and recovery:** Test service restarts, unavailable database/source behavior, scheduled ETL, and gRPC timeout or disconnection against the full stack.
- **Run load measurements:** `scripts/load_test.py` contains four 60-second runs across two API endpoints at 10 and 50 concurrent clients. Run it against a stable deployment with a user token; record baseline and post-optimization measurements for the project deliverables.
- **Review database assumptions:** Confirm YugabyteDB schema creation, generated IDs, JSON fields, and idempotent ETL behavior against a real three-node YSQL cluster. The nodes in this local Compose setup share one host and do not demonstrate host-level fault tolerance.
- **Review functional behavior:** Exercise the dashboard roles and permissions, pagination, refresh/logout, admin CRUD, all five analytics views, gRPC streaming, and simulator job persistence from the browser and API.
- **Decide on IBM hardware:** Current default and expected demo mode is simulator-only. If hardware is required, provide IBM credentials privately and test the optional path without committing secrets.
- **Project deliverables:** Prepare the required report and presentation separately, including team contributions and actual test/load results.

## Verification completed

- Backend unit tests: 15 passed with `cd backend && uv run python -m unittest discover -s tests -v`.
- Frontend checks: `pnpm lint` and `pnpm build` passed from `frontend/`.
- Compose configuration parsed successfully with Podman Compose.
- Full container build and end-to-end Compose verification are still pending.

## Start locally

Run `./start.sh` with Docker Compose or Podman Compose. It creates an ignored `.env` with generated secrets and prints the initial admin password once. Open `http://localhost:3000/dashboard` after startup. Keep `.env` and all provider credentials private.

For detailed API routes, payloads and local development notes, see [docs/api.md](docs/api.md) and [README.md](README.md).
