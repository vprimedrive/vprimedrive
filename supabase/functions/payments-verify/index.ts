// POST { reference } — called by the app after returning from checkout.
// Verifies with Paystack server-to-server, then settles idempotently. The
// webhook does the same, whichever arrives first wins.
import { corsHeaders, errorResponse, json } from "../_shared/http.ts";
import { serviceClient, userClient } from "../_shared/clients.ts";
import { paystack } from "../_shared/paystack.ts";
import { settle } from "../_shared/settle.ts";

export async function handle(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const { reference } = await req.json();
    if (!reference) return errorResponse("reference is required");
    const user = userClient(req);
    // RLS: only the passenger (or an admin) can see this payment.
    const { data: payment } = await user.from("payments").select("id, status, provider").eq("reference", reference).maybeSingle();
    if (!payment) return errorResponse("Payment not found", 404);
    if (payment.status !== "pending") return json({ status: payment.status });
    if (payment.provider !== "paystack") return errorResponse("Not a Paystack payment");
    const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
    if (!secret) return errorResponse("Paystack is not configured", 503);
    const result = await paystack(secret).verify(reference);
    if (!result.success && ["abandoned", "ongoing", "pending"].includes(String(result.raw?.status))) {
      return json({ status: "pending", gateway_status: result.raw?.status });
    }
    return json(await settle(serviceClient(), reference, result));
  } catch (e) {
    return errorResponse((e as Error).message, 500);
  }
}

if (import.meta.main) Deno.serve(handle);
