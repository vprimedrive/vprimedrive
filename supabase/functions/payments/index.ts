// Single entry point for every payment action, so the whole payments stack
// deploys as ONE function:  /functions/v1/payments/<action>
//   payments-initialize · payments-verify · payments-add-card · payments-refund
//   wallet-topup · payout-account · payouts-process · paystack-webhook
// Deployed with verify_jwt = false because Paystack's webhook carries no JWT.
// Every other action authenticates the caller itself (auth.getUser / RPC
// permission checks), exactly as when deployed as separate functions.
import { corsHeaders, errorResponse } from "../_shared/http.ts";
import { handle as initialize } from "../payments-initialize/index.ts";
import { handle as verify } from "../payments-verify/index.ts";
import { handle as addCard } from "../payments-add-card/index.ts";
import { handle as refund } from "../payments-refund/index.ts";
import { handle as walletTopup } from "../wallet-topup/index.ts";
import { handle as payoutAccount } from "../payout-account/index.ts";
import { handle as payoutsProcess } from "../payouts-process/index.ts";
import { handle as webhook } from "../paystack-webhook/index.ts";
import { handle as devTestCharge } from "../dev-test-charge/index.ts";

const routes: Record<string, (req: Request) => Promise<Response>> = {
  "payments-initialize": initialize, "payments-verify": verify, "payments-add-card": addCard, "payments-refund": refund,
  "wallet-topup": walletTopup, "payout-account": payoutAccount, "payouts-process": payoutsProcess, "paystack-webhook": webhook,
  "dev-test-charge": devTestCharge,
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const action = new URL(req.url).pathname.split("/").filter(Boolean).pop() ?? "";
  const route = routes[action];
  if (!route) return errorResponse(`Unknown payments action "${action}"`, 404);
  return route(req);
});
