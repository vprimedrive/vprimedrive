// POST { withdrawal_id } — send a withdrawal to the driver's bank via Paystack Transfers.
// Allowed for finance/admin, or for the driver when automatic payouts cover the amount
// (checked by authorize_payout in the database). Completion arrives via the webhook.
// Paystack: disable "OTP for transfers" (Settings → Preferences) for API payouts.
import { corsHeaders, errorResponse, json } from "../_shared/http.ts";
import { serviceClient, userClient } from "../_shared/clients.ts";
import { paystack } from "../_shared/paystack.ts";

export async function handle(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const { withdrawal_id } = await req.json();
    const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
    if (!secret) return errorResponse("Paystack is not configured on the server", 503);
    const { data: w, error } = await userClient(req).rpc("authorize_payout", { p_withdrawal_id: withdrawal_id });
    if (error) return errorResponse(error.message, 403);
    const ps = paystack(secret);
    const admin = serviceClient();
    let recipient: string | null = w.recipient_code;
    if (!recipient) {
      if (!w.bank_code) return errorResponse("This withdrawal has no bank code; the driver must save a payout account");
      const resolved = await ps.resolveAccount(w.account_number, w.bank_code);
      recipient = await ps.createRecipient({ name: resolved.account_name, accountNumber: w.account_number, bankCode: w.bank_code });
      await admin.rpc("set_payout_recipient", { p_user: w.driver_id, p_account_name: resolved.account_name, p_recipient_code: recipient });
    }
    const t = await ps.transfer({ amountKobo: w.amount_kobo, recipient: recipient!, reference: w.reference, reason: "WAKA driver payout" });
    await admin.rpc("withdrawal_mark_processing", { p_withdrawal_id: withdrawal_id, p_transfer_code: t.transfer_code });
    if (t.status === "success") await admin.rpc("complete_withdrawal_transfer", { p_reference: w.reference, p_success: true });
    if (t.status === "otp") return errorResponse("Paystack requires OTP for transfers. Disable it in Paystack → Settings → Preferences to allow automatic payouts.", 409);
    return json({ status: t.status === "success" ? "paid" : "processing", transfer_code: t.transfer_code });
  } catch (e) {
    return errorResponse((e as Error).message, 500);
  }
}

if (import.meta.main) Deno.serve(handle);
