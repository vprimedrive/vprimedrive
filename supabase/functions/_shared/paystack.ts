// Thin Paystack REST wrapper. Implements the PaymentProvider shape so another
// provider (e.g. Flutterwave) can be added behind the same functions.
export interface InitResult { authorizationUrl: string; accessCode: string; reference: string }
export interface VerifyResult {
  success: boolean;
  amountKobo: number;
  currency: string;
  channel?: string;
  gatewayResponse?: string;
  raw: Record<string, unknown>;
  authorization?: {
    authorization_code: string; reusable: boolean; signature: string; brand: string;
    last4: string; exp_month: string; exp_year: string; bank: string;
  };
  customerEmail?: string;
}
export interface PaymentProvider {
  initialize(p: { email: string; amountKobo: number; reference: string; callbackUrl?: string; metadata?: Record<string, unknown> }): Promise<InitResult>;
  verify(reference: string): Promise<VerifyResult>;
  chargeAuthorization(p: { email: string; amountKobo: number; reference: string; authorizationCode: string; metadata?: Record<string, unknown> }): Promise<VerifyResult>;
}

const BASE = "https://api.paystack.co";

function toVerify(data: Record<string, any>): VerifyResult {
  return {
    success: data?.status === "success",
    amountKobo: Number(data?.amount ?? 0),
    currency: data?.currency ?? "NGN",
    channel: data?.channel,
    gatewayResponse: data?.gateway_response,
    raw: data ?? {},
    authorization: data?.authorization,
    customerEmail: data?.customer?.email,
  };
}

export function paystack(secretKey: string): PaymentProvider {
  async function call(path: string, init: RequestInit = {}) {
    const res = await fetch(`${BASE}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${secretKey}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body?.status === false) throw new Error(body?.message ?? `Paystack error ${res.status}`);
    return body.data;
  }
  return {
    async initialize({ email, amountKobo, reference, callbackUrl, metadata }) {
      const data = await call("/transaction/initialize", {
        method: "POST",
        body: JSON.stringify({ email, amount: amountKobo, currency: "NGN", reference, callback_url: callbackUrl, metadata }),
      });
      return { authorizationUrl: data.authorization_url, accessCode: data.access_code, reference: data.reference };
    },
    async verify(reference) {
      return toVerify(await call(`/transaction/verify/${encodeURIComponent(reference)}`));
    },
    async chargeAuthorization({ email, amountKobo, reference, authorizationCode, metadata }) {
      return toVerify(await call("/transaction/charge_authorization", {
        method: "POST",
        body: JSON.stringify({ email, amount: amountKobo, reference, authorization_code: authorizationCode, currency: "NGN", metadata }),
      }));
    },
  };
}
