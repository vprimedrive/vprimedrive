// Driver payout bank account.
// { action: "banks" } → list of Nigerian banks
// { action: "resolve", bank_code, account_number } → verified account name (Paystack) 
// { action: "save", bank_code, bank_name, account_number, account_name? } → resolve, create Paystack transfer recipient, save
import { corsHeaders, errorResponse, json } from "../_shared/http.ts";
import { serviceClient, userClient } from "../_shared/clients.ts";
import { NIGERIAN_BANKS } from "../_shared/banks.ts";
import { paystack } from "../_shared/paystack.ts";

export async function handle(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const body = await req.json();
    const user = userClient(req);
    const { data: auth } = await user.auth.getUser();
    if (!auth?.user) return errorResponse("Sign in required", 401);
    const { data: mode } = await user.rpc("get_my_context");
    const live = mode?.payments_mode === "paystack" && Deno.env.get("PAYSTACK_SECRET_KEY");
    const ps = live ? paystack(Deno.env.get("PAYSTACK_SECRET_KEY")!) : null;

    if (body.action === "banks") return json({ banks: ps ? await ps.listBanks() : NIGERIAN_BANKS, simulated: !ps });
    if (!/^\d{10}$/.test(String(body.account_number ?? ""))) return errorResponse("Account numbers have 10 digits");

    const resolved = ps ? await ps.resolveAccount(body.account_number, body.bank_code)
      : { account_name: body.account_name || mode?.profile?.full_name?.toUpperCase() || "DEMO ACCOUNT", account_number: body.account_number };
    if (body.action === "resolve") return json({ account_name: resolved.account_name, simulated: !ps });

    if (body.action === "save") {
      const { error } = await user.rpc("save_payout_account", { p_bank_code: body.bank_code, p_bank_name: body.bank_name, p_account_number: body.account_number, p_account_name: resolved.account_name });
      if (error) return errorResponse(error.message);
      if (ps) {
        const recipient = await ps.createRecipient({ name: resolved.account_name, accountNumber: body.account_number, bankCode: body.bank_code });
        await serviceClient().rpc("set_payout_recipient", { p_user: auth.user.id, p_account_name: resolved.account_name, p_recipient_code: recipient });
      }
      return json({ saved: true, account_name: resolved.account_name, verified: Boolean(ps) });
    }
    return errorResponse("Unknown action");
  } catch (e) {
    return errorResponse((e as Error).message, 500);
  }
}

if (import.meta.main) Deno.serve(handle);
