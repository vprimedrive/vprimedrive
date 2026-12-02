// POST {} with the user's JWT → returns a Paystack checkout URL for a ₦50
// card-verification charge. On success the webhook stores the reusable
// authorisation token (never card numbers) as a saved payment method.
import { corsHeaders, errorResponse, json } from "../_shared/http.ts";
import { userClient } from "../_shared/clients.ts";
import { paystack } from "../_shared/paystack.ts";
import { payerEmail } from "../_shared/email.ts";

export async function handle(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const { data: auth } = await userClient(req).auth.getUser();
  if (!auth?.user) return errorResponse("Sign in required", 401);
  const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
  if (!secret) return errorResponse("Paystack is not configured on the server", 503);
  try {
    const reference = `WAKACARD-${crypto.randomUUID().replace(/-/g, "").slice(0, 16).toUpperCase()}`;
    const init = await paystack(secret).initialize({
      email: payerEmail(auth.user),
      amountKobo: 5000,
      reference,
      callbackUrl: Deno.env.get("PAYSTACK_CALLBACK_URL") ?? "waka://payment-complete",
      metadata: { purpose: "add_card", user_id: auth.user.id },
    });
    return json({ authorization_url: init.authorizationUrl, reference });
  } catch (e) {
    return errorResponse((e as Error).message, 500);
  }
}

if (import.meta.main) Deno.serve(handle);
