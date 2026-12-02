import { Ionicons } from "@expo/vector-icons";
import { colors, decodePolyline, formatDistance, formatNaira, haversineM, RIDE_STATUS_LABEL, syntheticRoute, tripDisplayStatus } from "@waka/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Alert, Linking, Modal, Platform, ScrollView, Share, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppMap, type MapPin } from "@/components/app-map";
import { DevTripControls } from "@/components/dev-panel";
import { FareMeter } from "@/components/fare-meter";
import { FareSummary } from "@/components/fare-summary";
import { Avatar, Banner, Button, Card, ErrorState, IconButton, KeyValue, LoadingState, Row, Stars, StatusChip, Text } from "@/components/ui";
import { useDriverTracking } from "@/hooks/use-driver-tracking";
import { useTrip, type TripView } from "@/hooks/use-trip";
import { DEV_TOOLS } from "@/lib/config";
import { rpc, supabase } from "@/lib/supabase";
import { simulator } from "@/lib/simulator";
import { useAppContext } from "@/providers/session";

export default function TripScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useTrip(id);
  const v = q.data;
  const isDriver = v?.role === "driver";
  const { data: ctx } = useAppContext();
  // Driver keeps publishing location for the whole trip; afterwards, only while still online.
  const tracking = useDriverTracking({ online: Boolean(isDriver && ctx?.driver?.is_online), tripId: isDriver ? id : null, tripStatus: isDriver ? v?.trip.status : null });

  if (q.isLoading) return <LoadingState label="Loading your trip…" />;
  if (q.error || !v) return <ErrorState error={q.error ?? "Trip not found"} onRetry={() => q.refetch()} />;
  const t = v.trip;
  const pickup = { lat: t.pickup_lat, lng: t.pickup_lng };
  const dropoff = { lat: t.dropoff_lat, lng: t.dropoff_lng };
  const car = v.driver_location;
  const distToPickup = car ? haversineM(car, pickup) : null;
  const display = tripDisplayStatus(t.status, distToPickup);
  const path = t.route_polyline ? decodePolyline(t.route_polyline) : syntheticRoute(pickup, dropoff);
  const pins: MapPin[] = [
    ...(t.status === "accepted" || t.status === "arrived" ? [{ id: "pickup", ...pickup, kind: "pickup" as const }] : []),
    { id: "dropoff", ...dropoff, kind: "dropoff" },
    ...(car ? [{ id: "car", lat: car.lat, lng: car.lng, kind: "car" as const, heading: car.heading }] : []),
  ];
  const routeShown = t.status === "accepted" && car ? [car, pickup] : path;

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <View style={{ height: t.status === "in_progress" ? "42%" : "50%" }}>
        <AppMap pins={pins} route={routeShown} fitKey={`${t.status}-${pins.length}`} />
        <SafeAreaView edges={["top"]} style={s.top} pointerEvents="box-none">
          <Row style={{ justifyContent: "space-between" }}>
            {["completed", "cancelled", "awaiting_payment"].includes(t.status) ? <IconButton icon="close" label="Close" onPress={() => router.replace("/")} /> : <View />}
            <View style={s.statusPill}><StatusChip status={display === "driver_assigned" ? "accepted" : display} label={RIDE_STATUS_LABEL[display]} /></View>
            {["accepted", "arrived", "in_progress"].includes(t.status) ? <SosButton trip={t} /> : <View style={{ width: 44 }} />}
          </Row>
        </SafeAreaView>
      </View>
      <ScrollView style={s.sheet} contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 48 }}>
        {isDriver ? <DriverPanel v={v} distToPickup={distToPickup} trackingError={tracking.error} tracking={tracking} /> : <PassengerPanel v={v} distToPickup={distToPickup} />}
        <DevTripControls view={v} />
      </ScrollView>
    </View>
  );
}

