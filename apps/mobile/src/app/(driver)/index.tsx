import { Ionicons } from "@expo/vector-icons";
import { colors, formatDistance, formatNaira } from "@waka/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Alert, Pressable, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppMap } from "@/components/app-map";
import { ModeSwitcher } from "@/components/mode-switcher";
import { Banner, Button, Card, IconButton, Row, StatusChip, Text } from "@/components/ui";
import { useDriverTracking } from "@/hooks/use-driver-tracking";
import { DEV_TOOLS } from "@/lib/config";
import { getCurrentLocation } from "@/lib/location";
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
  useEffect(() => { getCurrentLocation().then((l) => setHere(l.coords)); }, []);

  const wallet = useQuery({ queryKey: ["wallet"], queryFn: () => rpc("driver_wallet"), refetchInterval: 30_000 });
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
        const l = await getCurrentLocation();
        if (l.denied) Alert.alert("Location needed", "Using the demo location because location permission was denied.");
        await rpc("driver_set_online", { p_online: true, p_lat: l.coords.lat, p_lng: l.coords.lng });
      }
      await qc.invalidateQueries({ queryKey: ["context"] });
    } catch (e) { Alert.alert("Couldn't change availability", (e as Error).message); } finally { setBusy(false); }
  }

  const pos = tracking.lastFix ?? here;
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <View style={{ height: "40%" }}>
        <AppMap pins={pos ? [{ id: "me", lat: pos.lat, lng: pos.lng, kind: online ? "car" : "me" }] : []} center={pos ?? undefined} />
        <SafeAreaView edges={["top"]} style={s.top} pointerEvents="box-none">
          <Row style={{ justifyContent: "space-between" }}>
            <ModeSwitcher compact />
            <Row gap={10}>
              {DEV_TOOLS && <IconButton icon="construct-outline" label="Developer tools" onPress={() => router.push("/dev")} />}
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
        {online && !offer && !ctx?.active_trip_id && <Text variant="caption" style={{ textAlign: "center" }}>Waiting for ride requests… Stay in a busy area to get matched faster.</Text>}
      </View>
      {offer && <IncomingRequest offer={offer} onDone={() => { qc.invalidateQueries({ queryKey: ["offers"] }); qc.invalidateQueries({ queryKey: ["context"] }); }} />}
    </View>
  );
}

/** Incoming ride request with an expiry countdown. Acceptance is atomic on the server. */
function IncomingRequest({ offer, onDone }: { offer: any; onDone: () => void }) {
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState<"accept" | "decline" | null>(null);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 250); return () => clearInterval(t); }, []);
  const total = 30_000;
  const left = Math.max(0, new Date(offer.expires_at).getTime() - now);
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
      <SafeAreaView edges={["bottom"]} style={s.offer}>
        <Row style={{ justifyContent: "space-between" }}>
          <Text variant="caption" style={{ color: colors.primary, fontWeight: "800", letterSpacing: 1 }}>NEW RIDE REQUEST</Text>
          <Text style={{ color: colors.white, fontWeight: "800", fontSize: 18 }}>{Math.ceil(left / 1000)}s</Text>
        </Row>
        <View style={{ height: 4, backgroundColor: "rgba(255,255,255,0.15)", borderRadius: 2 }}><View style={{ height: 4, borderRadius: 2, backgroundColor: colors.primary, width: `${Math.min(100, (left / total) * 100)}%` }} /></View>
        <Row style={{ alignItems: "flex-start" }}><View style={[s.dot, { backgroundColor: colors.primary }]} /><View style={{ flex: 1 }}><Text style={{ color: colors.white, fontWeight: "700" }}>{offer.pickup_address}</Text><Text variant="caption" style={{ color: "rgba(255,255,255,0.6)" }}>{formatDistance(offer.pickup_distance_m)} away from you</Text></View></Row>
        <Row style={{ alignItems: "flex-start" }}><View style={[s.dot, { backgroundColor: colors.white, borderRadius: 2 }]} /><Text style={{ color: colors.white, flex: 1 }}>{offer.dropoff_address}</Text></Row>
        <Row style={{ justifyContent: "space-between" }}>
          <Stat label="Trip" value={`~${Math.round((offer.est_duration_s ?? 0) / 60)} min`} />
          <Stat label="Est. fare" value={formatNaira(Number(offer.est_fare_kobo ?? 0))} />
          <Stat label="Passenger" value={`${offer.passenger_name} ★${Number(offer.passenger_rating ?? 5).toFixed(1)}`} />
        </Row>
        <Row>
          <Button title="Decline" variant="outline" style={{ flex: 1, backgroundColor: "transparent", borderColor: "rgba(255,255,255,0.25)" }} onPress={() => respond(false)} loading={busy === "decline"} />
          <View style={{ flex: 2 }}><Button title="Accept ride" onPress={() => respond(true)} loading={busy === "accept"} /></View>
        </Row>
        <Text variant="caption" style={{ color: "rgba(255,255,255,0.5)", textAlign: "center" }}>Fare is metered at {formatNaira(Number(offer.rate_per_minute_kobo))}/active minute. No negotiation.</Text>
      </SafeAreaView>
    </View>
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
});
