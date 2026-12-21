# GlobalPulse project status

The integrated deployment uses a three-member MongoDB replica set, FastAPI, a private gRPC ingestion service, a Qiskit worker and Next.js. The explorer retains the year filter and zoom controls. The dashboard provides user analytics and administrator tools.

## Upgrading from the YugabyteDB deployment

This is a storage and authentication change. The new services do not read YSQL volumes or import previous accounts, jobs, refresh tokens or snapshots. Keep the old checkout, its environment and its volumes until any required data has been exported and reconciled. Use a fresh checkout for the new stack. Do not remove persistent volumes to switch implementations.

The earlier stack remains available at commit `303028d`. Use `git worktree add --detach ../GlobalPulse-ysql 303028d` to inspect it separately. Stop the old services before reusing local ports. Start the new deployment with `./start.sh` and follow the [setup guide](README.md#run-from-a-clean-checkout).

## Verification and remaining work

- [Operating guide](docs/platform.md) covers ingestion, roles, gRPC and failure demonstrations.
- [API notes](docs/api.md) describe route compatibility and payload changes.
- [Local measurements](docs/evaluation.md) cover HTTP load, the internal hop, outages and simulation. The benchmark predates the integration of the additional analytical routes.
- A hardware comparison still needs an authorized IBM run. Count previous submissions across deployments toward the team limit.
- The [course report](report/GlobalPulse.pdf) includes the technical evaluation and contributions. Complete the hours table before submission and prepare the presentation separately.
