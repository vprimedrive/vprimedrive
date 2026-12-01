"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { extrapolateActiveMs, formatDuration, meteredFareKobo } from "@vprime/core";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { MapView, type MapMarker } from "@/components/map";
import { Badge, Card, CardHeader, Empty, StatusBadge, Table, Td, Th } from "@/components/ui";
import { naira, relative, shortId } from "@/lib/format";

type Trip = Record<string, any>;
type Driver = Record<string, any>;

export function LiveBoard({ initialTrips, initialDrivers }: { initialTrips: Trip[]; initialDrivers: Driver[] }) {
  const [trips, setTrips] = useState(initialTrips);
  const [drivers, setDrivers] = useState(initialDrivers);
  const [now, setNow] = useState(Date.now());
  const [updated, setUpdated] = useState(new Date().toISOString());

  const load = useCallback(async () => {
    const sb = supabaseBrowser();
    const [t, d] = await Promise.all([
      sb.from("v_trips").select("*").in("status", ["accepted", "arrived", "in_progress"]).order("accepted_at", { ascending: false }),
      sb.from("v_drivers").select("user_id,full_name,lat,lng,plate_number,make,model,location_updated_at").eq("is_online", true).eq("status", "approved"),
    ]);
    if (t.data) setTrips(t.data);
    if (d.data) setDrivers(d.data);
    setUpdated(new Date().toISOString());
  }, []);

  useEffect(() => {
    const sb = supabaseBrowser();
    const channel = sb.channel("admin-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "trips" }, () => load())
      .on("postgres_changes", { event: "*", schema: "public", table: "driver_locations" }, () => load())
      .subscribe();
    const poll = setInterval(load, 5000);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => { sb.removeChannel(channel); clearInterval(poll); clearInterval(tick); };
  }, [load]);

  const busy = new Set(trips.map((t) => t.driver_id));
  const markers: MapMarker[] = [
    ...drivers.filter((d) => d.lat && !busy.has(d.user_id)).map((d) => ({ id: `d-${d.user_id}`, lat: d.lat, lng: d.lng, kind: "driver" as const, label: d.full_name, detail: `Available · ${d.make} ${d.model} · ${d.plate_number}` })),
    ...trips.filter((t) => t.driver_lat).map((t) => ({ id: `t-${t.id}`, lat: t.driver_lat, lng: t.driver_lng, kind: "busy" as const, label: `${t.driver_name} → ${t.passenger_name}`, detail: `${t.status.replace("_", " ")} · ${naira(t.current_fare_kobo)}` })),
    ...trips.map((t) => ({ id: `p-${t.id}`, lat: t.pickup_lat, lng: t.pickup_lng, kind: "pickup" as const, label: "Pickup", detail: t.pickup_address })),
    ...trips.map((t) => ({ id: `x-${t.id}`, lat: t.dropoff_lat, lng: t.dropoff_lng, kind: "dropoff" as const, label: "Destination", detail: t.dropoff_address })),
  ];
  const lines = trips.map((t) => ({ id: t.id, points: [[t.pickup_lat, t.pickup_lng], [t.dropoff_lat, t.dropoff_lng]] as Array<[number, number]>, dashed: true, color: t.status === "in_progress" ? "#06CF9C" : "#3E7BFA" }));

  function liveFare(t: Trip) {
    if (t.status !== "in_progress") return null;
    const graceLeft = t.meter_state === "grace" ? 90_000 - Number(t.stationary_run_ms ?? 0) : Infinity;
    const active = extrapolateActiveMs(Number(t.active_ms), t.meter_state, new Date(t.meter_updated_at ?? t.started_at).getTime(), now, graceLeft);
    const base = Number(t.current_fare_kobo) - meteredFareKobo(Number(t.active_ms), Number(t.rate_per_minute_kobo));
    return { fare: base + meteredFareKobo(active, Number(t.rate_per_minute_kobo)), active };
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3 text-sm text-muted">
        <Badge tone="green">● {drivers.length} online</Badge>
        <Badge tone="dark">{trips.length} active trips</Badge>
        <span>Live · refreshed {relative(updated)}</span>
        <span className="ml-auto flex items-center gap-3 text-xs">
          <span className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-full bg-brand" /> available</span>
          <span className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-full bg-ink" /> on trip</span>
          <span className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-full bg-info" /> pickup</span>
          <span className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-full bg-danger" /> destination</span>
        </span>
      </div>
      <Card className="overflow-hidden p-1.5"><MapView markers={markers} lines={lines} /></Card>
      <Card className="mt-6">
        <CardHeader title="Active rides" subtitle="Fare meters update live from drivers' GPS" />
        {trips.length ? (
          <Table>
            <thead><tr><Th>Trip</Th><Th>Passenger</Th><Th>Driver</Th><Th>Pickup → Destination</Th><Th>Status</Th><Th>Meter</Th><Th className="text-right">Active time</Th><Th className="text-right">Current fare</Th></tr></thead>
            <tbody>
              {trips.map((t) => {
                const lf = liveFare(t);
                return (
                  <tr key={t.id}>
                    <Td><Link href={`/rides/${t.id}`} className="font-mono text-xs text-brand-700">{shortId(t.id)}</Link>{t.is_flagged && <span className="ml-1"><Badge tone="red">flagged</Badge></span>}</Td>
                    <Td>{t.passenger_name}<div className="text-xs text-muted">{t.passenger_phone}</div></Td>
                    <Td>{t.driver_name}<div className="font-mono text-xs text-muted">{t.plate_number}</div></Td>
                    <Td className="max-w-[260px] text-xs text-muted"><div className="truncate">{t.pickup_address}</div><div className="truncate">→ {t.dropoff_address}</div></Td>
                    <Td><StatusBadge status={t.status} /></Td>
                    <Td>{t.status === "in_progress" ? <StatusBadge status={t.meter_state} /> : "—"}</Td>
                    <Td className="tabular text-right">{lf ? formatDuration(lf.active) : "—"}<div className="text-xs text-muted">{t.started_at ? `${formatDuration(now - new Date(t.started_at).getTime())} total` : `accepted ${relative(t.accepted_at)}`}</div></Td>
                    <Td className="tabular text-right font-semibold text-ink">{lf ? naira(lf.fare) : "—"}</Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        ) : <Empty title="No active rides right now">Trips appear here the moment a driver accepts a request.</Empty>}
      </Card>
    </>
  );
}
