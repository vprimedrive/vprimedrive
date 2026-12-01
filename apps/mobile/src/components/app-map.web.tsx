import { colors, type LatLng } from "@vprime/core";
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import type { MapPin } from "./app-map";
export type { MapPin } from "./app-map";

/** Web preview: native maps aren't available in the browser, so render a schematic map. */
export function AppMap({ pins, route, style }: { pins: MapPin[]; route?: LatLng[]; style?: StyleProp<ViewStyle>; center?: LatLng; fitKey?: string }) {
  const all = [...pins, ...(route ?? [])];
  const lats = all.map((p) => p.lat), lngs = all.map((p) => p.lng);
  const minLat = Math.min(...lats, 6.40), maxLat = Math.max(...lats, 6.46), minLng = Math.min(...lngs, 3.39), maxLng = Math.max(...lngs, 3.46);
  const pos = (p: LatLng) => ({ left: `${8 + ((p.lng - minLng) / (maxLng - minLng || 1)) * 84}%`, top: `${8 + ((maxLat - p.lat) / (maxLat - minLat || 1)) * 60}%` });
  const color = { me: colors.primary, driver: colors.primary, car: colors.dark, pickup: colors.primary, dropoff: colors.dark };
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: "#E6EEEA" }, style]}>
      {[...Array(10)].map((_, i) => <View key={i} style={{ position: "absolute", left: 0, right: 0, top: `${i * 10}%`, height: 1, backgroundColor: "#D7E2DD" }} />)}
      {route?.map((p, i) => <View key={`r${i}`} style={[{ position: "absolute", width: 5, height: 5, borderRadius: 3, backgroundColor: colors.primary }, pos(p) as object]} />)}
      {pins.map((p) => <View key={p.id} style={[{ position: "absolute", width: 16, height: 16, borderRadius: 8, borderWidth: 2, borderColor: "#fff", backgroundColor: color[p.kind] }, pos(p) as object]} />)}
      <Text style={{ position: "absolute", top: 8, right: 10, fontSize: 11, color: colors.muted }}>Map preview (web) — use a phone for live maps</Text>
    </View>
  );
}
