// POST { trip_id, payment_method_id? } with the passenger's JWT.
// - simulated mode: returns the pending payment; the app settles it via the
//   guarded simulate_payment RPC (demo only).
// - paystack mode: charges a saved card, or returns a Paystack checkout URL.
import { corsHeaders, errorResponse, json } from "../_shared/http.ts";
import { serviceClient, userClient } from "../_shared/clients.ts";
import { paystack } from "../_shared/paystack.ts";
import { payerEmail } from "../_shared/email.ts";
import { settle } from "../_shared/settle.ts";

export async function handle(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const { trip_id, payment_method_id } = await req.json();
    if (!trip_id) return errorResponse("trip_id is required");
    const user = userClient(req);
    const { data: auth } = await user.auth.getUser();
    if (!auth?.user) return errorResponse("Sign in required", 401);

    // Permission checks and amount come from the database, never the client.
    const { data: payment, error } = await user.rpc("prepare_trip_payment", { p_trip_id: trip_id, p_payment_method_id: payment_method_id ?? null });
    if (error) return errorResponse(error.message);
    if (payment.status === "success") return json({ mode: payment.provider, payment, already_paid: true });
    if (payment.provider === "simulated") return json({ mode: "simulated", payment });

    const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
    if (!secret) return errorResponse("Paystack is not configured on the server (PAYSTACK_SECRET_KEY).", 503);
    const provider = paystack(secret);
    const admin = serviceClient();
    const email = payerEmail(auth.user);
    const metadata = { trip_id, payment_id: payment.id, purpose: payment.purpose };

    if (payment_method_id) {
      const { data: secretRow } = await admin.from("payment_method_secrets").select("authorization_code, customer_email")
        .eq("payment_method_id", payment_method_id).single();
      if (secretRow) {
        const result = await provider.chargeAuthorization({
          email: secretRow.customer_email || email, amountKobo: payment.amount_kobo, reference: payment.reference,
          authorizationCode: secretRow.authorization_code, metadata,
        });
        const settled = await settle(admin, payment.reference, result);
        return json({ mode: "paystack", charged: true, result: settled, payment_id: payment.id });
      }
    }

    const init = await provider.initialize({
      email, amountKobo: payment.amount_kobo, reference: payment.reference, metadata,
      callbackUrl: Deno.env.get("PAYSTACK_CALLBACK_URL") ?? "waka://payment-complete",
    });
    await admin.from("payments").update({ authorization_url: init.authorizationUrl, access_code: init.accessCode }).eq("id", payment.id);
    return json({ mode: "paystack", authorization_url: init.authorizationUrl, reference: payment.reference, payment_id: payment.id });
  } catch (e) {
    return errorResponse((e as Error).message, 500);
  }
}

if (import.meta.main) Deno.serve(handle);
