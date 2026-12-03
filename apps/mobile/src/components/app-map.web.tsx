import { colors } from "@waka/core";
import { createElement, useEffect, useMemo, useRef } from "react";
import { StyleSheet, View } from "react-native";
import type { AppMapProps } from "./app-map";
import { buildMapHtml } from "./osm-map-html";
import { SUPABASE_URL } from "@/lib/config";
export type { MapPin, AppMapProps } from "./app-map";

const TILE_URL = `${SUPABASE_URL}/functions/v1/tiles/{z}/{x}/{y}.png`;

/** Web: the same Leaflet map the Android app uses, in an iframe. */
export function AppMap({ pins, route, style, center, fitKey, follow, trail, bottomInset }: AppMapProps) {
  const frame = useRef<HTMLIFrameElement | null>(null);
  const c = center ?? pins[0] ?? { lat: 6.4281, lng: 3.4216 };
  const html = useMemo(() => buildMapHtml({ lat: c.lat, lng: c.lng, tileUrl: TILE_URL, dark: colors.dark, primary: colors.primary }), []); // eslint-disable-line react-hooks/exhaustive-deps
  const key = fitKey ?? `${pins.map((p) => p.kind).join()}-${route?.length ?? 0}`;
  const payload = { pins, route: route ?? [], trail: trail ?? [], fit: key, center: center ?? null, follow: follow ?? null, bottomInset: bottomInset ?? 300 };
  const json = JSON.stringify(payload);
  const send = () => { try { (frame.current?.contentWindow as any)?.wakaUpdate?.(JSON.parse(json)); } catch { /* not loaded yet */ } };
  useEffect(send, [json]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <View style={[StyleSheet.absoluteFill, style]}>
      {createElement("iframe", { ref: frame, srcDoc: html, onLoad: send, title: "Map", style: { border: 0, width: "100%", height: "100%" } })}
    </View>
  );
}
