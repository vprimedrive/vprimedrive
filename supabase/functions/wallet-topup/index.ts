// Fund the WAKA wallet.
// POST { amount_kobo, payment_method_id? }      → simulated top-up, saved-card charge, or Paystack checkout URL
// POST { action: "verify", reference }          → verify after returning from checkout
import { corsHeaders, errorResponse, json } from "../_shared/http.ts";
import { serviceClient, userClient } from "../_shared/clients.ts";
import { paystack } from "../_shared/paystack.ts";
import { payerEmail } from "../_shared/email.ts";
import { settleTopup } from "../_shared/settle.ts";


export async function handle(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const body = await req.json();
    const user = userClient(req);
    const { data: auth } = await user.auth.getUser();
    if (!auth?.user) return errorResponse("Sign in required", 401);
    const secret = Deno.env.get("PAYSTACK_SECRET_KEY");

    if (body.action === "verify") {
      const { data: t } = await user.from("wallet_topups").select("status, provider").eq("reference", body.reference).maybeSingle();
      if (!t) return errorResponse("Top-up not found", 404);
      if (t.status !== "pending" || t.provider !== "paystack" || !secret) return json({ status: t.status });
      const v = await paystack(secret).verify(body.reference);
      if (!v.success && ["abandoned", "ongoing", "pending"].includes(String(v.raw?.status))) return json({ status: "pending" });
      return json(await settleTopup(body.reference, v));
    }

    const { data: topup, error } = await user.rpc("create_wallet_topup", { p_amount_kobo: body.amount_kobo, p_payment_method_id: body.payment_method_id ?? null });
    if (error) return errorResponse(error.message);
    if (topup.provider === "simulated") return json({ mode: "simulated", topup });
    if (!secret) return errorResponse("Paystack is not configured on the server (PAYSTACK_SECRET_KEY).", 503);
    const provider = paystack(secret);
    const email = payerEmail(auth.user);
    const metadata = { purpose: "wallet_topup", topup_id: topup.id, user_id: auth.user.id };

    if (body.payment_method_id) {
      const { data: s } = await serviceClient().from("payment_method_secrets").select("authorization_code, customer_email").eq("payment_method_id", body.payment_method_id).single();
      if (s) {
        const v = await provider.chargeAuthorization({ email: s.customer_email || email, amountKobo: topup.amount_kobo, reference: topup.reference, authorizationCode: s.authorization_code, metadata });
        return json({ mode: "paystack", charged: true, result: await settleTopup(topup.reference, v), reference: topup.reference });
      }
    }
    const init = await provider.initialize({ email, amountKobo: topup.amount_kobo, reference: topup.reference, metadata, callbackUrl: Deno.env.get("PAYSTACK_CALLBACK_URL") ?? "waka://payment-complete" });
    await serviceClient().from("wallet_topups").update({ authorization_url: init.authorizationUrl }).eq("id", topup.id);
    return json({ mode: "paystack", authorization_url: init.authorizationUrl, reference: topup.reference });
  } catch (e) {
    return errorResponse((e as Error).message, 500);
  }
}

if (import.meta.main) Deno.serve(handle);
