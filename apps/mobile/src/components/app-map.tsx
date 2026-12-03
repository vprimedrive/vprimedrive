import { Ionicons } from "@expo/vector-icons";
import { colors, haversineM, type LatLng } from "@waka/core";
import Constants, { ExecutionEnvironment } from "expo-constants";
import { useEffect, useRef } from "react";
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import MapView, { Marker, Polyline } from "react-native-maps";
import { OsmMap } from "@/components/osm-map";

/**
 * Google Maps on Android needs an API key baked into the build. Expo Go ships its own;
 * a standalone APK without GOOGLE_MAPS_ANDROID_KEY uses a free OpenStreetMap view instead of crashing.
 */
const USE_OSM = Platform.OS === "android" && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient
  && !(Constants.expoConfig?.android as any)?.config?.googleMaps?.apiKey;

export interface MapPin { id: string; lat: number; lng: number; kind: "me" | "driver" | "car" | "pickup" | "dropoff"; title?: string; heading?: number | null }
export interface AppMapProps {
  pins: MapPin[]; route?: LatLng[]; style?: StyleProp<ViewStyle>; center?: LatLng; fitKey?: string;
  /** Pin id to keep centred at street level (e.g. the car during a ride). */
  follow?: string | null;
  /** Where the car has already been, drawn faded behind it. */
  trail?: LatLng[];
  /** Height of the sheet covering the bottom of the map, so fitting keeps everything visible. */
  bottomInset?: number;
}

function Pin({ kind, heading }: { kind: MapPin["kind"]; heading?: number | null }) {
  if (kind === "car" || kind === "driver") {
    return (
      <View style={[s.car, kind === "car" && { backgroundColor: colors.dark }, { transform: [{ rotate: `${heading ?? 0}deg` }] }]}>
        <Ionicons name="navigate" size={14} color={kind === "car" ? colors.primary : colors.dark} />
      </View>
    );
  }
  if (kind === "me") return <View style={s.meOuter}><View style={s.meInner} /></View>;
  return <View style={[s.stop, { backgroundColor: kind === "pickup" ? colors.primary : colors.dark }]}><View style={s.stopDot} /></View>;
}

export function AppMap(props: AppMapProps) {
  return USE_OSM ? <OsmMap {...props} /> : <GoogleMap {...props} />;
}

function GoogleMap({ pins, route, style, center, fitKey, follow, trail, bottomInset = 320 }: AppMapProps) {
  const ref = useRef<MapView>(null);
  const c = center ?? pins[0] ?? { lat: 6.4281, lng: 3.4216 };
  const anchor = pins.find((p) => p.kind !== "driver");
  const near = (p: MapPin) => p.kind !== "driver" || !anchor || haversineM(anchor, p) < 3000; // don't zoom out for a driver across town
  const coords = [...pins.filter(near).map((p) => ({ latitude: p.lat, longitude: p.lng })), ...(route ?? []).map((p) => ({ latitude: p.lat, longitude: p.lng }))];
  const key = fitKey ?? `${pins.map((p) => p.kind).join()}-${route?.length ?? 0}`;

  useEffect(() => {
    if (coords.length > 1) {
      const t = setTimeout(() => ref.current?.fitToCoordinates(coords, { edgePadding: { top: 80, bottom: bottomInset, left: 50, right: 50 }, animated: true }), 300);
      return () => clearTimeout(t);
    }
    // Refit only when the set of things on the map changes, not on every GPS tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  // Follow the car at street level during a ride.
  const followed = follow ? pins.find((p) => p.id === follow) : null;
  useEffect(() => {
    if (followed) ref.current?.animateCamera({ center: { latitude: followed.lat, longitude: followed.lng }, zoom: 16.5 }, { duration: 900 });
  }, [followed?.lat, followed?.lng]); // eslint-disable-line react-hooks/exhaustive-deps
  // Move to the real position once GPS arrives (or the pickup changes) when there's only one point to show.
  const one = coords.length <= 1 ? `${c.lat.toFixed(4)},${c.lng.toFixed(4)}` : null;
  useEffect(() => {
    if (one) ref.current?.animateToRegion({ latitude: c.lat, longitude: c.lng, latitudeDelta: 0.02, longitudeDelta: 0.02 }, 400);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [one]);

  return (
    <MapView ref={ref} style={[StyleSheet.absoluteFill, style]} showsCompass={false} showsMyLocationButton={false} toolbarEnabled={false}
      initialRegion={{ latitude: c.lat, longitude: c.lng, latitudeDelta: 0.04, longitudeDelta: 0.04 }}>
      {trail && trail.length > 1 && <Polyline coordinates={trail.map((p) => ({ latitude: p.lat, longitude: p.lng }))} strokeColor="rgba(138,148,166,0.7)" strokeWidth={5} lineDashPattern={[2, 8]} />}
      {route && route.length > 1 && (
        <>
          <Polyline coordinates={route.map((p) => ({ latitude: p.lat, longitude: p.lng }))} strokeColor={colors.dark} strokeWidth={7} />
          <Polyline coordinates={route.map((p) => ({ latitude: p.lat, longitude: p.lng }))} strokeColor={colors.primary} strokeWidth={4} />
        </>
      )}
      {pins.map((p) => (
        <Marker key={p.id} coordinate={{ latitude: p.lat, longitude: p.lng }} title={p.title} anchor={{ x: 0.5, y: 0.5 }} tracksViewChanges={false}>
          <Pin kind={p.kind} heading={p.heading} />
        </Marker>
      ))}
    </MapView>
  );
}

const s = StyleSheet.create({
  car: { width: 30, height: 30, borderRadius: 15, backgroundColor: colors.primary, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: colors.white, shadowColor: "#000", shadowOpacity: 0.25, shadowRadius: 4, elevation: 4 },
  meOuter: { width: 26, height: 26, borderRadius: 13, backgroundColor: "rgba(6,207,156,0.25)", alignItems: "center", justifyContent: "center" },
  meInner: { width: 14, height: 14, borderRadius: 7, backgroundColor: colors.primary, borderWidth: 2.5, borderColor: colors.white },
  stop: { width: 22, height: 22, borderRadius: 6, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: colors.white },
  stopDot: { width: 7, height: 7, borderRadius: 2, backgroundColor: colors.white },
});
