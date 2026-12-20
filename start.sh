#!/bin/sh
set -eu
if [ ! -f .env ]; then
  umask 077
  admin_password="$(openssl rand -hex 12)"
  {
    printf 'JWT_SECRET=%s\n' "$(openssl rand -hex 32)"
    printf 'INGESTION_SHARED_SECRET=%s\n' "$(openssl rand -hex 32)"
    printf 'ADMIN_PASSWORD=%s\n' "$admin_password"
  } > .env
  printf 'Admin user: admin\nAdmin password: %s\n' "$admin_password"
fi
if command -v docker >/dev/null 2>&1; then
  docker compose up --build
elif command -v podman >/dev/null 2>&1; then
  podman compose up --build
else
  echo 'Docker Compose or Podman Compose is required' >&2
  exit 1
fi
