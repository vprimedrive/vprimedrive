// TEST MODE ONLY. Pays one of the caller's own payments with Paystack's
// official test card through the Charge API, so an end-to-end Paystack
// transaction can be exercised without the hosted checkout page.
// Refused unless the server key is a TEST key (sk_test_…) and WAKA's
// developer simulation is enabled. No real money can move.
//   POST { kind: "wallet_topup", amount_kobo }  → funds the caller's wallet
//   POST { kind: "trip", trip_id }              → pays the caller's trip
import { corsHeaders, errorResponse, json } from "../_shared/http.ts";
import { serviceClient, userClient } from "../_shared/clients.ts";
import { paystack } from "../_shared/paystack.ts";
import { payerEmail } from "../_shared/email.ts";
import { settle, settleTopup } from "../_shared/settle.ts";

// Paystack's documented test card (PIN 0000, OTP 123456 if asked).
const TEST_CARD = { number: "4084084084084081", cvv: "408", expiry_month: "12", expiry_year: "2030" };

async function ps(secret: string, path: string, body: unknown) {
  const res = await fetch(`https://api.paystack.co${path}`, {
    method: "POST", headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok && j?.status === false) throw new Error(j?.message ?? `Paystack error ${res.status}`);
  return j.data ?? {};
}

export async function handle(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const secret = Deno.env.get("PAYSTACK_SECRET_KEY") ?? "";
    if (!secret.startsWith("sk_test_")) return errorResponse("Test charges are only available with a Paystack TEST key", 403);
    const user = userClient(req);
    const { data: auth } = await user.auth.getUser();
    if (!auth?.user) return errorResponse("Sign in required", 401);
    const { data: sim } = await user.rpc("simulation_enabled");
    if (!sim) return errorResponse("Developer simulation is disabled", 403);
    const body = await req.json();

    let reference: string, amount: number;
    if (body.kind === "wallet_topup") {
      const { data: t, error } = await user.rpc("create_wallet_topup", { p_amount_kobo: body.amount_kobo, p_payment_method_id: null });
      if (error) return errorResponse(error.message);
      if (t.provider !== "paystack") return errorResponse("Switch payments mode to Paystack first");
      reference = t.reference; amount = t.amount_kobo;
    } else if (body.kind === "trip") {
      const { data: p, error } = await user.rpc("prepare_trip_payment", { p_trip_id: body.trip_id, p_payment_method_id: null });
      if (error) return errorResponse(error.message);
      if (p.status === "success") return json({ status: "already_paid" });
      if (p.provider !== "paystack") return errorResponse("Switch payments mode to Paystack first");
      reference = p.reference; amount = p.amount_kobo;
    } else return errorResponse("kind must be wallet_topup or trip");

    let step = await ps(secret, "/charge", { email: payerEmail(auth.user), amount, reference, card: TEST_CARD, metadata: { purpose: body.kind, test_charge: true } });
    for (let i = 0; i < 3 && step?.status && step.status !== "success" && step.status !== "failed"; i++) {
      if (step.status === "send_pin") step = await ps(secret, "/charge/submit_pin", { pin: "0000", reference });
      else if (step.status === "send_otp") step = await ps(secret, "/charge/submit_otp", { otp: "123456", reference });
      else break;
    }
    const v = await paystack(secret).verify(reference);
    const result = body.kind === "wallet_topup" ? await settleTopup(reference, v) : await settle(serviceClient(), reference, v);
    return json({ reference, paystack_status: v.raw?.status, gateway: v.gatewayResponse, channel: v.channel, result });
  } catch (e) {
    return errorResponse((e as Error).message, 500);
  }
}

if (import.meta.main) Deno.serve(handle);
