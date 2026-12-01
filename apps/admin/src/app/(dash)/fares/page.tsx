import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { Badge, Card, CardHeader, Empty, PageHeader, Table, Td, Th } from "@/components/ui";
import { FareEditor } from "./fare-editor";
import { dateTime, naira } from "@/lib/format";

export const metadata = { title: "Fare configuration" };

export default async function Fares({ searchParams }: { searchParams: Promise<{ area?: string }> }) {
  const { area } = await searchParams;
  const { supabase } = await requireAdmin();
  const [{ data: areas }, { data: configs }] = await Promise.all([
    supabase.from("service_areas").select("*").order("name"),
    supabase.from("fare_configurations").select("*").order("created_at", { ascending: false }),
  ]);
  const areaId = area && area !== "default" ? area : null;
  const scoped = (configs ?? []).filter((c) => (c.service_area_id ?? null) === areaId);
  const active = scoped.find((c) => c.is_active) ?? (configs ?? []).find((c) => c.is_active && !c.service_area_id);
  const areaName = areaId ? areas?.find((a) => a.id === areaId)?.name ?? "Service area" : "Platform default";

  return (
    <>
      <PageHeader title="Fare configuration" subtitle="GPS-metered, non-negotiable pricing. Fare = active driving seconds ÷ 60 × rate." />
      <div className="mb-6 flex flex-wrap gap-2">
        <Link href="/fares" className={`rounded-full px-4 py-1.5 text-sm font-medium ${!areaId ? "bg-ink text-white" : "bg-white text-ink-2 ring-1 ring-line"}`}>Platform default</Link>
        {areas?.map((a) => {
          const own = configs?.some((c) => c.service_area_id === a.id && c.is_active);
          return <Link key={a.id} href={`/fares?area=${a.id}`} className={`rounded-full px-4 py-1.5 text-sm font-medium ${areaId === a.id ? "bg-ink text-white" : "bg-white text-ink-2 ring-1 ring-line"}`}>{a.name}{!own && <span className="ml-1 text-xs opacity-60">(uses default)</span>}</Link>;
        })}
      </div>
      {active ? <FareEditor key={`${areaId}-${active.id}`} active={active} areaId={areaId} areaName={areaName} /> : <Empty title="No pricing configured" />}
      <Card className="mt-6">
        <CardHeader title={`Version history — ${areaName}`} subtitle="Every published change is kept, with who made it and when" />
        {scoped.length ? (
          <Table>
            <thead><tr><Th>Version</Th><Th className="text-right">Per minute</Th><Th className="text-right">Base</Th><Th className="text-right">Booking</Th><Th className="text-right">Minimum</Th><Th className="text-right">Commission</Th><Th className="text-right">Grace</Th><Th>Note</Th><Th>Published</Th></tr></thead>
            <tbody>{scoped.map((c) => (
              <tr key={c.id}>
                <Td>v{c.version} {c.is_active && <Badge tone="green">active</Badge>}</Td>
                <Td className="tabular text-right font-semibold">{naira(c.rate_per_minute_kobo)}</Td>
                <Td className="tabular text-right">{naira(c.base_fare_kobo)}</Td>
                <Td className="tabular text-right">{naira(c.booking_fee_kobo)}</Td>
                <Td className="tabular text-right">{naira(c.minimum_fare_kobo)}</Td>
                <Td className="tabular text-right">{c.commission_bps / 100}%</Td>
                <Td className="tabular text-right">{c.stationary_grace_seconds}s</Td>
                <Td className="max-w-[240px] truncate text-muted">{c.notes ?? "—"}</Td>
                <Td className="text-muted">{dateTime(c.created_at)}</Td>
              </tr>))}
            </tbody>
          </Table>
        ) : <Empty title="This area uses the platform default">Publish pricing above to give this service area its own rates.</Empty>}
      </Card>
    </>
  );
}
