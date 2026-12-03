import { Ionicons } from "@expo/vector-icons";
import { colors, haversineM, formatDistance, type Place } from "@waka/core";
import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, FlatList, Pressable, TextInput, View } from "react-native";
import { Banner, ListItem, Row, SectionTitle, Text } from "@/components/ui";
import { useBooking, type Stop } from "@/hooks/use-booking";
import { getCurrentLocation, openLocationSettings } from "@/lib/location";
import { reverseGeocode, searchPlaces } from "@/lib/maps";
import { supabase } from "@/lib/supabase";

export default function Book() {
  const params = useLocalSearchParams<{ field?: string }>();
  const booking = useBooking();
  const [field, setField] = useState<"pickup" | "dropoff">(params.field === "pickup" ? "pickup" : "dropoff");
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => { const t = setTimeout(() => setDebounced(q), 250); return () => clearTimeout(t); }, [q]);

  const near = booking.pickup ?? undefined;
  const results = useQuery({ queryKey: ["places", debounced, near?.lat], queryFn: () => searchPlaces(debounced, near) });
  const saved = useQuery({ queryKey: ["saved_places"], queryFn: async () => (await supabase.from("saved_places").select("*")).data ?? [] });
  const recent = useQuery({ queryKey: ["recent-destinations"], queryFn: async () => {
    const { data } = await supabase.from("trips").select("dropoff_address,dropoff_lat,dropoff_lng,created_at").order("created_at", { ascending: false }).limit(20);
    const seen = new Set<string>();
    return (data ?? []).filter((t) => !seen.has(t.dropoff_address) && seen.add(t.dropoff_address)).slice(0, 3);
  } });

  function choose(stop: Stop) {
    if (field === "pickup") {
      booking.setPickup(stop);
      setField("dropoff");
      setQ("");
      if (booking.dropoff) router.replace("/ride-options");
    } else {
      booking.setDropoff(stop);
      router.replace("/ride-options");
    }
  }
  async function useMyLocation() {
    try {
      const l = await getCurrentLocation();
      choose({ ...l.coords, address: await reverseGeocode(l.coords), name: "Current location" });
    } catch (e) {
      Alert.alert("Location needed", (e as Error).message, [{ text: "OK", style: "cancel" }, { text: "Open settings", onPress: openLocationSettings }]);
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.white }}>
      <View style={{ padding: 16, gap: 10, borderBottomWidth: 1, borderBottomColor: colors.line }}>
        {booking.rider && <Row gap={8} style={{ backgroundColor: colors.mint, borderRadius: 12, padding: 10 }}>
          <Ionicons name={booking.rider.is_child ? "happy" : "people"} size={18} color={colors.primaryDeep} />
          <Text variant="caption" style={{ flex: 1, color: colors.dark }}>Booking for <Text variant="caption" style={{ fontWeight: "800", color: colors.dark }}>{booking.rider.full_name}</Text>. {field === "pickup" ? "Where should the driver pick them up?" : "Where are they going?"}</Text>
          <Pressable onPress={() => booking.setRider(null)} hitSlop={8}><Text variant="caption" style={{ color: colors.primaryDeep, fontWeight: "700" }}>Book for me</Text></Pressable>
        </Row>}
        <StopInput dot={colors.primary} label="Pickup" active={field === "pickup"} value={field === "pickup" ? q : booking.pickup?.address ?? ""} onFocus={() => { setField("pickup"); setQ(""); }} onChangeText={setQ} placeholder={booking.rider ? "Their pickup location" : "Pickup location"} />
        <StopInput dot={colors.dark} label="Destination" active={field === "dropoff"} value={field === "dropoff" ? q : booking.dropoff?.address ?? ""} onFocus={() => { setField("dropoff"); setQ(""); }} onChangeText={setQ} placeholder="Where to?" autoFocus={field === "dropoff"} />
      </View>
      {results.data?.simulated && <View style={{ padding: 12 }}><Banner tone="warning" icon="flask-outline">Map search is unavailable right now, so we are showing popular Lagos & Abuja places. Try again in a minute.</Banner></View>}
      <FlatList
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 16 }}
        data={results.data?.results ?? []}
        keyExtractor={(p) => p.id}
        ListHeaderComponent={<View style={{ gap: 2, marginBottom: 6 }}>
          {field === "pickup" && <ListItem icon="locate" title="Use my current location" onPress={useMyLocation} />}
          {!q && Boolean(saved.data?.length) && <SectionTitle>Saved places</SectionTitle>}
          {!q && (saved.data ?? []).map((p: any) => <ListItem key={p.id} icon="bookmark" title={p.label} subtitle={p.address} onPress={() => choose({ lat: p.lat, lng: p.lng, address: p.address, name: p.label })} />)}
          {!q && field === "dropoff" && Boolean(recent.data?.length) && <SectionTitle>Recent trips</SectionTitle>}
          {!q && field === "dropoff" && (recent.data ?? []).map((t: any) => <ListItem key={t.dropoff_address} icon="time-outline" title={t.dropoff_address.split(",")[0]} subtitle={t.dropoff_address}
            onPress={() => choose({ lat: t.dropoff_lat, lng: t.dropoff_lng, address: t.dropoff_address, name: t.dropoff_address.split(",")[0] })} />)}
          {!q && <SectionTitle>Popular places</SectionTitle>}
        </View>}
        renderItem={({ item }: { item: Place }) => (
          <ListItem icon="location-outline" title={item.name} subtitle={item.address}
            right={near ? <Text variant="caption">{formatDistance(haversineM(near, item))}</Text> : undefined}
            onPress={() => choose({ lat: item.lat, lng: item.lng, address: `${item.name}, ${item.address}`, name: item.name })} />
        )}
        ListEmptyComponent={results.isLoading ? <Text variant="caption">Searching…</Text> : <Text variant="caption">No places found. Try another name.</Text>}
      />
    </View>
  );
}

function StopInput({ dot, label, active, ...rest }: { dot: string; label: string; active: boolean } & React.ComponentProps<typeof TextInput>) {
  return (
    <Row style={{ backgroundColor: active ? colors.mint : colors.background, borderRadius: 14, paddingHorizontal: 14, height: 52, borderWidth: active ? 1.5 : 0, borderColor: colors.primary }}>
      <View style={{ width: 10, height: 10, borderRadius: label === "Pickup" ? 5 : 2, backgroundColor: dot }} />
      <TextInput accessibilityLabel={label} placeholderTextColor={colors.muted} style={{ flex: 1, fontSize: 16, color: colors.dark }} {...rest} />
      {active && <Pressable onPress={() => rest.onChangeText?.("")}><Ionicons name="close-circle" size={18} color={colors.muted} /></Pressable>}
    </Row>
  );
}
