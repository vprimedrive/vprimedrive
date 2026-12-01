import { colors, extrapolateActiveMs, formatDistance, formatDuration, formatNaira, meteredFareKobo, type MeterState } from "@vprime/core";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { Row, StatusChip, Text } from "./ui";

/**
 * The live fare meter. Passenger and driver render the exact same component
 * from the same server values. Between server updates (every few seconds) it
 * extrapolates smoothly while the vehicle is moving, capped at 10 s.
 */
export function FareMeter({ trip, rate, compact, graceSeconds = 90 }: { trip: Record<string, any>; rate: number; compact?: boolean; graceSeconds?: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  const state = (trip.meter_state ?? "idle") as MeterState;
  const serverAt = new Date(trip.meter_updated_at ?? trip.started_at ?? Date.now()).getTime();
  const graceLeft = state === "grace" ? Math.max(0, graceSeconds * 1000 - Number(trip.stationary_run_ms ?? 0)) : Infinity;
  const active = trip.status === "in_progress" ? extrapolateActiveMs(Number(trip.active_ms ?? 0), state, serverAt, now, graceLeft) : Number(trip.active_ms ?? 0);
  const extras = Number(trip.current_fare_kobo ?? 0) - meteredFareKobo(Number(trip.active_ms ?? 0), rate);
  const fare = trip.total_fare_kobo != null ? Number(trip.total_fare_kobo) : extras + meteredFareKobo(active, rate);
  const total = trip.started_at ? (trip.ended_at ? new Date(trip.ended_at).getTime() : now) - new Date(trip.started_at).getTime() : 0;

  return (
    <View style={{ backgroundColor: colors.dark, borderRadius: 24, padding: compact ? 16 : 20, gap: compact ? 10 : 14 }}>
      <Row style={{ justifyContent: "space-between" }}>
        <Text variant="caption" style={{ color: "rgba(255,255,255,0.55)", fontWeight: "700", letterSpacing: 1 }}>LIVE FARE</Text>
        <StatusChip status={trip.status === "in_progress" ? state : trip.status} />
      </Row>
      <Text accessibilityLabel={`Current fare ${formatNaira(fare, { alwaysDecimals: true })}`}
        style={{ color: colors.primary, fontSize: compact ? 38 : 52, fontWeight: "800", letterSpacing: -1.5, fontVariant: ["tabular-nums"] }}>
        {formatNaira(fare, { alwaysDecimals: true })}
      </Text>
      <Row style={{ justifyContent: "space-between" }}>
        <Metric label="Active driving" value={formatDuration(active)} />
        <Metric label="Trip time" value={formatDuration(total)} />
        <Metric label="Distance" value={formatDistance(Number(trip.distance_m ?? 0))} />
      </Row>
      {!compact && <Text variant="caption" style={{ color: "rgba(255,255,255,0.5)" }}>{formatNaira(rate)} per active driving minute · charged per second · paused when stationary</Text>}
    </View>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ gap: 2 }}>
      <Text variant="caption" style={{ color: "rgba(255,255,255,0.5)" }}>{label}</Text>
      <Text style={{ color: colors.white, fontWeight: "700", fontSize: 17, fontVariant: ["tabular-nums"] }}>{value}</Text>
    </View>
  );
}
