// Paystack → VPrime webhook. Configure in Paystack Dashboard → Settings →
// API Keys & Webhooks: https://<project>.supabase.co/functions/v1/paystack-webhook
// Deploy with --no-verify-jwt (Paystack doesn't send a Supabase JWT); the
// HMAC signature is what authenticates the request.
import { json } from "../_shared/http.ts";
import { serviceClient } from "../_shared/clients.ts";
import { verifyPaystackSignature } from "../_shared/paystack-signature.ts";
import { paystack } from "../_shared/paystack.ts";
import { settle } from "../_shared/settle.ts";

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  const secret = Deno.env.get("PAYSTACK_SECRET_KEY") ?? "";
  const raw = await req.text();
  if (!(await verifyPaystackSignature(secret, raw, req.headers.get("x-paystack-signature")))) {
    return json({ error: "invalid signature" }, 401);
  }
  const event = JSON.parse(raw);
  const reference: string | undefined = event?.data?.reference;
  if (!reference) return json({ ignored: true });

  try {
    // Card-verification charge from payments-add-card: save the token only.
    if (event.data?.metadata?.purpose === "add_card") {
      const verified = await paystack(secret).verify(reference);
      const userId = event.data.metadata.user_id;
      if (verified.success && verified.authorization?.reusable && userId) {
        await serviceClient().rpc("save_payment_authorization", {
          p_user: userId, p_email: verified.customerEmail ?? "", p_authorization_code: verified.authorization.authorization_code,
          p_signature: verified.authorization.signature, p_brand: verified.authorization.brand, p_last4: verified.authorization.last4,
          p_exp_month: verified.authorization.exp_month, p_exp_year: verified.authorization.exp_year, p_bank: verified.authorization.bank,
        });
      }
      return json({ received: true, card_saved: verified.success });
    }
    if (event.event === "charge.success" || event.event === "charge.failed") {
      // Never trust the webhook body alone for money: re-verify with Paystack.
      const verified = await paystack(secret).verify(reference);
      const result = await settle(serviceClient(), reference, verified);
      return json({ received: true, result });
    }
    return json({ received: true, ignored: event.event });
  } catch (e) {
    // 500 makes Paystack retry later; settlement is idempotent.
    return json({ error: (e as Error).message }, 500);
  }
});
