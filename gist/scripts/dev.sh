#!/usr/bin/env bash
# Starts everything for local development: Postgres, Redis, MinIO (Docker),
# runs migrations, then the API and the Expo dev server side by side.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f apps/api/.env ] || cp .env.example apps/api/.env
if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
  docker compose up -d
  echo "Waiting for Postgres..."
  for i in $(seq 1 30); do docker compose exec -T postgres pg_isready -U gist >/dev/null 2>&1 && break; sleep 1; done
else
  echo "Docker is not running: expecting Postgres on localhost:5432 (and optionally Redis on :6379)."
fi
npm run db:migrate
npx concurrently -k -n api,mobile -c blue,green "npm run dev:api" "npm run dev:mobile"
