import { describe, expect, it } from "vitest";
import { hmacSha512Hex, verifyPaystackSignature } from "../../../supabase/functions/_shared/paystack-signature";
import { searchDemoPlaces } from "../src";

describe("Paystack webhook signature", () => {
  const secret = "sk_test_abc123";
  const body = JSON.stringify({ event: "charge.success", data: { reference: "WAKA-1", amount: 135000 } });
  it("accepts a correctly signed body", async () => {
    const sig = await hmacSha512Hex(secret, body);
    expect(sig).toHaveLength(128);
    expect(await verifyPaystackSignature(secret, body, sig)).toBe(true);
  });
  it("rejects tampered bodies, wrong secrets and missing headers", async () => {
    const sig = await hmacSha512Hex(secret, body);
    expect(await verifyPaystackSignature(secret, body.replace("135000", "1"), sig)).toBe(false);
    expect(await verifyPaystackSignature("sk_test_other", body, sig)).toBe(false);
    expect(await verifyPaystackSignature(secret, body, null)).toBe(false);
    expect(await verifyPaystackSignature("", body, sig)).toBe(false);
  });
});

describe("demo places", () => {
  it("searches by name and sorts by proximity", () => {
    expect(searchDemoPlaces("airport", { lat: 9.05, lng: 7.49 })[0].id).toBe("abj-airport");
    expect(searchDemoPlaces("mall", { lat: 6.6, lng: 3.35 })[0].id).toBe("lag-ikeja-mall");
  });
});
