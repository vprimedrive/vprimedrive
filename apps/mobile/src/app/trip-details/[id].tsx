import { colors, formatDistance, formatDuration, formatNaira } from "@waka/core";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Alert, Share, TextInput, View } from "react-native";
import { FareSummary } from "@/components/fare-summary";
import { Banner, Button, Card, ErrorState, KeyValue, LoadingState, Row, Screen, StatusChip, Text } from "@/components/ui";
import { useTrip } from "@/hooks/use-trip";
import { useBooking } from "@/hooks/use-booking";
import { openConversation } from "@/hooks/use-chat";
import { rpc } from "@/lib/supabase";

const fmt = (v?: string | null) => (v ? new Date(v).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" }) : "—");

export default function TripDetails() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useTrip(id);
  const [disputing, setDisputing] = useState(false);
  const [reason, setReason] = useState("");
  const booking = useBooking();
  if (q.isLoading) return <LoadingState />;
  if (!q.data) return <ErrorState error={q.error ?? "Not found"} />;
  const { trip: t, payment, role } = q.data;
  const totalMs = t.started_at && t.ended_at ? new Date(t.ended_at).getTime() - new Date(t.started_at).getTime() : 0;

  function shareReceipt() {
    const b = q.data!.breakdown;
    Share.share({ message: [
      "WAKA — Receipt", `Trip ${t.id.slice(0, 8).toUpperCase()} · ${fmt(t.completed_at ?? t.ended_at)}`,
      t.booked_for_other ? `Rider: ${t.rider_name} (booked by ${q.data!.passenger?.full_name ?? "you"})` : "",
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
        {t.booked_for_other && <KeyValue k="Rider" v={`${t.rider_name}${t.rider_is_child ? " (child)" : ""}`} />}
        <KeyValue k={role === "driver" ? (t.booked_for_other ? "Booked by" : "Passenger") : "Driver"} v={(role === "driver" ? q.data.passenger?.full_name : q.data.driver?.full_name) ?? "—"} />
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
      {t.status === "completed" && (role === "passenger" ? q.data.driver : q.data.passenger) && <Card>
        <Text variant="label">{role === "passenger" ? `Ride with ${q.data.driver?.full_name?.split(" ")[0]} again` : `Stay in touch with ${q.data.passenger?.full_name?.split(" ")[0]}`}</Text>
        <Text variant="caption">{role === "passenger" ? "Book this driver directly, even when they're not nearby, or message them to check if they're free." : "Passengers you've driven can message you to ask if you're available."}</Text>
        <Row>
          <Button title="Message" icon="chatbubble-ellipses-outline" variant="outline" size="md" style={{ flex: 1 }}
            onPress={async () => { try { router.push(`/chat/${await openConversation(role === "passenger" ? t.driver_id : t.passenger_id)}`); } catch (e) { Alert.alert("Chat", (e as Error).message); } }} />
          {role === "passenger" && <Button title="Book again" icon="car-sport" size="md" style={{ flex: 1 }} onPress={() => {
            booking.setDriver({ id: t.driver_id, full_name: q.data!.driver?.full_name ?? "Your driver", vehicle: q.data!.vehicle ? `${q.data!.vehicle.color} ${q.data!.vehicle.make} ${q.data!.vehicle.model}` : null });
            booking.setDropoff(null); router.push("/my-drivers");
          }} />}
        </Row>
      </Card>}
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
