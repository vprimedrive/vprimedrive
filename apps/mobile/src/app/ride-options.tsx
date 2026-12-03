import { Ionicons } from "@expo/vector-icons";
import { colors, formatDistance, formatNaira, VEHICLE_CATEGORY_LABEL } from "@waka/core";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { Alert, Modal, Pressable, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppMap } from "@/components/app-map";
import { Avatar, Banner, Button, Card, Chip, EmptyState, KeyValue, Row, Stars, Text } from "@/components/ui";
import { RiderPicker } from "@/components/family";
import { useBooking } from "@/hooks/use-booking";
import { firstName, useFamily } from "@/hooks/use-family";
import { DEV_TOOLS } from "@/lib/config";
import { getRoute } from "@/lib/maps";
import { rpc } from "@/lib/supabase";

export default function RideOptions() {
  const { pickup, dropoff, rider, setRider, driver: direct, setDriver } = useBooking();
  const family = useFamily();
  const [selected, setSelected] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const route = useQuery({ queryKey: ["route", pickup, dropoff], enabled: Boolean(pickup && dropoff), queryFn: () => getRoute(pickup!, dropoff!) });
  const estimate = useQuery({
    queryKey: ["estimate", pickup, dropoff, route.data?.durationS],
    enabled: Boolean(route.data),
    queryFn: () => rpc("estimate_ride", { p_pickup_lat: pickup!.lat, p_pickup_lng: pickup!.lng, p_dropoff_lat: dropoff!.lat, p_dropoff_lng: dropoff!.lng, p_est_duration_s: route.data!.durationS, p_est_distance_m: route.data!.distanceM }),
  });
  const drivers = useQuery({ queryKey: ["nearby-options", pickup?.lat, pickup?.lng], enabled: Boolean(pickup), queryFn: () => rpc<any[]>("nearby_drivers", { p_lat: pickup!.lat, p_lng: pickup!.lng }), refetchInterval: 10_000 });

  if (!pickup || !dropoff) return <EmptyState title="Choose a destination" action={<Button title="Search destination" onPress={() => router.replace("/book")} />} />;
  const chosen = drivers.data?.find((d) => d.driver_id === selected);

  async function request() {
    setBusy(true);
    try {
      const r = direct ? await rpc("request_ride_direct", {
        p_driver_id: direct.id, p_rider_contact_id: rider?.id ?? null,
        p_pickup_lat: pickup!.lat, p_pickup_lng: pickup!.lng, p_pickup_address: pickup!.address,
        p_dropoff_lat: dropoff!.lat, p_dropoff_lng: dropoff!.lng, p_dropoff_address: dropoff!.address,
        p_est_duration_s: route.data?.durationS ?? null, p_est_distance_m: route.data?.distanceM ?? null, p_route_polyline: route.data?.polyline ?? null,
      }) : await rpc(rider ? "request_ride_for_contact" : "request_ride", {
        ...(rider ? { p_rider_contact_id: rider.id } : {}),
        p_pickup_lat: pickup!.lat, p_pickup_lng: pickup!.lng, p_pickup_address: pickup!.address,
        p_dropoff_lat: dropoff!.lat, p_dropoff_lng: dropoff!.lng, p_dropoff_address: dropoff!.address,
        p_est_duration_s: route.data?.durationS ?? null, p_est_distance_m: route.data?.distanceM ?? null,
        p_route_polyline: route.data?.polyline ?? null, p_preferred_driver_id: selected,
      });
      setConfirming(false);
      router.replace(`/ride/${r.ride_request_id}`);
    } catch (e) { Alert.alert("Couldn't request ride", (e as Error).message); } finally { setBusy(false); }
  }

  return (
    <View style={{ flex: 1 }}>
      <View style={{ height: 260 }}>
        <AppMap pins={[{ id: "p", ...pickup, kind: "pickup", title: "Pickup" }, { id: "d", ...dropoff, kind: "dropoff", title: dropoff.name ?? "Destination" }, ...(drivers.data ?? []).map((d) => ({ id: d.driver_id, lat: d.lat, lng: d.lng, kind: "driver" as const }))]} route={route.data?.path} fitKey="options"  bottomInset={16} />
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 130 }}>
        <Card>
          <RiderPicker contacts={family.data ?? []} rider={rider} onChange={setRider} />
        </Card>
        <Card onPress={() => router.push({ pathname: "/book", params: { field: "pickup" } })}>
          <Row style={{ alignItems: "flex-start" }}><View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary, marginTop: 5 }} /><Text style={{ flex: 1 }} numberOfLines={2}>{pickup.address}</Text><Text variant="caption" style={{ color: colors.primaryDeep, fontWeight: "700" }}>Change</Text></Row>
          <Row style={{ alignItems: "flex-start" }}><View style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: colors.dark, marginTop: 5 }} /><Text style={{ flex: 1, color: colors.dark, fontWeight: "600" }} numberOfLines={2}>{dropoff.address}</Text></Row>
        </Card>
        {route.data?.simulated && <Banner tone="warning" icon="flask-outline">Road route unavailable right now: showing a straight-line estimate. Your fare is still metered by GPS.</Banner>}
        <Card tone="dark">
          <Text variant="caption" style={{ color: "rgba(255,255,255,0.55)", fontWeight: "700" }}>ESTIMATED FARE</Text>
          <Text style={{ color: colors.primary, fontSize: 36, fontWeight: "800" }}>{estimate.data ? formatNaira(estimate.data.est_fare_kobo) : "…"}</Text>
          <Text style={{ color: "rgba(255,255,255,0.75)" }}>
            {route.data ? `${formatDistance(route.data.distanceM)} · about ${Math.round(route.data.durationS / 60)} min` : "Calculating route…"}
          </Text>
          {estimate.data && <Text variant="caption" style={{ color: "rgba(255,255,255,0.5)" }}>
            {formatNaira(estimate.data.rate_per_minute_kobo)}/active minute{estimate.data.base_fare_kobo ? ` + ${formatNaira(estimate.data.base_fare_kobo)} base` : ""}{estimate.data.booking_fee_kobo ? ` + ${formatNaira(estimate.data.booking_fee_kobo)} booking` : ""}. Final fare is metered by GPS — you only pay for time moving. No negotiation.
          </Text>}
        </Card>
        {estimate.data && route.data && <FareExplainer rate={Number(estimate.data.rate_per_minute_kobo)} minutes={route.data.durationS / 60}
          extras={Number(estimate.data.base_fare_kobo ?? 0) + Number(estimate.data.booking_fee_kobo ?? 0)} minimum={Number(estimate.data.minimum_fare_kobo ?? 0)} />}
        {direct ? <Card style={{ borderColor: colors.primary, borderWidth: 2 }}>
          <Row>
            <Avatar name={direct.full_name} size={48} />
            <View style={{ flex: 1 }}>
              <Text variant="caption" style={{ fontWeight: "800", color: colors.primaryDeep }}>DIRECT REQUEST</Text>
              <Text variant="label">{direct.full_name}</Text>
              {direct.vehicle && <Text variant="caption">{direct.vehicle}</Text>}
            </View>
            <Ionicons name="heart" size={20} color={colors.primaryDeep} />
          </Row>
          <Text variant="caption">Only {firstName(direct.full_name)} gets this request, wherever they are now. They have 2 minutes to accept. Pickup may take longer if they're far away.</Text>
          <Text variant="caption" style={{ color: colors.primaryDeep, fontWeight: "700" }} onPress={() => setDriver(null)}>Use the nearest driver instead</Text>
        </Card> : <>
        <Text variant="heading">Nearby drivers</Text>
        {drivers.isLoading ? <Text variant="caption">Finding drivers…</Text> : !drivers.data?.length ? (
          <Banner tone="warning" title="No drivers nearby">{DEV_TOOLS ? "Open Developer tools and tap “Place demo drivers near me”, or try again shortly." : "All drivers are busy. You can still request — we'll keep searching for a few minutes."}</Banner>
        ) : (
          <>
            <Pressable onPress={() => setSelected(null)}>
              <Card style={{ borderColor: selected === null ? colors.primary : colors.line, borderWidth: selected === null ? 2 : 1 }}>
                <Row><Ionicons name="flash" size={22} color={colors.primaryDeep} /><View style={{ flex: 1 }}><Text variant="label">Nearest available driver</Text><Text variant="caption">Fastest pickup — we'll match you automatically</Text></View>
                  {selected === null && <Ionicons name="checkmark-circle" size={22} color={colors.primaryDeep} />}</Row>
              </Card>
            </Pressable>
            {drivers.data.map((d) => (
              <Pressable key={d.driver_id} onPress={() => setSelected(d.driver_id)}>
                <Card style={{ borderColor: selected === d.driver_id ? colors.primary : colors.line, borderWidth: selected === d.driver_id ? 2 : 1 }}>
                  <Row>
                    <Avatar name={d.full_name} uri={d.avatar_url} size={48} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Row style={{ justifyContent: "space-between" }}><Text variant="label">{d.full_name}</Text><Stars value={d.rating} /></Row>
                      <Text variant="caption">{d.vehicle_color} {d.vehicle_make} {d.vehicle_model} · {VEHICLE_CATEGORY_LABEL[d.vehicle_category as keyof typeof VEHICLE_CATEGORY_LABEL] ?? d.vehicle_category}</Text>
                      <Row style={{ justifyContent: "space-between" }}>
                        <Text variant="mono" style={{ backgroundColor: colors.background, paddingHorizontal: 6, borderRadius: 4 }}>{d.plate_number}</Text>
                        <Text variant="caption" style={{ color: colors.dark, fontWeight: "600" }}>{formatDistance(d.distance_m)} · {Math.max(1, Math.round(d.eta_seconds / 60))} min away</Text>
                      </Row>
                    </View>
                  </Row>
                </Card>
              </Pressable>
            ))}
          </>
        )}
        <Pressable onPress={() => router.push("/my-drivers")}><Row gap={8} style={{ justifyContent: "center", paddingVertical: 6 }}><Ionicons name="people-outline" size={16} color={colors.primaryDeep} /><Text variant="label" style={{ color: colors.primaryDeep }}>Book a driver you've ridden with before</Text></Row></Pressable>
        </>}
      </ScrollView>
      <SafeAreaView edges={["bottom"]} style={{ position: "absolute", bottom: 0, left: 0, right: 0, backgroundColor: colors.white, padding: 16, borderTopWidth: 1, borderTopColor: colors.line }}>
        <Button title={`${direct ? `Request ${firstName(direct.full_name)}` : chosen ? `Request ${chosen.full_name.split(" ")[0]}` : "Request nearest driver"}${rider ? ` for ${firstName(rider.full_name)}` : ""}`} onPress={() => setConfirming(true)} disabled={!estimate.data} />
      </SafeAreaView>

      <Modal visible={confirming} transparent animationType="slide" onRequestClose={() => setConfirming(false)}>
        <View style={{ flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(17,22,20,0.4)" }}>
          <SafeAreaView edges={["bottom"]} style={{ backgroundColor: colors.white, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20, gap: 12 }}>
            <Text variant="title" style={{ fontSize: 22 }}>Confirm your ride</Text>
            {rider && <KeyValue k="Rider" v={`${rider.full_name}${rider.is_child ? " (child)" : ""}`} />}
            <KeyValue k="From" v={pickup.name ?? pickup.address.split(",")[0]} />
            <KeyValue k="To" v={dropoff.name ?? dropoff.address.split(",")[0]} />
            <KeyValue k="Driver" v={direct ? `${direct.full_name} (direct)` : chosen ? chosen.full_name : "Nearest available"} />
            <KeyValue k="Estimated fare" v={estimate.data ? formatNaira(estimate.data.est_fare_kobo) : "—"} strong />
            <Text variant="caption">You'll be charged for active driving time at {estimate.data ? formatNaira(estimate.data.rate_per_minute_kobo) : "—"}/min, prorated per second. Payment is requested {rider ? "from you " : ""}when the trip ends.</Text>
            {rider && <Banner tone="info" icon="keypad-outline">After you confirm, you'll get a 4-digit code. Send it to {firstName(rider.full_name)} — the driver must enter it before the trip starts.</Banner>}
            <Button title="Confirm request" onPress={request} loading={busy} />
            <Button title="Back" variant="ghost" onPress={() => setConfirming(false)} />
          </SafeAreaView>
        </View>
      </Modal>
    </View>
  );
}

/** Interactive explainer: how traffic changes the metered fare. */
function FareExplainer({ rate, minutes, extras, minimum }: { rate: number; minutes: number; extras: number; minimum: number }) {
  const [open, setOpen] = useState(false);
  const [scenario, setScenario] = useState<"clear" | "normal" | "heavy">("normal");
  const factor = { clear: 0.8, normal: 1, heavy: 1.6 }[scenario];
  const mins = Math.max(1, minutes * factor);
  const fare = Math.max(minimum, extras + Math.round(mins * rate));
  return (
    <Card>
      <Pressable onPress={() => setOpen(!open)}>
        <Row>
          <Ionicons name="help-circle" size={22} color={colors.primaryDeep} />
          <Text variant="label" style={{ flex: 1 }}>How is my fare worked out?</Text>
          <Ionicons name={open ? "chevron-up" : "chevron-down"} size={18} color={colors.muted} />
        </Row>
      </Pressable>
      {open && <>
        <Text>You pay <Text style={{ fontWeight: "800", color: colors.dark }}>{formatNaira(rate)} for every minute the car is moving</Text>, worked out per second. Stops of up to 90 seconds (like traffic lights) are included; longer waits aren't charged.</Text>
        <Text variant="caption" style={{ fontWeight: "700" }}>TAP TO COMPARE</Text>
        <Row gap={8}>
          {([["clear", "Clear roads"], ["normal", "Normal"], ["heavy", "Heavy traffic"]] as const).map(([k, l]) => <Chip key={k} label={l} selected={scenario === k} onPress={() => setScenario(k)} />)}
        </Row>
        <Row style={{ justifyContent: "space-between", backgroundColor: colors.mint, borderRadius: 14, padding: 12 }}>
          <Text>≈ {Math.round(mins)} min of driving</Text>
          <Text style={{ fontWeight: "800", fontSize: 20, color: colors.dark }}>{formatNaira(fare)}</Text>
        </Row>
        <Text variant="caption">The driver can't change the price. It's calculated by WAKA from verified GPS data, and you'll see a full breakdown at the end.</Text>
      </>}
    </Card>
  );
}
