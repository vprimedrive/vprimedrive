import { colors, formatDistance, formatNaira } from "@vprime/core";
import { View } from "react-native";
import type { TripView } from "@/hooks/use-trip";
import { Card, KeyValue, Text } from "./ui";

export function FareSummary({ v, driverView }: { v: TripView; driverView?: boolean }) {
  const b = v.breakdown;
  if (!b) return null;
  const mins = Math.floor(b.active_ms / 60000), secs = Math.floor((b.active_ms % 60000) / 1000);
  return (
    <Card>
      <Text variant="caption" style={{ fontWeight: "700" }}>FARE BREAKDOWN</Text>
      {b.base_fare_kobo > 0 && <KeyValue k="Base fare" v={formatNaira(b.base_fare_kobo)} />}
      <KeyValue k={`Active driving ${mins}m ${secs}s × ${formatNaira(b.rate_per_minute_kobo)}/min`} v={formatNaira(b.metered_fare_kobo)} />
      {b.waiting_fee_kobo > 0 && <KeyValue k="Waiting time" v={formatNaira(b.waiting_fee_kobo)} />}
      {b.booking_fee_kobo > 0 && <KeyValue k="Booking fee" v={formatNaira(b.booking_fee_kobo)} />}
      {b.minimum_fare_applied && <KeyValue k="Minimum fare applied" v={formatNaira(b.total_kobo)} />}
      <View style={{ height: 1, backgroundColor: colors.line }} />
      <KeyValue k="Total" v={formatNaira(b.total_kobo, { alwaysDecimals: true })} strong />
      {driverView && <>
        <KeyValue k={`Platform commission (${b.commission_bps / 100}%)`} v={`−${formatNaira(b.commission_kobo)}`} />
        <KeyValue k="Your earnings" v={formatNaira(b.driver_earning_kobo, { alwaysDecimals: true })} strong />
      </>}
      <Text variant="caption">Distance {formatDistance(Number(v.trip.distance_m))} · stationary time beyond the grace period is not charged.</Text>
    </Card>
  );
}