// ------------------------------------------------------------------ Passenger
function PassengerPanel({ v, distToPickup }: { v: TripView; distToPickup: number | null }) {
  const t = v.trip;
  const qc = useQueryClient();
  const rate = Number(v.snapshot?.rate_per_minute_kobo ?? 30000);
  const etaMin = distToPickup != null ? Math.max(1, Math.round((distToPickup * 1.3) / 6.94 / 60)) : null;
  async function cancel() {
    const fee = t.status === "arrived" ? Number(v.snapshot?.cancellation_fee_kobo ?? 0) : 0;
    Alert.alert("Cancel ride?", fee ? `Your driver has arrived. A cancellation fee of ${formatNaira(fee)} applies.` : "No fee applies at this stage.", [
      { text: "Keep ride", style: "cancel" },
      { text: "Cancel ride", style: "destructive", onPress: async () => {
        try { await rpc("cancel_trip", { p_trip_id: t.id, p_reason: "Passenger cancelled" }); qc.invalidateQueries(); } catch (e) { Alert.alert("Error", (e as Error).message); }
      } },
    ]);
  }

  if (t.status === "accepted" || t.status === "arrived") {
    return <>
      <Text variant="title" style={{ fontSize: 22 }}>{t.status === "arrived" ? "Your driver is here" : etaMin != null && distToPickup! < 1000 ? "Your driver is approaching" : `Driver arriving in ~${etaMin ?? "–"} min`}</Text>
      {t.status === "accepted" && distToPickup != null && <Text>{formatDistance(distToPickup)} away from {t.pickup_address.split(",")[0]}</Text>}
      {t.status === "arrived" && <Banner tone="success" icon="car-sport">Meet your driver at the pickup point. Check the plate before you get in.</Banner>}
      <CounterpartCard v={v} who="driver" />
      <Row><Button title="Call" icon="call" variant="outline" style={{ flex: 1 }} onPress={() => v.driver?.phone && Linking.openURL(`tel:${v.driver.phone}`)} disabled={!v.driver?.phone} />
        <Button title="Cancel" icon="close" variant="outline" style={{ flex: 1 }} onPress={cancel} /></Row>
      <Text variant="caption">Fare will be metered from {formatNaira(rate)} per active minute once your trip starts.</Text>
    </>;
  }
  if (t.status === "in_progress") {
    return <>
      <FareMeter trip={t} rate={rate} graceSeconds={v.snapshot?.stationary_grace_seconds} />
      <Card><Row><Ionicons name="flag" size={18} color={colors.dark} /><Text style={{ flex: 1, color: colors.dark, fontWeight: "600" }} numberOfLines={2}>{t.dropoff_address}</Text></Row></Card>
      <CounterpartCard v={v} who="driver" />
      <Button title="Share trip status" icon="share-social-outline" variant="outline" onPress={() => Share.share({ message: `I'm on a WAKA trip to ${t.dropoff_address} with ${v.driver?.full_name} (${v.vehicle?.color} ${v.vehicle?.make} ${v.vehicle?.model}, ${v.vehicle?.plate_number}).` })} />
    </>;
  }
  if (t.status === "awaiting_payment") {
    return <>
      <Text variant="title" style={{ fontSize: 22 }}>You've arrived 🎉</Text>
      <FareSummary v={v} />
      <Button title={`Pay ${formatNaira(Number(t.total_fare_kobo))}`} icon="card" onPress={() => router.push(`/pay/${t.id}`)} />
      {v.payment?.status === "failed" && <Banner tone="danger" title="Last payment failed">{v.payment.failure_reason ?? "Please try again or use another card."}</Banner>}
    </>;
  }
  if (t.status === "completed") return <Completed v={v} />;
  return <Cancelled t={t} />;
}

