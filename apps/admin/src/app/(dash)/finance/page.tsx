import Link from "next/link";
import { Suspense } from "react";
import { requireAdmin } from "@/lib/admin";
import { Card, CardHeader, Empty, ErrorNote, PageHeader, Stat, StatusBadge, Table, Td, Th } from "@/components/ui";
import { Filters } from "@/components/filters";
import { dateTime, naira, shortId, titleCase } from "@/lib/format";

export const metadata = { title: "Finance" };

export default async function Finance({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase } = await requireAdmin();
  let tx = supabase.from("v_transactions").select("*").order("created_at", { ascending: false }).limit(200);
  if (sp.type) tx = tx.eq("type", sp.type);
  if (sp.q) tx = tx.or(`user_name.ilike.%${sp.q}%,description.ilike.%${sp.q}%`);
  let pay = supabase.from("v_payments").select("*").order("created_at", { ascending: false }).limit(100);
  if (sp.pstatus) pay = pay.eq("status", sp.pstatus);
  const [{ data: stats }, txRes, payRes, { data: wstats }] = await Promise.all([supabase.rpc("admin_dashboard_stats"), tx, pay, supabase.rpc("admin_wallet_stats")]);
  const s = stats ?? {};
  const ws = wstats ?? {};
  return (
    <>
      <PageHeader title="Financial management" subtitle="Every kobo is traceable: passenger payment → driver earning + platform commission." />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4 xl:grid-cols-7">
        <Stat label="Passenger payments" value={naira(s.gross_volume_kobo)} />
        <Stat label="Driver earnings" value={naira(s.driver_earnings_kobo)} />
        <Stat label="Platform commissions" value={naira(s.platform_revenue_kobo)} accent />
        <Stat label="Payment failures" value={s.failed_payments ?? 0} />
        <Stat label="Refunds" value={naira(s.refunds_kobo)} />
        <Stat label="Pending withdrawals" value={naira(s.pending_withdrawals_kobo)} hint={`${s.pending_withdrawals ?? 0} requests`} />
        <Stat label="Completed payouts" value={naira(s.paid_out_kobo)} />
      </div>
      <div className="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Held in user wallets" value={<Link href="/wallets" className="hover:text-brand-700">{naira(ws.total_wallet_balance_kobo)}</Link>} hint="Liability: owed to users" />
        <Stat label="Wallet top-ups" value={naira(ws.topups_kobo)} hint={`${ws.topups_count ?? 0} via Paystack`} />
        <Stat label="Rides paid from wallets" value={naira(ws.wallet_ride_payments_kobo)} />
        <Stat label="Unwithdrawn driver earnings" value={naira(ws.driver_wallet_balance_kobo)} />
      </div>
      <Card className="mt-6">
        <CardHeader title="Payments" subtitle="Attempts per trip, including failures and retries" />
        <Suspense><Filters selects={[{ name: "pstatus", label: "Payment status", options: [["success", "Successful"], ["pending", "Pending"], ["failed", "Failed"], ["refunded", "Refunded"], ["abandoned", "Abandoned"]] }]} /></Suspense>
        <ErrorNote error={payRes.error} />
        {payRes.data?.length ? (
          <Table>
            <thead><tr><Th>Reference</Th><Th>Passenger</Th><Th>Trip</Th><Th>Provider</Th><Th>Status</Th><Th className="text-right">Amount</Th><Th className="text-right">Refunded</Th><Th>Date</Th></tr></thead>
            <tbody>{payRes.data.map((p) => (
              <tr key={p.id}>
                <Td className="font-mono text-xs">{p.reference}<div className="text-muted">{titleCase(p.purpose)}</div></Td>
                <Td>{p.passenger_name}</Td>
                <Td><Link className="font-mono text-xs text-brand-700" href={`/rides/${p.trip_id}`}>{shortId(p.trip_id)}</Link></Td>
                <Td className="capitalize">{p.provider}{p.channel ? <span className="text-muted"> · {p.channel}</span> : null}</Td>
                <Td><StatusBadge status={p.status} />{p.failure_reason && <div className="mt-0.5 text-xs text-danger">{p.failure_reason}</div>}</Td>
                <Td className="tabular text-right font-medium">{naira(p.amount_kobo)}</Td>
                <Td className="tabular text-right">{p.refunded_kobo ? naira(p.refunded_kobo) : "—"}</Td>
                <Td className="text-muted">{dateTime(p.paid_at ?? p.created_at)}</Td>
              </tr>))}
            </tbody>
          </Table>
        ) : <Empty title="No payments" />}
      </Card>
      <Card className="mt-6">
        <CardHeader title="Ledger" subtitle="Double-entry style records for payments, earnings, commissions, payouts and refunds" />
        <Suspense><Filters search="Search user or description…" selects={[{ name: "type", label: "Type", options: [["wallet_topup", "Wallet top-up"], ["trip_payment", "Trip payment"], ["driver_earning", "Driver earning"], ["commission", "Commission"], ["withdrawal", "Withdrawal"], ["refund", "Refund"], ["cancellation_fee", "Cancellation fee"]] }]} /></Suspense>
        <ErrorNote error={txRes.error} />
        {txRes.data?.length ? (
          <Table>
            <thead><tr><Th>When</Th><Th>Type</Th><Th>Account</Th><Th>Description</Th><Th>Trip</Th><Th className="text-right">Amount</Th></tr></thead>
            <tbody>{txRes.data.map((t) => (
              <tr key={t.id}>
                <Td className="text-muted">{dateTime(t.created_at)}</Td>
                <Td><StatusBadge status={t.type} /></Td>
                <Td>{t.user_name ?? <span className="font-medium">WAKA platform</span>}</Td>
                <Td className="max-w-[320px] truncate text-muted">{t.description}</Td>
                <Td>{t.trip_id ? <Link className="font-mono text-xs text-brand-700" href={`/rides/${t.trip_id}`}>{shortId(t.trip_id)}</Link> : "—"}</Td>
                <Td className={`tabular text-right font-medium ${t.direction === "credit" ? "text-brand-700" : ""}`}>{t.direction === "credit" ? "+" : "−"}{naira(t.amount_kobo)}</Td>
              </tr>))}
            </tbody>
          </Table>
        ) : <Empty title="No transactions match" />}
      </Card>
    </>
  );
}
