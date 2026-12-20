#!/bin/sh
set -eu
cd "$(dirname "$0")"
umask 077
if [ ! -f .env ]; then cp .env.example .env; fi
for key in JWT_SECRET GRPC_SECRET ADMIN_PASSWORD; do
  if ! grep -q "^$key=." .env; then
    printf '\n%s=%s\n' "$key" "$(openssl rand -hex 32)" >> .env
  fi
done
exec docker compose up --build -d
