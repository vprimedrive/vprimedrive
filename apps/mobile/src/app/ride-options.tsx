import { Ionicons } from "@expo/vector-icons";
import { colors, formatDistance, formatNaira, VEHICLE_CATEGORY_LABEL } from "@vprime/core";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { Alert, Modal, Pressable, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppMap } from "@/components/app-map";
import { Avatar, Banner, Button, Card, EmptyState, KeyValue, Row, Stars, Text } from "@/components/ui";
import { useBooking } from "@/hooks/use-booking";
import { DEV_TOOLS } from "@/lib/config";
import { getRoute } from "@/lib/maps";
import { rpc } from "@/lib/supabase";

export default function RideOptions() {
  const { pickup, dropoff } = useBooking();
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
      const r = await rpc("request_ride", {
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
        <AppMap pins={[{ id: "p", ...pickup, kind: "pickup" }, { id: "d", ...dropoff, kind: "dropoff" }, ...(drivers.data ?? []).map((d) => ({ id: d.driver_id, lat: d.lat, lng: d.lng, kind: "driver" as const }))]} route={route.data?.path} fitKey="options" />
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 130 }}>
        <Card>
          <Row style={{ alignItems: "flex-start" }}><View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary, marginTop: 5 }} /><Text style={{ flex: 1 }} numberOfLines={2}>{pickup.address}</Text></Row>
          <Row style={{ alignItems: "flex-start" }}><View style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: colors.dark, marginTop: 5 }} /><Text style={{ flex: 1, color: colors.dark, fontWeight: "600" }} numberOfLines={2}>{dropoff.address}</Text></Row>
        </Card>
        {route.data?.simulated && <Banner tone="warning" icon="flask-outline">Demo route: straight-line estimate (Google Maps not configured).</Banner>}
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
      </ScrollView>
      <SafeAreaView edges={["bottom"]} style={{ position: "absolute", bottom: 0, left: 0, right: 0, backgroundColor: colors.white, padding: 16, borderTopWidth: 1, borderTopColor: colors.line }}>
        <Button title={chosen ? `Request ${chosen.full_name.split(" ")[0]}` : "Request nearest driver"} onPress={() => setConfirming(true)} disabled={!estimate.data} />
      </SafeAreaView>

      <Modal visible={confirming} transparent animationType="slide" onRequestClose={() => setConfirming(false)}>
        <View style={{ flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(17,22,20,0.4)" }}>
          <SafeAreaView edges={["bottom"]} style={{ backgroundColor: colors.white, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20, gap: 12 }}>
            <Text variant="title" style={{ fontSize: 22 }}>Confirm your ride</Text>
            <KeyValue k="To" v={dropoff.name ?? dropoff.address.split(",")[0]} />
            <KeyValue k="Driver" v={chosen ? chosen.full_name : "Nearest available"} />
            <KeyValue k="Estimated fare" v={estimate.data ? formatNaira(estimate.data.est_fare_kobo) : "—"} strong />
            <Text variant="caption">You'll be charged for active driving time at {estimate.data ? formatNaira(estimate.data.rate_per_minute_kobo) : "—"}/min, prorated per second. Payment is requested when the trip ends.</Text>
            <Button title="Confirm request" onPress={request} loading={busy} />
            <Button title="Back" variant="ghost" onPress={() => setConfirming(false)} />
          </SafeAreaView>
        </View>
      </Modal>
    </View>
  );
}
