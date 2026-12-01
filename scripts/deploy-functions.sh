#!/usr/bin/env bash
# Deploy all WAKA edge functions and their secrets to a linked Supabase project.
#   1. npx supabase link --project-ref <ref>
#   2. cp supabase/functions/.env.example supabase/functions/.env  (fill in keys)
#   3. bash scripts/deploy-functions.sh
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f supabase/functions/.env ] && npx supabase secrets set --env-file supabase/functions/.env
for f in payments-initialize payments-verify payments-add-card payments-refund wallet-topup payout-account payouts-process maps; do
  npx supabase functions deploy "$f"
done
# Called by Paystack / database webhooks, which don't carry a Supabase JWT (they're HMAC / secret-authenticated).
npx supabase functions deploy paystack-webhook --no-verify-jwt
npx supabase functions deploy send-push --no-verify-jwt
echo "Deployed. Set the Paystack webhook URL to: https://<project-ref>.supabase.co/functions/v1/paystack-webhook"
