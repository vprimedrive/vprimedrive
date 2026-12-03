import { Ionicons } from "@expo/vector-icons";
import { colors, formatDistance, formatNaira } from "@waka/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Animated, Easing, Pressable, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppMap } from "@/components/app-map";
import { ModeSwitcher } from "@/components/mode-switcher";
import { Tour } from "@/components/tour";
import { Banner, Button, Card, IconButton, Row, StatusChip, Text } from "@/components/ui";
import { useUnreadMessages } from "@/hooks/use-chat";
import { useDriverTracking } from "@/hooks/use-driver-tracking";
import { DEV_TOOLS } from "@/lib/config";
import { getCurrentLocation, openLocationSettings } from "@/lib/location";
import { channelName } from "@/lib/channel-name";
import { rpc, supabase } from "@/lib/supabase";
import { useAppContext } from "@/providers/session";

export default function DriverHome() {
  const { data: ctx, refetch } = useAppContext();
  const qc = useQueryClient();
  const online = Boolean(ctx?.driver?.is_online);
  const [busy, setBusy] = useState(false);
  const [here, setHere] = useState<{ lat: number; lng: number } | null>(null);
  const tracking = useDriverTracking({ online, tripId: null, tripStatus: null });
  useFocusEffect(useCallback(() => { refetch(); }, [refetch]));
  useEffect(() => { getCurrentLocation().then((l) => setHere(l.coords)).catch(() => {}); }, []);

  const wallet = useQuery({ queryKey: ["wallet"], queryFn: () => rpc("driver_wallet"), refetchInterval: 30_000 });
  const unreadMessages = useUnreadMessages();
  const offers = useQuery({ queryKey: ["offers"], enabled: online && !ctx?.active_trip_id, queryFn: () => rpc<any[]>("get_my_offers"), refetchInterval: 2500 });

  // Realtime: new offers arrive instantly; polling above is the fallback.
  useEffect(() => {
    if (!online || !ctx) return;
    const ch = supabase.channel(channelName(`offers:${ctx.profile.id}`))
      .on("postgres_changes", { event: "*", schema: "public", table: "ride_offers", filter: `driver_id=eq.${ctx.profile.id}` }, () => qc.invalidateQueries({ queryKey: ["offers"] }))
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [online, ctx, qc]);
  const offer = offers.data?.[0];
  useEffect(() => { if (offer) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {}); }, [offer?.offer_id]);

  async function toggle() {
    setBusy(true);
    try {
      if (online) await rpc("driver_set_online", { p_online: false });
      else {
        let l;
        try { l = await getCurrentLocation(); }
        catch (e) {
          Alert.alert("Location needed to go online", `${(e as Error).message}\n\nPassengers see your car on the map, so WAKA can't put you online without your location.`,
            [{ text: "Not now", style: "cancel" }, { text: "Open settings", onPress: openLocationSettings }]);
          return;
        }
        await rpc("driver_set_online", { p_online: true, p_lat: l.coords.lat, p_lng: l.coords.lng });
      }
      await qc.invalidateQueries({ queryKey: ["context"] });
    } catch (e) { Alert.alert("Couldn't change availability", (e as Error).message); } finally { setBusy(false); }
  }

  const pos = tracking.lastFix ?? here;
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <View style={{ height: "40%" }}>
        <AppMap pins={pos ? [{ id: "me", lat: pos.lat, lng: pos.lng, kind: online ? "car" : "me" }] : []} center={pos ?? undefined} follow={online && pos ? "me" : null} bottomInset={40} />
        <SafeAreaView edges={["top"]} style={s.top} pointerEvents="box-none">
          <Row style={{ justifyContent: "space-between" }}>
            <ModeSwitcher compact />
            <Row gap={10}>
              {DEV_TOOLS && <IconButton icon="construct-outline" label="Developer tools" onPress={() => router.push("/dev")} />}
              <IconButton icon="chatbubbles-outline" label="Messages" badge={unreadMessages.data ?? 0} onPress={() => router.push("/messages")} />
              <IconButton icon="notifications-outline" label="Notifications" badge={ctx?.unread_notifications} onPress={() => router.push("/notifications")} />
            </Row>
          </Row>
        </SafeAreaView>
      </View>
      <View style={s.sheet}>
        <Pressable onPress={toggle} disabled={busy || Boolean(ctx?.active_trip_id)} accessibilityRole="switch" accessibilityState={{ checked: online }}
          style={({ pressed }) => [s.toggle, { backgroundColor: online ? colors.dark : colors.primary, opacity: pressed || busy ? 0.85 : 1 }]}>
          <View style={[s.knob, { backgroundColor: online ? colors.primary : colors.dark }]}><Ionicons name="power" size={26} color={online ? colors.dark : colors.primary} /></View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: online ? colors.white : colors.dark, fontSize: 20, fontWeight: "800" }}>{busy ? "Updating…" : online ? "You're online" : "Go online"}</Text>
            <Text style={{ color: online ? "rgba(255,255,255,0.65)" : colors.dark }}>{online ? "Receiving ride requests nearby · tap to go offline" : "Tap to start receiving ride requests"}</Text>
          </View>
        </Pressable>
        {tracking.error && <Banner tone="warning">{tracking.error}</Banner>}
        {ctx?.active_trip_id && (
          <Card tone="mint" onPress={() => router.push(`/trip/${ctx.active_trip_id}`)}>
            <Row><Ionicons name="navigate-circle" size={26} color={colors.primaryDeep} /><View style={{ flex: 1 }}><Text variant="label">Active trip</Text><Text variant="caption">Tap to continue</Text></View><Ionicons name="chevron-forward" size={18} color={colors.dark} /></Row>
          </Card>
        )}
        <Row gap={10}>
          <Card style={{ flex: 1 }}><Text variant="caption">Today</Text><Text variant="heading">{formatNaira(Number(wallet.data?.today?.net ?? 0))}</Text><Text variant="caption">{wallet.data?.today?.trips ?? 0} trips</Text></Card>
          <Card style={{ flex: 1 }}><Text variant="caption">This week</Text><Text variant="heading">{formatNaira(Number(wallet.data?.week?.net ?? 0))}</Text><Text variant="caption">{wallet.data?.week?.trips ?? 0} trips</Text></Card>
          <Card style={{ flex: 1 }} onPress={() => router.push("/withdraw")}><Text variant="caption">Balance</Text><Text variant="heading">{formatNaira(Number(wallet.data?.available_kobo ?? 0))}</Text><Text variant="caption" style={{ color: colors.primaryDeep, fontWeight: "700" }}>Withdraw</Text></Card>
        </Row>
        <Row style={{ justifyContent: "space-between" }}><StatusChip status={online ? "online" : "offline"} /><Text variant="caption">{ctx?.vehicle ? `${ctx.vehicle.make} ${ctx.vehicle.model} · ${ctx.vehicle.plate_number}` : ""}</Text></Row>
        {online && !offer && !ctx?.active_trip_id && <Searching />}
        {!online && !ctx?.active_trip_id && (
          <Text variant="caption" style={{ textAlign: "center" }}>You keep 90% of every fare. Fares are set by the WAKA meter: no bargaining with passengers.</Text>
        )}
        {DEV_TOOLS && ctx?.simulation_enabled && online && !offer && !ctx?.active_trip_id && (
          <Button title="Send me a test ride request (demo)" icon="flask-outline" variant="outline" size="md" loading={busy}
            onPress={async () => {
              setBusy(true);
              try {
                const l = await getCurrentLocation();
                await rpc("update_driver_location", { p_lat: l.coords.lat, p_lng: l.coords.lng });
                const r = await rpc("dev_send_test_request"); await qc.invalidateQueries({ queryKey: ["offers"] }); if (r.status !== "searching") Alert.alert("Test request", `Status: ${r.status}`); }
              catch (e) { Alert.alert("Test request", (e as Error).message); } finally { setBusy(false); }
            }} />
        )}
      </View>
      <Tour id="driver-home" steps={[
        { icon: "car-sport", at: "middle", title: "Welcome to WAKA Driver", body: "This is your dashboard. Here's how to start earning in three steps." },
        { icon: "power", at: "middle", arrow: "down", title: "1. Go online", body: "Tap the big button to start receiving ride requests nearby. Tap again to go offline. We stop tracking your location then." },
        { icon: "notifications", at: "middle", title: "2. Accept a request", body: "A request pops up with the pickup, destination and estimated fare. You have about 30 seconds to accept before it goes to the next driver." },
        { icon: "speedometer", at: "middle", title: "3. Drive, and the meter does the rest", body: "Tap Arrived, then Start trip. GPS works out the fare. When you end the trip and the passenger pays, 90% lands in your WAKA wallet instantly." },
        { icon: "cash", at: "middle", arrow: "down", title: "Your money", body: "Today's earnings, this week and your balance are right here. Tap Balance to withdraw to your bank." },
      ]} />
      {offer && <IncomingRequest offer={offer} onDone={() => { qc.invalidateQueries({ queryKey: ["offers"] }); qc.invalidateQueries({ queryKey: ["context"] }); }} />}
    </View>
  );
}

