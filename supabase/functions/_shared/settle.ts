import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { serviceClient } from "./clients.ts";
import type { VerifyResult } from "./paystack.ts";

/** Idempotently settle a payment from a verified provider result. */
export async function settle(admin: SupabaseClient, reference: string, v: VerifyResult) {
  const { data, error } = await admin.rpc("finalize_payment", {
    p_reference: reference,
    p_success: v.success,
    p_amount_kobo: v.amountKobo,
    p_provider_payload: { gateway_response: v.gatewayResponse, channel: v.channel, id: v.raw?.id, paid_at: v.raw?.paid_at },
    p_failure_reason: v.success ? null : v.gatewayResponse ?? "Payment failed",
    p_channel: v.channel ?? null,
  });
  if (error) throw error;

  // Save a reusable card for one-tap payments next time (token only, never card data).
  if (v.success && v.authorization?.reusable && v.authorization.authorization_code) {
    const { data: pay } = await admin.from("payments").select("passenger_id").eq("reference", reference).single();
    if (pay) {
      await admin.rpc("save_payment_authorization", {
        p_user: pay.passenger_id,
        p_email: v.customerEmail ?? "",
        p_authorization_code: v.authorization.authorization_code,
        p_signature: v.authorization.signature,
        p_brand: v.authorization.brand,
        p_last4: v.authorization.last4,
        p_exp_month: v.authorization.exp_month,
        p_exp_year: v.authorization.exp_year,
        p_bank: v.authorization.bank,
      });
    }
  }
  return data;
}

/** Idempotently settle a wallet top-up and keep the card for one-tap funding. */
export async function settleTopup(reference: string, v: VerifyResult) {
  const admin = serviceClient();
  const { data, error } = await admin.rpc("finalize_wallet_topup", {
    p_reference: reference, p_success: v.success, p_amount_kobo: v.amountKobo,
    p_payload: { gateway_response: v.gatewayResponse, channel: v.channel, id: v.raw?.id }, p_failure_reason: v.success ? null : v.gatewayResponse ?? "Failed", p_channel: v.channel ?? null,
  });
  if (error) throw error;
  if (v.success && v.authorization?.reusable) {
    const { data: t } = await admin.from("wallet_topups").select("user_id").eq("reference", reference).single();
    if (t) await admin.rpc("save_payment_authorization", { p_user: t.user_id, p_email: v.customerEmail ?? "", p_authorization_code: v.authorization.authorization_code,
      p_signature: v.authorization.signature, p_brand: v.authorization.brand, p_last4: v.authorization.last4, p_exp_month: v.authorization.exp_month,
      p_exp_year: v.authorization.exp_year, p_bank: v.authorization.bank });
  }
  return data;
}
