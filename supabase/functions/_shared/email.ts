/**
 * Email to give Paystack for a payer. Demo accounts use the reserved `.test`
 * domain, which Paystack rejects; map those (and missing emails) to the
 * reserved example.com domain so receipts are never sent to a stranger.
 */
export function payerEmail(user: { id: string; email?: string | null }): string {
  const e = (user.email ?? "").trim().toLowerCase();
  if (e && /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(e) && !/\.(test|local|invalid|example)$/.test(e)) return e;
  const local = (e.split("@")[0] || "user").replace(/[^a-z0-9._-]/g, "") || "user";
  return `${local}.${user.id.slice(0, 8)}@example.com`;
}