/** Incoming ride request with an expiry countdown. Acceptance is atomic on the server. */
function IncomingRequest({ offer, onDone }: { offer: any; onDone: () => void }) {
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState<"accept" | "decline" | null>(null);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 250); return () => clearInterval(t); }, []);
  const total = offer.is_direct ? 120_000 : 30_000;
  const left = Math.max(0, new Date(offer.expires_at).getTime() - now);
  const enter = useRef(new Animated.Value(0)).current;
  useEffect(() => { Animated.spring(enter, { toValue: 1, useNativeDriver: true, friction: 8, tension: 60 }).start(); }, [enter]);
  const urgent = left < 10_000;
  useEffect(() => { if (left === 0) onDone(); }, [left === 0]);

  async function respond(accept: boolean) {
    setBusy(accept ? "accept" : "decline");
    try {
      const r = await rpc("respond_to_offer", { p_offer_id: offer.offer_id, p_accept: accept });
      if (accept && r.trip_id) router.push(`/trip/${r.trip_id}`);
    } catch (e) { Alert.alert(accept ? "Couldn't accept" : "Error", (e as Error).message); }
    finally { setBusy(null); onDone(); }
  }
  return (
    <View style={s.overlay}>
      <Animated.View style={{ transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [400, 0] }) }] }}>
      <SafeAreaView edges={["bottom"]} style={s.offer}>
        <Row style={{ justifyContent: "space-between" }}>
          <View style={{ gap: 2 }}>
            <Text variant="caption" style={{ color: colors.primary, fontWeight: "800", letterSpacing: 1 }}>NEW RIDE REQUEST</Text>
            <Text style={{ color: colors.white, fontSize: 30, fontWeight: "800" }}>{formatNaira(Number(offer.est_fare_kobo ?? 0))}</Text>
            <Text variant="caption" style={{ color: "rgba(255,255,255,0.6)" }}>estimated fare · you keep about {formatNaira(Math.round(Number(offer.est_fare_kobo ?? 0) * 0.9))}</Text>
          </View>
          <View style={[s.countdown, { borderColor: urgent ? colors.danger : colors.primary }]}>
            <Text style={{ color: colors.white, fontWeight: "800", fontSize: 22 }}>{Math.ceil(left / 1000)}</Text>
            <Text variant="caption" style={{ color: "rgba(255,255,255,0.6)", fontSize: 10 }}>sec</Text>
          </View>
        </Row>
        <View style={{ height: 5, backgroundColor: "rgba(255,255,255,0.15)", borderRadius: 3 }}><View style={{ height: 5, borderRadius: 3, backgroundColor: urgent ? colors.danger : colors.primary, width: `${Math.min(100, (left / total) * 100)}%` }} /></View>
        {offer.is_direct && <Row gap={8} style={{ backgroundColor: "rgba(6,207,156,0.14)", borderRadius: 12, padding: 10 }}>
          <Ionicons name="heart" size={18} color={colors.primary} />
          <Text style={{ color: colors.white, flex: 1, fontWeight: "600" }}>{offer.passenger_name} asked for you directly{offer.rides_together ? ` · ${offer.rides_together} ride${offer.rides_together === 1 ? "" : "s"} together` : ""}. You have 2 minutes to answer.</Text>
        </Row>}
        {offer.rider_name && <Row gap={8} style={{ backgroundColor: "rgba(6,207,156,0.14)", borderRadius: 12, padding: 10 }}>
          <Ionicons name={offer.rider_is_child ? "happy" : "people"} size={18} color={colors.primary} />
          <Text style={{ color: colors.white, flex: 1, fontWeight: "600" }}>{offer.rider_is_child ? `Picking up a child: ${offer.rider_name}` : `Ride for ${offer.rider_name}`} · booked by {offer.passenger_name}. You'll need their 4-digit code to start.</Text>
        </Row>}
        <Row style={{ alignItems: "flex-start" }}><View style={[s.dot, { backgroundColor: colors.primary }]} /><View style={{ flex: 1 }}><Text style={{ color: colors.white, fontWeight: "700" }}>{offer.pickup_address}</Text><Text variant="caption" style={{ color: "rgba(255,255,255,0.6)" }}>{formatDistance(offer.pickup_distance_m)} away from you</Text></View></Row>
        <Row style={{ alignItems: "flex-start" }}><View style={[s.dot, { backgroundColor: colors.white, borderRadius: 2 }]} /><Text style={{ color: colors.white, flex: 1 }}>{offer.dropoff_address}</Text></Row>
        <Row style={{ justifyContent: "space-between" }}>
          <Stat label="Trip" value={`~${Math.round((offer.est_duration_s ?? 0) / 60)} min`} />
          <Stat label="Pickup" value={`${(Number(offer.pickup_distance_m ?? 0) / 1000).toFixed(1)} km away`} />
          <Stat label={offer.rider_name ? "Booked by" : "Passenger"} value={`${offer.passenger_name} ★${Number(offer.passenger_rating ?? 5).toFixed(1)}`} />
        </Row>
        <Row>
          <Button title="Decline" variant="onDark" style={{ flex: 1 }} onPress={() => respond(false)} loading={busy === "decline"} />
          <View style={{ flex: 2 }}><Button title="Accept ride" onPress={() => respond(true)} loading={busy === "accept"} /></View>
        </Row>
        <Text variant="caption" style={{ color: "rgba(255,255,255,0.5)", textAlign: "center" }}>Fare is metered at {formatNaira(Number(offer.rate_per_minute_kobo))}/active minute. No negotiation.</Text>
      </SafeAreaView>
      </Animated.View>
    </View>
  );
}
/** Animated radar while the driver waits for requests. */
function Searching() {
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(pulse, { toValue: 1, duration: 1800, easing: Easing.out(Easing.ease), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  return (
    <Row style={{ justifyContent: "center", paddingVertical: 4 }}>
      <View style={{ width: 34, height: 34, alignItems: "center", justifyContent: "center" }}>
        <Animated.View style={{ position: "absolute", width: 34, height: 34, borderRadius: 17, backgroundColor: colors.primary,
          opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.45, 0] }), transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1.4] }) }] }} />
        <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: colors.primary }} />
      </View>
      <Text variant="label">Looking for riders near you…</Text>
    </Row>
  );
}

const Stat = ({ label, value }: { label: string; value: string }) => <View><Text variant="caption" style={{ color: "rgba(255,255,255,0.5)" }}>{label}</Text><Text style={{ color: colors.white, fontWeight: "700" }}>{value}</Text></View>;

const s = StyleSheet.create({
  top: { position: "absolute", top: 0, left: 0, right: 0, paddingHorizontal: 16, paddingTop: 8 },
  sheet: { flex: 1, backgroundColor: colors.white, borderTopLeftRadius: 28, borderTopRightRadius: 28, marginTop: -24, padding: 20, gap: 14 },
  toggle: { borderRadius: 24, padding: 16, flexDirection: "row", alignItems: "center", gap: 14 },
  knob: { width: 56, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center" },
  overlay: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(17,22,20,0.45)", justifyContent: "flex-end" },
  offer: { backgroundColor: colors.dark, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20, gap: 14 },
  dot: { width: 10, height: 10, borderRadius: 5, marginTop: 5 },
  countdown: { width: 66, height: 66, borderRadius: 33, borderWidth: 4, alignItems: "center", justifyContent: "center" },
});
