#!/usr/bin/env bash
# Deploy all WAKA edge functions and their secrets to a linked Supabase project.
#   1. npx supabase link --project-ref <ref>
#   2. cp supabase/functions/.env.example supabase/functions/.env  (fill in keys)
#   3. bash scripts/deploy-functions.sh
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f supabase/functions/.env ] && npx supabase secrets set --env-file supabase/functions/.env
# All payment actions (and the Paystack webhook) are served by one function:
#   /functions/v1/payments/<action>. It checks the caller itself, and Paystack's webhook has no JWT.
npx supabase functions deploy payments --no-verify-jwt
npx supabase functions deploy maps
npx supabase functions deploy send-push --no-verify-jwt
echo "Deployed. Paystack webhook URL: https://<project-ref>.supabase.co/functions/v1/payments/paystack-webhook"
