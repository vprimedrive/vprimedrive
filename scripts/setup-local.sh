#!/usr/bin/env bash
# One-command local test environment:
#   Supabase (Docker) + migrations + demo data + .env files for both apps.
# Usage: bash scripts/setup-local.sh [LAN_IP]
#   LAN_IP: your computer's Wi-Fi IP so a phone on the same network can connect
#           (default: auto-detected; falls back to 127.0.0.1 for simulators).
set -euo pipefail
cd "$(dirname "$0")/.."
command -v docker >/dev/null || { echo "Docker is required for a local Supabase (or use Supabase cloud — see README)."; exit 1; }

echo "▸ Installing dependencies"; pnpm install
echo "▸ Starting Supabase";       npx supabase start
echo "▸ Applying migrations + demo seed"; npx supabase db reset --no-confirm 2>/dev/null || npx supabase db reset

eval "$(npx supabase status -o env | sed 's/^/export /')"
LAN_IP="${1:-$( (ipconfig getifaddr en0 2>/dev/null || hostname -I 2>/dev/null | awk '{print $1}') || true)}"
LAN_IP="${LAN_IP:-127.0.0.1}"
PHONE_URL="${API_URL/127.0.0.1/$LAN_IP}"

cat > apps/admin/.env.local <<ENV
NEXT_PUBLIC_SUPABASE_URL=$API_URL
NEXT_PUBLIC_SUPABASE_ANON_KEY=$ANON_KEY
ENV
cat > apps/mobile/.env <<ENV
EXPO_PUBLIC_SUPABASE_URL=$PHONE_URL
EXPO_PUBLIC_SUPABASE_ANON_KEY=$ANON_KEY
EXPO_PUBLIC_ENABLE_DEV_TOOLS=true
EXPO_PUBLIC_DEMO_LOCATION=true
ENV

echo
echo "✅ WAKA is ready for a test run"
echo "   Admin dashboard:  pnpm admin          → http://localhost:3000  (admin@waka.test / WAKA123!)"
echo "   Mobile app:       pnpm mobile         → scan the QR code with Expo Go (phone on the same Wi-Fi)"
echo "   Supabase Studio:  $STUDIO_URL"
echo "   Headless journey: SUPABASE_URL=$API_URL SUPABASE_ANON_KEY=$ANON_KEY pnpm simulate"
