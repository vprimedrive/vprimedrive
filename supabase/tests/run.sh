#!/usr/bin/env bash
# Spins up a throwaway PostgreSQL+PostGIS cluster, applies the Supabase shim,
# all migrations and the seed, then runs every *.test.sql file.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
PORT="${PGPORT_TEST:-54329}"
DATA="$(mktemp -d /tmp/vprime-pg-XXXX)"
RUNAS=""
if [ "$(id -u)" = "0" ]; then chown postgres "$DATA"; RUNAS="runuser -u postgres --"; fi

cleanup() { $RUNAS "$PGBIN/pg_ctl" -D "$DATA" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$DATA"; }
trap cleanup EXIT

$RUNAS "$PGBIN/initdb" -D "$DATA" -U postgres -A trust >/dev/null
$RUNAS "$PGBIN/pg_ctl" -D "$DATA" -o "-p $PORT -k /tmp -c listen_addresses=''" -l "$DATA/log" -w start >/dev/null

PSQL=(psql -h /tmp -p "$PORT" -U postgres -d postgres -v ON_ERROR_STOP=1 -q -X)
"${PSQL[@]}" -f "$HERE/supabase_shim.sql"
for f in "$ROOT"/migrations/*.sql; do
  echo "migrate  $(basename "$f")"
  "${PSQL[@]}" -f "$f"
done
echo "seed     seed.sql"
"${PSQL[@]}" -f "$ROOT/seed.sql"

status=0
for t in "$HERE"/*.test.sql; do
  echo "test     $(basename "$t")"
  if ! "${PSQL[@]}" -f "$t"; then status=1; fi
done
for extra in ${EXTRA_SQL:-}; do "${PSQL[@]}" -f "$extra"; done
if [ "${KEEP_DB:-}" = "1" ]; then echo "KEEP_DB set — press enter to stop"; read -r; fi
exit $status
