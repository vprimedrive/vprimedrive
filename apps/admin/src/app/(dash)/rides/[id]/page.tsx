import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/admin";
import { Badge, Card, CardHeader, Empty, KV, PageHeader, Stat, StatusBadge, Table, Td, Th } from "@/components/ui";
import { RpcAction } from "@/components/rpc-action";
import { TripTrace } from "./trace";
import { dateTime, formatDistance, formatDuration, naira, titleCase } from "@/lib/format";

export const metadata = { title: "Trip details" };

export default async function TripDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase } = await requireAdmin();
  const [{ data: view, error }, { data: t }, { data: events }, { data: points }, { data: payments }] = await Promise.all([
    supabase.rpc("get_trip_view", { p_trip_id: id }),
    supabase.from("v_trips").select("*").eq("id", id).maybeSingle(),
    supabase.from("trip_events").select("*").eq("trip_id", id).order("created_at"),
    supabase.from("trip_locations").select("lat,lng,recorded_at,is_valid,is_moving,rejection_reason,speed_mps,accuracy_m,source").eq("trip_id", id).order("recorded_at").limit(5000),
    supabase.from("payments").select("*").eq("trip_id", id).order("created_at"),
  ]);
  if (error || !t) notFound();
  const b = view?.breakdown;
  const s = view?.snapshot;
  const rejected = (points ?? []).filter((p) => !p.is_valid);
  const totalMs = t.started_at ? new Date(t.ended_at ?? Date.now()).getTime() - new Date(t.started_at).getTime() : 0;

  return (
    <>
      <PageHeader title={`Trip ${id.slice(0, 8).toUpperCase()}`}
        subtitle={<span className="flex flex-wrap items-center gap-2"><StatusBadge status={t.status} />{t.is_flagged && <Badge tone="red">⚑ GPS flagged: {t.flag_reasons.join(", ")}</Badge>}{t.flag_reviewed_at && <Badge tone="green">flag reviewed</Badge>}<span>{t.passenger_name} with {t.driver_name}</span></span>}
        actions={<>
          {t.is_flagged && !t.flag_reviewed_at && <>
            <RpcAction fn="admin_review_trip_flag" args={{ p_trip_id: id, p_clear: true }} label="Clear flag" confirmTitle="Mark GPS flag as a false alarm" fields={[{ name: "p_note", label: "Review note", type: "textarea", required: true }]} />
            <RpcAction fn="admin_review_trip_flag" args={{ p_trip_id: id, p_clear: false }} label="Confirm flag" variant="danger" confirmTitle="Confirm suspicious activity" confirmText="The trip stays flagged. Consider suspending the driver or opening a dispute." fields={[{ name: "p_note", label: "Review note", type: "textarea", required: true }]} />
          </>}
          {["accepted", "arrived", "in_progress"].includes(t.status) && <RpcAction fn="admin_cancel_trip" args={{ p_trip_id: id }} label="Cancel trip" variant="danger" confirmTitle="Cancel this trip?" fields={[{ name: "p_reason", label: "Reason (sent to both parties)", type: "textarea", required: true }]} />}
        </>} />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <Stat label={t.total_fare_kobo != null ? "Final fare" : "Current fare"} value={naira(t.total_fare_kobo ?? t.current_fare_kobo)} accent />
        <Stat label="Active driving time" value={formatDuration(t.active_ms)} hint={`at ${naira(t.rate_per_minute_kobo)}/min`} />
        <Stat label="Total trip duration" value={totalMs ? formatDuration(totalMs) : "—"} hint={`${formatDuration(t.stationary_ms)} stationary (not billed)`} />
        <Stat label="Distance" value={formatDistance(Number(t.distance_m))} />
        <Stat label="GPS fixes" value={`${t.accepted_points} ✓`} hint={`${t.rejected_points} rejected`} />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <Card className="overflow-hidden xl:col-span-2">
          <CardHeader title="GPS trace" subtitle="Green: moving (billed) · Grey: stationary · Red: rejected fixes" />
          <div className="p-1.5">{points?.length ? <TripTrace points={points} pickup={[t.pickup_lat, t.pickup_lng]} dropoff={[t.dropoff_lat, t.dropoff_lng]} /> : <Empty title="No GPS recorded">The trip has not started yet, or is seeded history.</Empty>}</div>
        </Card>
        <Card>
          <CardHeader title="Fare breakdown" subtitle={s ? `Pricing v${s.version} captured at booking` : undefined} />
          <div className="space-y-2 p-5 text-sm">
            {b ? <>
              <Row k="Base fare" v={naira(b.base_fare_kobo)} />
              <Row k={`Metered: ${formatDuration(b.active_ms)} × ${naira(b.rate_per_minute_kobo)}/min`} v={naira(b.metered_fare_kobo)} />
              <Row k="Waiting fee" v={naira(b.waiting_fee_kobo)} />
              <Row k="Booking fee" v={naira(b.booking_fee_kobo)} />
              {b.minimum_fare_applied && <Row k="Minimum fare applied" v="✓" />}
              <div className="border-t border-line pt-2"><Row k={<b>Total charged</b>} v={<b>{naira(b.total_kobo)}</b>} /></div>
              <Row k={`Platform commission (${b.commission_bps / 100}%)`} v={naira(b.commission_kobo)} />
              <Row k="Driver earning" v={naira(b.driver_earning_kobo)} />
            </> : <p className="text-muted">Final breakdown is computed by the server when the driver ends the trip.</p>}
            {s && <div className="mt-4 rounded-xl bg-canvas p-3 text-xs text-ink-2">Meter rules: moving ≥ {s.movement_speed_threshold_mps} m/s · grace {s.stationary_grace_seconds}s · max accuracy {s.max_gps_accuracy_m} m · max speed {s.max_plausible_speed_mps} m/s</div>}
          </div>
        </Card>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <Card>
          <CardHeader title="Trip details" />
          <div className="p-5"><KV items={[
            ["Passenger", <Link key="p" className="text-brand-700" href={`/passengers/${t.passenger_id}`}>{t.passenger_name}</Link>],
            ...(t.booked_for_other ? [["Rider (booked for)", `${t.rider_name}${t.rider_is_child ? " · child" : ""} · ${t.rider_relationship ?? ""}${t.rider_phone ? ` · ${t.rider_phone}` : ""}`] as [string, string],
              ["Pickup code", t.rider_code_verified_at ? `verified ${dateTime(t.rider_code_verified_at)}` : "not yet verified"] as [string, string]] : []),
            ["Driver", <Link key="d" className="text-brand-700" href={`/drivers/${t.driver_id}`}>{t.driver_name}</Link>],
            ["Vehicle", `${t.vehicle_make ?? ""} ${t.vehicle_model ?? ""} · ${t.plate_number ?? ""}`],
            ["Pickup", t.pickup_address], ["Destination", t.dropoff_address],
            ["Accepted", dateTime(t.accepted_at)], ["Arrived", dateTime(t.arrived_at)], ["Started", dateTime(t.started_at)],
            ["Ended", dateTime(t.ended_at)], ["Completed", dateTime(t.completed_at)],
            ...(t.cancelled_at ? [["Cancelled", `${dateTime(t.cancelled_at)} — ${t.cancel_reason}`] as [string, string]] : []),
          ]} /></div>
        </Card>
        <Card>
          <CardHeader title="Event timeline" />
          <ol className="space-y-3 p-5">
            {(events ?? []).map((e) => (
              <li key={e.id} className="flex gap-3">
                <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand" />
                <div><p className="text-sm font-medium text-ink">{titleCase(e.event_type)}</p><p className="text-xs text-muted">{dateTime(e.created_at)}</p></div>
              </li>
            ))}
            {!events?.length && <p className="text-sm text-muted">No events recorded.</p>}
          </ol>
        </Card>
        <Card>
          <CardHeader title="Payments" />
          {payments?.length ? <Table><thead><tr><Th>Reference</Th><Th>Status</Th><Th className="text-right">Amount</Th></tr></thead>
            <tbody>{payments.map((p) => <tr key={p.id}><Td className="font-mono text-xs">{p.reference}<div className="text-muted">{p.provider}{p.failure_reason ? ` · ${p.failure_reason}` : ""}</div></Td><Td><StatusBadge status={p.status} /></Td><Td className="tabular text-right">{naira(p.amount_kobo)}</Td></tr>)}</tbody></Table>
            : <Empty title="No payments yet" />}
        </Card>
      </div>

      {rejected.length > 0 && (
        <Card className="mt-6">
          <CardHeader title={`Rejected GPS fixes (${rejected.length})`} subtitle="Excluded from the fare" />
          <Table><thead><tr><Th>Recorded</Th><Th>Position</Th><Th>Reason</Th><Th>Speed</Th><Th>Accuracy</Th><Th>Source</Th></tr></thead>
            <tbody>{rejected.slice(0, 50).map((p) => <tr key={p.recorded_at}><Td>{dateTime(p.recorded_at)}</Td><Td className="font-mono text-xs">{p.lat.toFixed(5)}, {p.lng.toFixed(5)}</Td><Td><Badge tone="red">{titleCase(p.rejection_reason)}</Badge></Td><Td>{p.speed_mps ?? "—"}</Td><Td>{p.accuracy_m ?? "—"} m</Td><Td>{p.source}</Td></tr>)}</tbody></Table>
        </Card>
      )}
    </>
  );
}

function Row({ k, v }: { k: React.ReactNode; v: React.ReactNode }) {
  return <div className="flex items-center justify-between gap-4"><span className="text-ink-2">{k}</span><span className="tabular text-ink">{v}</span></div>;
}
