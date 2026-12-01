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
