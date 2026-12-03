import { Ionicons } from "@expo/vector-icons";
import { colors, formatDistance, formatNaira } from "@waka/core";
import { useQuery } from "@tanstack/react-query";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppMap, type MapPin } from "@/components/app-map";
import { ModeSwitcher } from "@/components/mode-switcher";
import { Tour } from "@/components/tour";
import { Banner, Button, Card, Chip, IconButton, Row, Text } from "@/components/ui";
import { DEV_TOOLS } from "@/lib/config";
import { getCurrentLocation, LocationError, openLocationSettings, type LocationResult } from "@/lib/location";
import { reverseGeocode } from "@/lib/maps";
import { rpc, supabase } from "@/lib/supabase";
import { useAppContext } from "@/providers/session";
import { useBooking } from "@/hooks/use-booking";
import { useWallet } from "@/hooks/use-wallet";
import { FamilyRideCard } from "@/components/family";
import { useUnreadMessages } from "@/hooks/use-chat";
import { firstName, useFamily, useFamilyRides, type FamilyContact } from "@/hooks/use-family";

export default function PassengerHome() {
  const { data: ctx, refetch } = useAppContext();
  const booking = useBooking();
  const wallet = useWallet();
  const family = useFamily();
  const familyRides = useFamilyRides();
  const unreadMessages = useUnreadMessages();
  const [loc, setLoc] = useState<LocationResult | null>(null);
  const [locError, setLocError] = useState<LocationError | null>(null);

  async function locate() {
    try {
      const l = await getCurrentLocation();
      setLoc(l); setLocError(null);
      if (!booking.pickup || booking.pickup.name === "Current location") booking.setPickup({ ...l.coords, address: await reverseGeocode(l.coords), name: "Current location" });
    } catch (e) { setLocError(e instanceof LocationError ? e : new LocationError("unavailable")); }
  }
  useEffect(() => { locate(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useFocusEffect(useCallback(() => { refetch(); familyRides.refetch(); booking.setRider(null); booking.setDriver(null); locate(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [refetch]));

  const center = booking.pickup ?? loc?.coords;
  const drivers = useQuery({
    queryKey: ["nearby", center?.lat?.toFixed(3), center?.lng?.toFixed(3)],
    enabled: Boolean(center),
    queryFn: () => rpc<any[]>("nearby_drivers", { p_lat: center!.lat, p_lng: center!.lng }),
    refetchInterval: 10_000,
  });
  const places = useQuery({ queryKey: ["saved_places"], queryFn: async () => (await supabase.from("saved_places").select("*").order("created_at")).data ?? [] });

  const pins: MapPin[] = [
    ...(center ? [{ id: "me", lat: center.lat, lng: center.lng, kind: "me" as const }] : []),
    ...(drivers.data ?? []).map((d) => ({ id: d.driver_id, lat: d.lat, lng: d.lng, kind: "driver" as const, heading: d.heading, title: `${d.vehicle_make} ${d.vehicle_model}` })),
  ];
  const nearest = drivers.data?.[0];

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <AppMap pins={pins} center={center ?? undefined} fitKey={`home-${pins.length}`} bottomInset={440} />
      <SafeAreaView edges={["top"]} style={s.top} pointerEvents="box-none">
        <Row style={{ justifyContent: "space-between" }}>
          <ModeSwitcher compact />
          <Row gap={10}>
            {DEV_TOOLS && <IconButton icon="construct-outline" label="Developer tools" onPress={() => router.push("/dev")} />}
            <IconButton icon="chatbubbles-outline" label="Messages" badge={unreadMessages.data ?? 0} onPress={() => router.push("/messages")} />
            <IconButton icon="notifications-outline" label="Notifications" badge={ctx?.unread_notifications} onPress={() => router.push("/notifications")} />
          </Row>
        </Row>
        {!loc && !locError && <View style={s.pill}><Ionicons name="locate" size={13} color={colors.dark} /><Text variant="caption" style={{ color: colors.dark }}>Finding your location…</Text></View>}
      </SafeAreaView>

      <View style={s.sheet}>
        <View style={s.grabber} />
        {locError && <Card tone="mint">
          <Row><Ionicons name="location" size={22} color={colors.primaryDeep} /><View style={{ flex: 1 }}><Text variant="label">{locError.reason === "off" ? "Turn on location" : locError.reason === "denied" ? "Allow location" : "Can't find you yet"}</Text><Text variant="caption">{locError.message}</Text></View></Row>
          <Row>
            <Button title="Try again" size="md" style={{ flex: 1 }} onPress={locate} />
            {(locError.reason === "off" || !locError.canAskAgain) && <Button title="Open settings" size="md" variant="outline" style={{ flex: 1 }} onPress={openLocationSettings} />}
          </Row>
        </Card>}
        {ctx?.profile.account_status === "suspended" && <Banner tone="danger" title="Account suspended">Contact support to restore access.</Banner>}
        <Row style={{ justifyContent: "space-between" }}>
          <Text variant="title" style={{ fontSize: 24 }}>Hi {ctx?.profile.full_name?.split(" ")[0] ?? "there"} 👋</Text>
          <Pressable onPress={() => router.push("/wallet")} style={s.wallet} accessibilityLabel="WAKA wallet">
            <Ionicons name="wallet" size={15} color={colors.primaryDeep} />
            <Text variant="label" style={{ fontSize: 13 }}>{wallet.data ? formatNaira(wallet.data.balance_kobo) : "…"}</Text>
          </Pressable>
        </Row>
        <Pressable onPress={() => router.push("/book")} style={s.search} accessibilityRole="search">
          <Ionicons name="search" size={20} color={colors.dark} />
          <Text variant="heading" style={{ flex: 1, fontSize: 17 }}>Where to?</Text>
          <View style={s.now}><Ionicons name="time-outline" size={14} color={colors.dark} /><Text variant="label" style={{ fontSize: 12.5 }}>Now</Text></View>
        </Pressable>
        <Pressable onPress={() => router.push({ pathname: "/book", params: { field: "pickup" } })}>
          <Row gap={8}><View style={s.dot} /><Text variant="caption" numberOfLines={1} style={{ flex: 1 }}>Pickup: <Text variant="caption" style={{ color: colors.dark, fontWeight: "600" }}>{booking.pickup?.address ?? "Locating…"}</Text></Text><Text variant="caption" style={{ color: colors.primaryDeep, fontWeight: "700" }}>Change</Text></Row>
        </Pressable>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {(places.data ?? []).map((p: any) => (
            <Chip key={p.id} label={p.label} icon={p.label.toLowerCase() === "home" ? "home-outline" : p.label.toLowerCase() === "work" ? "briefcase-outline" : "bookmark-outline"}
              onPress={() => { booking.setDropoff({ lat: p.lat, lng: p.lng, address: p.address, name: p.label }); router.push("/ride-options"); }} />
          ))}
          <Chip label="My drivers" icon="heart-outline" onPress={() => router.push("/my-drivers")} />
          <Chip label="Add place" icon="add" onPress={() => router.push("/saved-places")} />
        </ScrollView>
        {(familyRides.data ?? []).map((r) => <FamilyRideCard key={r.id} ride={r} compact />)}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, alignItems: "center" }}>
          <Ionicons name="people" size={16} color={colors.primaryDeep} />
          <Text variant="caption" style={{ fontWeight: "700" }}>Book for</Text>
          {(family.data ?? []).map((c: FamilyContact) => (
            <Chip key={c.id} label={firstName(c.full_name)} icon={c.is_child ? "happy-outline" : "person-outline"}
              onPress={() => { booking.setRider(c); booking.setDropoff(null); router.push({ pathname: "/book", params: { field: "pickup" } }); }} />
          ))}
          <Chip label={family.data?.length ? "Family & friends" : "Family & friends — add up to 3"} icon={family.data?.length ? "settings-outline" : "add"} onPress={() => router.push("/family")} />
        </ScrollView>
        <Card tone="mint" style={{ padding: 12 }}>
          <Row>
            <Ionicons name="car-sport" size={22} color={colors.primaryDeep} />
            <View style={{ flex: 1 }}>
              <Text variant="label">{drivers.isLoading ? "Looking for drivers…" : drivers.data?.length ? `${drivers.data.length} driver${drivers.data.length > 1 ? "s" : ""} nearby` : "No drivers nearby right now"}</Text>
              <Text variant="caption">{nearest ? `Nearest is ${formatDistance(nearest.distance_m)} away · ~${Math.max(1, Math.round(nearest.eta_seconds / 60))} min` : DEV_TOOLS ? "Tip: Developer tools → “Place demo drivers near me”" : "Try again in a few minutes."}</Text>
            </View>
          </Row>
        </Card>
      </View>
      <Tour id="passenger-home" steps={[
        { icon: "sparkles", at: "middle", title: "Welcome to WAKA 👋", body: "Booking a ride takes three taps. Here's a quick tour. You can replay it any time from Profile → How WAKA works." },
        { icon: "car-sport", at: "top", title: "Drivers near you", body: "Cars on the map are verified WAKA drivers who are online right now. The card below tells you how far the nearest one is." },
        { icon: "search", at: "middle", arrow: "down", title: "1. Tap “Where to?”", body: "Search for a place or pick a saved one like Home or Work. Your pickup is your current location unless you change it." },
        { icon: "speedometer", at: "middle", title: "2. See the fare before you go", body: "WAKA shows an estimate and the per-minute rate. The final fare comes from the GPS meter, so there's no haggling with drivers." },
        { icon: "people", at: "middle", title: "Book for family & friends", body: "Save up to 3 people — like your kids for the school run — and book a ride for them from anywhere. They get a secret code so they only get into the right car." },
        { icon: "wallet", at: "middle", arrow: "down", title: "3. Pay in one tap", body: "Your WAKA wallet balance is shown here. Fund it once, and every ride is paid instantly when you arrive." },
      ]} />
    </View>
  );
}

const s = StyleSheet.create({
  top: { position: "absolute", top: 0, left: 0, right: 0, paddingHorizontal: 16, paddingTop: 8, gap: 10 },
  pill: { alignSelf: "flex-start", flexDirection: "row", gap: 6, alignItems: "center", backgroundColor: colors.warningBg, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  sheet: { position: "absolute", left: 0, right: 0, bottom: 0, backgroundColor: colors.white, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20, paddingTop: 10, gap: 14, shadowColor: "#000", shadowOpacity: 0.12, shadowRadius: 20, elevation: 12 },
  grabber: { alignSelf: "center", width: 40, height: 5, borderRadius: 3, backgroundColor: colors.line },
  search: { height: 58, borderRadius: 18, backgroundColor: colors.background, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16 },
  now: { flexDirection: "row", gap: 4, alignItems: "center", backgroundColor: colors.white, borderRadius: 999, paddingHorizontal: 10, height: 30 },
  wallet: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: colors.mint, borderRadius: 999, paddingHorizontal: 12, height: 34 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary },
});
