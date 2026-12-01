import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { Card, CardHeader, Empty, ErrorNote, PageHeader, Stat, StatusBadge, Table, Td, Th } from "@/components/ui";
import { GrowthChart, RevenueChart, TripsChart, type DayPoint } from "@/components/charts";
import { naira, relative, shortId } from "@/lib/format";

export const metadata = { title: "Overview" };

export default async function Overview() {
  const { supabase } = await requireAdmin();
  const [statsRes, seriesRes, txRes, reqRes] = await Promise.all([
    supabase.rpc("admin_dashboard_stats"),
    supabase.rpc("admin_daily_series", { p_days: 14 }),
    supabase.from("v_transactions").select("*").order("created_at", { ascending: false }).limit(8),
    supabase.from("v_ride_requests").select("*").order("created_at", { ascending: false }).limit(8),
  ]);
  const s = statsRes.data ?? {};
  const series = (seriesRes.data ?? []) as DayPoint[];

  return (
    <>
      <PageHeader title="Overview" subtitle="Network health across passengers, drivers, trips and money." />
      <ErrorNote error={statsRes.error} />
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Registered users" value={s.total_users ?? 0} hint={`${s.total_passengers ?? 0} passengers`} />
        <Stat label="Drivers" value={s.total_drivers ?? 0} hint={`${s.approved_drivers ?? 0} approved`} />
        <Stat label="Pending applications" value={<Link href="/drivers?status=pending_review" className="hover:text-brand-700">{s.pending_drivers ?? 0}</Link>} hint="Awaiting verification" />
        <Stat label="Online now" value={s.online_drivers ?? 0} hint="Approved & available" accent />
        <Stat label="Active trips" value={<Link href="/live" className="hover:text-brand-700">{s.active_trips ?? 0}</Link>} hint={`${s.searching_requests ?? 0} searching`} />
        <Stat label="Completed trips" value={s.completed_trips ?? 0} hint={`${s.awaiting_payment ?? 0} awaiting payment`} />
        <Stat label="Gross volume" value={naira(s.gross_volume_kobo)} hint="Successful passenger payments" />
        <Stat label="Platform revenue" value={naira(s.platform_revenue_kobo)} hint="Commission + booking fees" accent />
        <Stat label="Driver earnings" value={naira(s.driver_earnings_kobo)} hint="Net of commission" />
        <Stat label="Pending withdrawals" value={<Link href="/withdrawals" className="hover:text-brand-700">{s.pending_withdrawals ?? 0}</Link>} hint={naira(s.pending_withdrawals_kobo)} />
        <Stat label="Failed payments" value={s.failed_payments ?? 0} hint="Retries allowed" />
        <Stat label="Flagged trips" value={<Link href="/rides?flagged=1" className="hover:text-brand-700">{s.flagged_trips ?? 0}</Link>} hint="GPS anomalies to review" />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Revenue — last 14 days" subtitle="Green: gross passenger payments · Black: platform revenue" />
          <div className="p-4">{series.length ? <RevenueChart data={series} /> : <Empty title="No data yet" />}</div>
        </Card>
        <Card>
          <CardHeader title="Trip activity" subtitle="Completed vs cancelled per day" />
          <div className="p-4">{series.length ? <TripsChart data={series} /> : <Empty title="No data yet" />}</div>
        </Card>
      </div>
      <Card className="mt-6">
        <CardHeader title="User growth & driver activity" subtitle="New sign-ups, driver applications and drivers who took trips" />
        <div className="p-4">{series.length ? <GrowthChart data={series} /> : <Empty title="No data yet" />}</div>
      </Card>

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Recent transactions" action={<Link href="/finance" className="text-sm font-medium text-brand-700">View all</Link>} />
          {txRes.data?.length ? (
            <Table>
              <thead><tr><Th>Type</Th><Th>User</Th><Th className="text-right">Amount</Th><Th>When</Th></tr></thead>
              <tbody>
                {txRes.data.map((t) => (
                  <tr key={t.id}>
                    <Td><StatusBadge status={t.type} /></Td>
                    <Td>{t.user_name ?? "VPrime platform"}</Td>
                    <Td className={`tabular text-right font-medium ${t.direction === "credit" ? "text-brand-700" : "text-ink"}`}>{t.direction === "credit" ? "+" : "−"}{naira(t.amount_kobo)}</Td>
                    <Td className="text-muted">{relative(t.created_at)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          ) : <Empty title="No transactions yet" />}
        </Card>
        <Card>
          <CardHeader title="Recent ride requests" action={<Link href="/rides" className="text-sm font-medium text-brand-700">View all</Link>} />
          {reqRes.data?.length ? (
            <Table>
              <thead><tr><Th>Request</Th><Th>Passenger</Th><Th>Route</Th><Th>Status</Th></tr></thead>
              <tbody>
                {reqRes.data.map((r) => (
                  <tr key={r.id}>
                    <Td className="font-mono text-xs">{r.trip_id ? <Link className="text-brand-700" href={`/rides/${r.trip_id}`}>{shortId(r.id)}</Link> : shortId(r.id)}</Td>
                    <Td>{r.passenger_name}</Td>
                    <Td className="max-w-[220px] truncate text-muted">{r.pickup_address} → {r.dropoff_address}</Td>
                    <Td><StatusBadge status={r.status} /></Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          ) : <Empty title="No ride requests yet" />}
        </Card>
      </div>
    </>
  );
}
