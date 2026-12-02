import Link from "next/link";
import { Suspense } from "react";
import { requireAdmin } from "@/lib/admin";
import { Badge, Card, CardHeader, Empty, ErrorNote, PageHeader, StatusBadge, Table, Td, Th } from "@/components/ui";
import { Filters } from "@/components/filters";
import { dateTime, formatDistance, formatDuration, naira, relative, shortId } from "@/lib/format";

export const metadata = { title: "Rides" };

export default async function Rides({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase } = await requireAdmin();
  let q = supabase.from("v_trips").select("*").order("created_at", { ascending: false }).limit(150);
  if (sp.status) q = q.eq("status", sp.status);
  if (sp.flagged === "1") q = q.eq("is_flagged", true);
  if (sp.q) q = q.or(`passenger_name.ilike.%${sp.q}%,driver_name.ilike.%${sp.q}%,plate_number.ilike.%${sp.q}%,pickup_address.ilike.%${sp.q}%,dropoff_address.ilike.%${sp.q}%`);
  const [{ data, error }, { data: requests }] = await Promise.all([
    q,
    supabase.from("v_ride_requests").select("*").in("status", ["searching", "no_drivers", "cancelled", "expired"]).order("created_at", { ascending: false }).limit(15),
  ]);
  return (
    <>
      <PageHeader title="Ride management" subtitle="All trips with fares, GPS integrity and outcomes." />
      <ErrorNote error={error} />
      <Card>
        <Suspense><Filters search="Search passenger, driver, plate or address…" selects={[
          { name: "status", label: "Status", options: [["accepted", "Driver assigned"], ["arrived", "Arrived"], ["in_progress", "In progress"], ["awaiting_payment", "Awaiting payment"], ["completed", "Completed"], ["cancelled", "Cancelled"]] },
          { name: "flagged", label: "GPS integrity", options: [["1", "Flagged only"]] },
        ]} /></Suspense>
        {data?.length ? (
          <Table>
            <thead><tr><Th>Trip</Th><Th>Passenger</Th><Th>Driver</Th><Th>Route</Th><Th>Status</Th><Th className="text-right">Active time</Th><Th className="text-right">Distance</Th><Th className="text-right">Fare</Th><Th>Created</Th></tr></thead>
            <tbody>{data.map((t) => (
              <tr key={t.id} className="hover:bg-canvas/50">
                <Td><Link href={`/rides/${t.id}`} className="font-mono text-xs font-medium text-brand-700">{shortId(t.id)}</Link>{t.is_flagged && <span className="ml-1"><Badge tone="red">⚑ flagged</Badge></span>}</Td>
                <Td>{t.passenger_name}{t.booked_for_other && <div className="text-xs text-muted">for {t.rider_name}{t.rider_is_child && <span className="ml-1"><Badge tone="amber">child</Badge></span>}</div>}</Td>
                <Td>{t.driver_name}<div className="font-mono text-xs text-muted">{t.plate_number}</div></Td>
                <Td className="max-w-[240px] text-xs text-muted"><div className="truncate">{t.pickup_address}</div><div className="truncate">→ {t.dropoff_address}</div></Td>
                <Td><StatusBadge status={t.status} /></Td>
                <Td className="tabular text-right">{t.active_ms ? formatDuration(t.active_ms) : "—"}</Td>
                <Td className="tabular text-right">{Number(t.distance_m) ? formatDistance(Number(t.distance_m)) : "—"}</Td>
                <Td className="tabular text-right font-medium">{naira(t.total_fare_kobo ?? t.current_fare_kobo)}</Td>
                <Td className="text-muted">{dateTime(t.created_at)}</Td>
              </tr>))}
            </tbody>
          </Table>
        ) : <Empty title="No rides match" />}
      </Card>
      <Card className="mt-6">
        <CardHeader title="Unmatched ride requests" subtitle="Searching, no drivers available, or cancelled before assignment" />
        {requests?.length ? (
          <Table>
            <thead><tr><Th>Request</Th><Th>Passenger</Th><Th>Route</Th><Th>Status</Th><Th className="text-right">Drivers offered</Th><Th className="text-right">Estimate</Th><Th>When</Th></tr></thead>
            <tbody>{requests.map((r) => (
              <tr key={r.id}><Td className="font-mono text-xs">{shortId(r.id)}</Td><Td>{r.passenger_name}</Td>
                <Td className="max-w-[260px] truncate text-xs text-muted">{r.pickup_address} → {r.dropoff_address}</Td>
                <Td><StatusBadge status={r.status} /></Td><Td className="tabular text-right">{r.offers_made}</Td>
                <Td className="tabular text-right">{naira(r.est_fare_kobo)}</Td><Td className="text-muted">{relative(r.created_at)}</Td></tr>))}
            </tbody>
          </Table>
        ) : <Empty title="No unmatched requests" />}
      </Card>
    </>
  );
}
