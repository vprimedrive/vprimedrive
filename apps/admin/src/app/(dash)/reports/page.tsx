import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { Card, CardHeader, Empty, PageHeader, Stat, Table, Td, Th } from "@/components/ui";
import { GrowthChart, RevenueChart, TripsChart, type DayPoint } from "@/components/charts";
import { ExportButton } from "./export-button";
import { formatDistance, formatDuration, naira } from "@/lib/format";

export const metadata = { title: "Reports" };

export default async function Reports({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const days = Math.min(365, Math.max(7, Number((await searchParams).days ?? 30)));
  const { supabase } = await requireAdmin();
  const since = new Date(Date.now() - days * 86400000).toISOString();
  const [{ data: series }, { data: trips }, { data: drivers }] = await Promise.all([
    supabase.rpc("admin_daily_series", { p_days: days }),
    supabase.from("trips").select("status,total_fare_kobo,active_ms,distance_m,stationary_ms,cancelled_by,passenger_id,is_flagged").gte("created_at", since),
    supabase.from("v_drivers").select("user_id,full_name,completed_trips,net_earnings_kobo,rating_avg,plate_number").eq("status", "approved").order("net_earnings_kobo", { ascending: false }).limit(10),
  ]);
  const all = trips ?? [];
  const done = all.filter((t) => t.status === "completed");
  const cancelled = all.filter((t) => t.status === "cancelled");
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  const pts = (series ?? []) as DayPoint[];

  return (
    <>
      <PageHeader title="Reports & analytics" subtitle={`Last ${days} days`} actions={<>
        {[7, 30, 90].map((d) => <Link key={d} href={`/reports?days=${d}`} className={`rounded-full px-3 py-1.5 text-sm font-medium ${d === days ? "bg-ink text-white" : "bg-white ring-1 ring-line"}`}>{d}d</Link>)}
        <ExportButton days={days} />
      </>} />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-6">
        <Stat label="Trips" value={all.length} />
        <Stat label="Completion rate" value={`${all.length ? Math.round((done.length / all.length) * 100) : 0}%`} />
        <Stat label="Cancellation rate" value={`${all.length ? Math.round((cancelled.length / all.length) * 100) : 0}%`} />
        <Stat label="Average fare" value={naira(Math.round(avg(done.map((t) => Number(t.total_fare_kobo)))))} accent />
        <Stat label="Avg active driving" value={formatDuration(avg(done.map((t) => Number(t.active_ms))))} hint={`${formatDuration(avg(done.map((t) => Number(t.stationary_ms))))} avg stationary`} />
        <Stat label="Avg distance" value={formatDistance(avg(done.map((t) => Number(t.distance_m))))} hint={`${all.filter((t) => t.is_flagged).length} flagged trips`} />
      </div>
      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Card><CardHeader title="Revenue" /><div className="p-4">{pts.length ? <RevenueChart data={pts} /> : <Empty title="No data" />}</div></Card>
        <Card><CardHeader title="Trips" /><div className="p-4">{pts.length ? <TripsChart data={pts} /> : <Empty title="No data" />}</div></Card>
      </div>
      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Card><CardHeader title="Growth & driver activity" /><div className="p-4">{pts.length ? <GrowthChart data={pts} /> : <Empty title="No data" />}</div></Card>
        <Card>
          <CardHeader title="Top drivers by net earnings" subtitle="All time" />
          {drivers?.length ? <Table><thead><tr><Th>#</Th><Th>Driver</Th><Th className="text-right">Trips</Th><Th className="text-right">Net</Th><Th className="text-right">Rating</Th></tr></thead>
            <tbody>{drivers.map((d, i) => <tr key={d.user_id}><Td>{i + 1}</Td><Td><Link className="text-brand-700" href={`/drivers/${d.user_id}`}>{d.full_name}</Link><div className="font-mono text-xs text-muted">{d.plate_number}</div></Td>
              <Td className="tabular text-right">{d.completed_trips}</Td><Td className="tabular text-right font-medium">{naira(d.net_earnings_kobo)}</Td><Td className="tabular text-right">★ {Number(d.rating_avg).toFixed(2)}</Td></tr>)}</tbody></Table>
            : <Empty title="No drivers yet" />}
        </Card>
      </div>
    </>
  );
}
