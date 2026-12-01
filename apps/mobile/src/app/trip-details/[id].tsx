import { colors, formatDistance, formatDuration, formatNaira } from "@vprime/core";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Alert, Share, TextInput, View } from "react-native";
import { FareSummary } from "@/components/fare-summary";
import { Banner, Button, Card, ErrorState, KeyValue, LoadingState, Row, Screen, StatusChip, Text } from "@/components/ui";
import { useTrip } from "@/hooks/use-trip";
import { rpc } from "@/lib/supabase";

const fmt = (v?: string | null) => (v ? new Date(v).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" }) : "—");

export default function TripDetails() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useTrip(id);
  const [disputing, setDisputing] = useState(false);
  const [reason, setReason] = useState("");
  if (q.isLoading) return <LoadingState />;
  if (!q.data) return <ErrorState error={q.error ?? "Not found"} />;
  const { trip: t, payment, role } = q.data;
  const totalMs = t.started_at && t.ended_at ? new Date(t.ended_at).getTime() - new Date(t.started_at).getTime() : 0;

  function shareReceipt() {
    const b = q.data!.breakdown;
    Share.share({ message: [
      "VPrime Drive — Receipt", `Trip ${t.id.slice(0, 8).toUpperCase()} · ${fmt(t.completed_at ?? t.ended_at)}`,
      `From: ${t.pickup_address}`, `To: ${t.dropoff_address}`,
      b ? `Active driving: ${formatDuration(b.active_ms)} @ ${formatNaira(b.rate_per_minute_kobo)}/min = ${formatNaira(b.metered_fare_kobo)}` : "",
      b?.waiting_fee_kobo ? `Waiting: ${formatNaira(b.waiting_fee_kobo)}` : "", b?.booking_fee_kobo ? `Booking fee: ${formatNaira(b.booking_fee_kobo)}` : "",
      `TOTAL: ${formatNaira(Number(t.total_fare_kobo ?? 0), { alwaysDecimals: true })}`, payment ? `Payment ${payment.status} · Ref ${payment.reference}` : "",
      "Move smarter. Pay fairly.",
    ].filter(Boolean).join("\n") });
  }
  async function dispute() {
    try { await rpc("raise_dispute", { p_trip_id: t.id, p_reason: reason.slice(0, 120), p_description: reason }); setDisputing(false); Alert.alert("Dispute submitted", "Our team will review the GPS record and get back to you."); }
    catch (e) { Alert.alert("Error", (e as Error).message); }
  }

  return (
    <Screen>
      <Row style={{ justifyContent: "space-between" }}><Text variant="mono">#{t.id.slice(0, 8).toUpperCase()}</Text><StatusChip status={t.status} /></Row>
      <Card>
        <Text variant="caption">{fmt(t.created_at)}</Text>
        <Row style={{ alignItems: "flex-start" }}><View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: colors.primary, marginTop: 6 }} /><Text style={{ flex: 1 }}>{t.pickup_address}</Text></Row>
        <Row style={{ alignItems: "flex-start" }}><View style={{ width: 9, height: 9, borderRadius: 2, backgroundColor: colors.dark, marginTop: 6 }} /><Text style={{ flex: 1, color: colors.dark, fontWeight: "600" }}>{t.dropoff_address}</Text></Row>
      </Card>
      <Card>
        <KeyValue k={role === "driver" ? "Passenger" : "Driver"} v={(role === "driver" ? q.data.passenger?.full_name : q.data.driver?.full_name) ?? "—"} />
        {q.data.vehicle && <KeyValue k="Vehicle" v={`${q.data.vehicle.make} ${q.data.vehicle.model} · ${q.data.vehicle.plate_number}`} />}
        <KeyValue k="Active driving" v={formatDuration(Number(t.active_ms))} />
        <KeyValue k="Total trip time" v={formatDuration(totalMs)} />
        <KeyValue k="Distance" v={formatDistance(Number(t.distance_m))} />
        <KeyValue k="Started" v={fmt(t.started_at)} />
        <KeyValue k="Ended" v={fmt(t.ended_at)} />
      </Card>
      <FareSummary v={q.data} driverView={role === "driver"} />
      {payment && <Card><KeyValue k="Payment" v={<StatusChip status={payment.status} />} /><KeyValue k="Reference" v={payment.reference} /><KeyValue k="Method" v={payment.provider === "simulated" ? "Demo checkout" : payment.channel ?? "Paystack"} /></Card>}
      {t.status === "cancelled" && <Banner tone="info">{t.cancel_reason}</Banner>}
      {t.total_fare_kobo != null && <Button title="Share receipt" icon="share-outline" variant="outline" onPress={shareReceipt} />}
      {t.status === "awaiting_payment" && role === "passenger" && <Button title="Pay now" onPress={() => router.push(`/pay/${t.id}`)} />}
      {["completed", "awaiting_payment"].includes(t.status) && (disputing ? (
        <Card>
          <Text variant="label">What went wrong?</Text>
          <TextInput value={reason} onChangeText={setReason} multiline placeholder="e.g. The fare seems higher than the route" style={{ borderWidth: 1, borderColor: colors.line, borderRadius: 12, padding: 12, minHeight: 80 }} />
          <Button title="Submit dispute" size="md" onPress={dispute} disabled={reason.trim().length < 5} />
        </Card>
      ) : <Button title="Report a problem with this trip" variant="ghost" onPress={() => setDisputing(true)} />)}
    </Screen>
  );
}
