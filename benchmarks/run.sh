#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
for ttl in 0 10; do
  ANALYTICS_CACHE_SECONDS=$ttl docker compose up -d --no-deps api
  retries=30
  until curl --max-time 3 -fsS "http://127.0.0.1:${API_PORT:-8000}/api/health" >/dev/null 2>&1; do
    retries=$((retries - 1))
    if [ "$retries" -eq 0 ]; then echo "API unavailable" >&2; exit 1; fi
    sleep 2
  done
  for users in 10 30; do
    echo "cache=$ttl users=$users"
    docker run --rm --network globalpulse_default -e VUS=$users -i grafana/k6:latest run --quiet - <benchmarks/load.js
  done
done
