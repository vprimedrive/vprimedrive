// POST { dispute_id, amount_kobo, decision } — refund a Paystack card payment
// to the original payment method. Admin/finance only (checked in the database).
import { corsHeaders, errorResponse, json } from "../_shared/http.ts";
import { serviceClient, userClient } from "../_shared/clients.ts";
import { paystack } from "../_shared/paystack.ts";

export async function handle(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const { dispute_id, amount_kobo, decision } = await req.json();
    if (!decision) return errorResponse("Record the decision");
    const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
    if (!secret) return errorResponse("Paystack is not configured on the server", 503);
    const { data: auth, error } = await userClient(req).rpc("authorize_card_refund", { p_dispute_id: dispute_id, p_amount_kobo: amount_kobo });
    if (error) return errorResponse(error.message, 403);
    const r = await paystack(secret).refund({ transactionReference: auth.reference, amountKobo: amount_kobo, note: decision });
    const { error: recErr } = await serviceClient().rpc("record_card_refund", { p_dispute_id: dispute_id, p_amount_kobo: amount_kobo, p_decision: decision, p_provider_ref: String(r.id), p_admin: auth.admin_id });
    if (recErr) return errorResponse(`Refund sent to Paystack (${r.id}) but recording failed: ${recErr.message}`, 500);
    return json({ status: r.status, refund_id: r.id });
  } catch (e) {
    return errorResponse((e as Error).message, 500);
  }
}

if (import.meta.main) Deno.serve(handle);