// ------------------------------------------------------------------ Driver
function DriverPanel({ v, distToPickup, trackingError, tracking }: { v: TripView; distToPickup: number | null; trackingError: string | null; tracking: { background: boolean } }) {
  const t = v.trip;
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const rate = Number(v.snapshot?.rate_per_minute_kobo ?? 30000);
  const navigate = (lat: number, lng: number) => Linking.openURL(Platform.select({ ios: `http://maps.apple.com/?daddr=${lat},${lng}`, default: `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving` })!);
  async function act(fn: string) {
    setBusy(true);
    try {
      if (fn === "driver_end_trip") simulator.stop();
      await rpc(fn, { p_trip_id: t.id });
      await qc.invalidateQueries({ queryKey: ["trip", t.id] });
    } catch (e) { Alert.alert("Action failed", (e as Error).message); } finally { setBusy(false); setConfirmEnd(false); }
  }

  if (t.status === "accepted" || t.status === "arrived") {
    return <>
      <Text variant="title" style={{ fontSize: 22 }}>{t.status === "arrived" ? "Waiting for passenger" : "Pick up your passenger"}</Text>
      <Card><Row style={{ alignItems: "flex-start" }}><Ionicons name="location" size={18} color={colors.primaryDeep} /><View style={{ flex: 1 }}><Text variant="label">{t.pickup_address}</Text>{distToPickup != null && <Text variant="caption">{formatDistance(distToPickup)} away</Text>}</View></Row></Card>
      <CounterpartCard v={v} who="passenger" />
      {t.status === "accepted" ? <>
        <Button title="Navigate to pickup" icon="navigate" variant="dark" onPress={() => navigate(t.pickup_lat, t.pickup_lng)} />
        <Button title="I've arrived" icon="checkmark" onPress={() => act("driver_mark_arrived")} loading={busy} />
      </> : <>
        <Banner tone="info">Free waiting: {Math.round(Number(v.snapshot?.free_waiting_seconds ?? 300) / 60)} min. Start the trip once your passenger is on board — the fare meter begins then.</Banner>
        <Button title="Start trip" icon="play" onPress={() => Alert.alert("Start trip?", "Confirm the passenger is in the vehicle. The GPS fare meter will start.", [{ text: "Not yet", style: "cancel" }, { text: "Start", onPress: () => act("driver_start_trip") }])} loading={busy} />
      </>}
      <Row>
        <Button title="Call" icon="call" variant="outline" style={{ flex: 1 }} onPress={() => v.passenger?.phone && Linking.openURL(`tel:${v.passenger.phone}`)} disabled={!v.passenger?.phone} />
        <Button title="Cancel" variant="outline" style={{ flex: 1 }} onPress={() => Alert.alert("Cancel this ride?", "Frequent cancellations affect your account standing.", [{ text: "Keep", style: "cancel" }, { text: "Cancel ride", style: "destructive", onPress: () => rpc("cancel_trip", { p_trip_id: t.id, p_reason: "Driver cancelled" }).then(() => qc.invalidateQueries()).catch((e) => Alert.alert("Error", e.message)) }])} />
      </Row>
    </>;
  }
  if (t.status === "in_progress") {
    return <>
      <FareMeter trip={t} rate={rate} graceSeconds={v.snapshot?.stationary_grace_seconds} />
      {trackingError && <Banner tone="warning" title="GPS upload issue">{trackingError}. Fixes are kept and retried automatically.</Banner>}
      <Card><Row><Ionicons name="flag" size={18} color={colors.dark} /><Text style={{ flex: 1, color: colors.dark, fontWeight: "600" }}>{t.dropoff_address}</Text></Row></Card>
      <Button title="Navigate to destination" icon="navigate" variant="dark" onPress={() => navigate(t.dropoff_lat, t.dropoff_lng)} />
      <Button title="End trip" icon="stop-circle" variant="danger" onPress={() => setConfirmEnd(true)} />
      <Text variant="caption">The fare is calculated by WAKA from verified GPS movement and cannot be edited.</Text>
      {!tracking.background && <Text variant="caption"><Ionicons name="phone-portrait-outline" size={12} /> Keep WAKA open during the trip. Background tracking needs the installed WAKA app with location set to “All the time”.</Text>}
      <Modal visible={confirmEnd} transparent animationType="fade" onRequestClose={() => setConfirmEnd(false)}>
        <View style={{ flex: 1, backgroundColor: "rgba(17,22,20,0.5)", justifyContent: "center", padding: 24 }}>
          <Card style={{ gap: 14 }}>
            <Text variant="heading">End trip here?</Text>
            <Text>The server will finalise the fare from all GPS fixes and send a payment request to the passenger.</Text>
            <FareMeter trip={t} rate={rate} compact graceSeconds={v.snapshot?.stationary_grace_seconds} />
            <Button title="End trip" variant="danger" onPress={() => act("driver_end_trip")} loading={busy} />
            <Button title="Keep driving" variant="ghost" onPress={() => setConfirmEnd(false)} />
          </Card>
        </View>
      </Modal>
    </>;
  }
  if (t.status === "awaiting_payment") {
    return <>
      <Text variant="title" style={{ fontSize: 22 }}>Trip ended</Text>
      <FareSummary v={v} driverView />
      <Banner tone="info" icon="hourglass-outline">Waiting for the passenger to pay. Your earnings are credited as soon as payment is verified.</Banner>
      {DEV_TOOLS && <Button title="Passenger pays (demo)" icon="flask-outline" variant="outline" loading={busy}
        onPress={async () => { setBusy(true); try { await rpc("dev_passenger_pay", { p_trip_id: t.id }); await qc.invalidateQueries(); } catch (e) { Alert.alert("Simulation", (e as Error).message); } finally { setBusy(false); } }} />}
      <Button title="Back to dashboard" onPress={() => router.replace("/(driver)")} />
    </>;
  }
  if (t.status === "completed") return <Completed v={v} />;
  return <Cancelled t={t} />;
}

// ------------------------------------------------------------------ Shared pieces
function CounterpartCard({ v, who }: { v: TripView; who: "driver" | "passenger" }) {
  const p = who === "driver" ? v.driver : v.passenger;
  return (
    <Card>
      <Row>
        <Avatar name={p?.full_name} uri={p?.avatar_url} size={52} />
        <View style={{ flex: 1, gap: 2 }}>
          <Row style={{ justifyContent: "space-between" }}><Text variant="heading">{p?.full_name}</Text><Stars value={p?.rating} /></Row>
          {who === "driver" && v.vehicle && <>
            <Text variant="caption">{v.vehicle.color} {v.vehicle.make} {v.vehicle.model}</Text>
            <Text variant="mono" style={{ alignSelf: "flex-start", backgroundColor: colors.mint, color: colors.dark, fontWeight: "700", paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6 }}>{v.vehicle.plate_number}</Text>
          </>}
          {who === "passenger" && <Text variant="caption">Passenger</Text>}
        </View>
      </Row>
    </Card>
  );
}

