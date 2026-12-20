#!/bin/sh
set -eu
YSQL=/home/yugabyte/bin/ysqlsh
attempt=0
until "$YSQL" -h yb1 -U yugabyte -d yugabyte -tAc 'SELECT count(*) FROM yb_servers()' 2>/dev/null | tr -d '[:space:]' | grep -q '^3$'; do
  attempt=$((attempt + 1))
  if [ "$attempt" -ge 60 ]; then
    echo 'YugabyteDB cluster did not reach three nodes' >&2
    exit 1
  fi
  sleep 2
done
if ! "$YSQL" -h yb1 -U yugabyte -d yugabyte -tAc "SELECT 1 FROM pg_database WHERE datname = 'globalpulse'" | tr -d '[:space:]' | grep -q '^1$'; then
  "$YSQL" -h yb1 -U yugabyte -d yugabyte -c 'CREATE DATABASE globalpulse'
fi
