// Paystack → WAKA webhook: https://<project>.supabase.co/functions/v1/paystack-webhook
// Deploy with --no-verify-jwt; the HMAC-SHA512 signature authenticates the request.
// Money-moving events are always re-verified with Paystack's API before settling.
import { json } from "../_shared/http.ts";
import { serviceClient } from "../_shared/clients.ts";
import { verifyPaystackSignature } from "../_shared/paystack-signature.ts";
import { paystack } from "../_shared/paystack.ts";
import { settle, settleTopup } from "../_shared/settle.ts";

export async function handle(req: Request): Promise<Response> {
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  const secret = Deno.env.get("PAYSTACK_SECRET_KEY") ?? "";
  const raw = await req.text();
  if (!(await verifyPaystackSignature(secret, raw, req.headers.get("x-paystack-signature")))) {
    return json({ error: "invalid signature" }, 401);
  }
  const event = JSON.parse(raw);
  const data = event?.data ?? {};
  const admin = serviceClient();
  const ps = paystack(secret);

  try {
    // ---- Payouts (Paystack Transfers)
    if (String(event.event).startsWith("transfer.")) {
      const reference = String(data.reference ?? "").toUpperCase();
      if (!reference.startsWith("WAKAPAY-")) return json({ ignored: true });
      const ok = event.event === "transfer.success";
      const { data: r, error } = await admin.rpc("complete_withdrawal_transfer", {
        p_reference: reference, p_success: ok, p_reason: ok ? null : data.reason ?? data.status ?? event.event,
      });
      if (error) throw error;
      return json({ received: true, result: r });
    }

    // ---- Refunds (recorded when issued; surface failures to admins)
    if (String(event.event).startsWith("refund.")) {
      if (event.event === "refund.failed") {
        await admin.rpc("notify_admins", { p_type: "refund_failed", p_title: "Card refund failed",
          p_body: `Paystack could not complete refund for ${data.transaction_reference ?? data.transaction?.reference ?? "a transaction"}.`, p_data: data });
      }
      return json({ received: true });
    }

    const reference: string | undefined = data.reference;
    if (!reference) return json({ ignored: true });
    if (event.event !== "charge.success" && event.event !== "charge.failed") return json({ received: true, ignored: event.event });

    // ---- Card verification charge from payments-add-card: save the token only.
    if (data.metadata?.purpose === "add_card") {
      const v = await ps.verify(reference);
      const userId = data.metadata.user_id;
      if (v.success && v.authorization?.reusable && userId) {
        await admin.rpc("save_payment_authorization", {
          p_user: userId, p_email: v.customerEmail ?? "", p_authorization_code: v.authorization.authorization_code,
          p_signature: v.authorization.signature, p_brand: v.authorization.brand, p_last4: v.authorization.last4,
          p_exp_month: v.authorization.exp_month, p_exp_year: v.authorization.exp_year, p_bank: v.authorization.bank,
        });
      }
      return json({ received: true, card_saved: v.success });
    }

    const v = await ps.verify(reference);
    // ---- Wallet funding
    if (data.metadata?.purpose === "wallet_topup" || reference.startsWith("WAKATOP-")) {
      return json({ received: true, result: await settleTopup(reference, v) });
    }
    // ---- Ride payment
    return json({ received: true, result: await settle(admin, reference, v) });
  } catch (e) {
    // 500 makes Paystack retry later; every settlement is idempotent.
    return json({ error: (e as Error).message }, 500);
  }
}

if (import.meta.main) Deno.serve(handle);