function Completed({ v }: { v: TripView }) {
  const qc = useQueryClient();
  const [score, setScore] = useState(5);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const isDriver = v.role === "driver";
  async function rate() {
    setBusy(true);
    try { await rpc("submit_rating", { p_trip_id: v.trip.id, p_score: score, p_comment: comment }); await qc.invalidateQueries({ queryKey: ["trip", v.trip.id] }); }
    catch (e) { Alert.alert("Rating", (e as Error).message); } finally { setBusy(false); }
  }
  return <>
    <Row><Ionicons name="checkmark-circle" size={30} color={colors.primaryDeep} /><Text variant="title" style={{ fontSize: 22 }}>Trip completed</Text></Row>
    {!isDriver && v.payment?.status === "success" && <Banner tone="success" title="Payment successful">Ref {v.payment.reference}</Banner>}
    <FareSummary v={v} driverView={isDriver} />
    {!v.my_rating ? (
      <Card>
        <Text variant="heading">Rate your {isDriver ? "passenger" : "driver"}</Text>
        <Row gap={6}>{[1, 2, 3, 4, 5].map((n) => <Ionicons key={n} name={n <= score ? "star" : "star-outline"} size={34} color="#F5B400" onPress={() => setScore(n)} />)}</Row>
        <TextInput placeholder="Add a comment (optional)" value={comment} onChangeText={setComment} style={{ borderWidth: 1, borderColor: colors.line, borderRadius: 12, padding: 12, minHeight: 60 }} multiline />
        <Button title="Submit rating" size="md" onPress={rate} loading={busy} />
      </Card>
    ) : <Banner tone="success">You rated this trip {v.my_rating.score}★. Thank you!</Banner>}
    <Button title="View receipt" variant="outline" icon="receipt-outline" onPress={() => router.push(`/trip-details/${v.trip.id}`)} />
    <Button title="Done" onPress={() => router.replace(isDriver ? "/(driver)" : "/(passenger)")} />
  </>;
}

function Cancelled({ t }: { t: Record<string, any> }) {
  return <>
    <Text variant="title" style={{ fontSize: 22 }}>Ride cancelled</Text>
    <Text>{t.cancel_reason}</Text>
    {Number(t.cancellation_fee_kobo) > 0 && <Banner tone="warning">A cancellation fee of {formatNaira(Number(t.cancellation_fee_kobo))} applies.</Banner>}
    <Button title="Back to home" onPress={() => router.replace("/")} />
  </>;
}

function SosButton({ trip }: { trip: Record<string, any> }) {
  const settings = useQuery({ queryKey: ["app_settings"], queryFn: async () => Object.fromEntries(((await supabase.from("app_settings").select("key,value")).data ?? []).map((r) => [r.key, r.value])) });
  const emergency = String(settings.data?.emergency_number ?? "112");
  return (
    <IconButton icon="shield" label="Emergency assistance" tone="dark" onPress={() => Alert.alert("Emergency assistance", "Your safety comes first.", [
      { text: `Call emergency (${emergency})`, style: "destructive", onPress: () => Linking.openURL(`tel:${emergency}`) },
      { text: "Report to WAKA safety team", onPress: () => rpc("create_support_ticket", { p_category: "safety", p_subject: "SOS during trip", p_message: `SOS raised during trip ${trip.id}.`, p_trip_id: trip.id }).then(() => Alert.alert("Reported", "Our safety team has been alerted.")).catch((e) => Alert.alert("Error", e.message)) },
      { text: "Share live trip", onPress: () => Share.share({ message: `Emergency: I'm on WAKA trip ${trip.id.slice(0, 8)} to ${trip.dropoff_address}.` }) },
      { text: "Close", style: "cancel" },
    ])} />
  );
}

const s = StyleSheet.create({
  top: { position: "absolute", top: 0, left: 0, right: 0, paddingHorizontal: 16, paddingTop: 8 },
  statusPill: { backgroundColor: colors.white, borderRadius: 999, padding: 4, shadowColor: "#000", shadowOpacity: 0.1, shadowRadius: 8, elevation: 4 },
  sheet: { flex: 1, backgroundColor: colors.white, borderTopLeftRadius: 28, borderTopRightRadius: 28, marginTop: -24 },
});
