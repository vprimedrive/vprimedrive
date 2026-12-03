import { colors } from "@waka/core";
import { useEffect, useMemo, useRef } from "react";
import { StyleSheet } from "react-native";
import { WebView } from "react-native-webview";

// react-native-webview's class typings don't line up with React 19 JSX types yet.
const WV = WebView as unknown as React.ComponentType<any>;
import type { AppMapProps } from "@/components/app-map";
import { buildMapHtml } from "@/components/osm-map-html";
import { SUPABASE_URL } from "@/lib/config";

// Tiles come through our own `tiles` edge function (Geoapify, falling back to OpenStreetMap), so no key lives in the app.
const TILE_URL = `${SUPABASE_URL}/functions/v1/tiles/{z}/{x}/{y}.png`;

/** Key-free live map (Leaflet + Geoapify/OpenStreetMap tiles) for builds without a Google Maps key. */
export function OsmMap({ pins, route, style, center, fitKey, follow, trail, bottomInset }: AppMapProps) {
  const ref = useRef<any>(null);
  const c = center ?? pins[0] ?? { lat: 6.4281, lng: 3.4216 };
  const html = useMemo(() => buildMapHtml({ lat: c.lat, lng: c.lng, tileUrl: TILE_URL, dark: colors.dark, primary: colors.primary }), []); // eslint-disable-line react-hooks/exhaustive-deps
  const key = fitKey ?? `${pins.map((p) => p.kind).join()}-${route?.length ?? 0}`;
  const payload = JSON.stringify({ pins, route: route ?? [], trail: trail ?? [], fit: key, center: center ?? null, follow: follow ?? null, bottomInset: bottomInset ?? 300 });
  useEffect(() => { ref.current?.injectJavaScript(`window.wakaUpdate && window.wakaUpdate(${payload}); true;`); }, [payload]);
  return (
    <WV ref={ref} style={[StyleSheet.absoluteFill, style]} originWhitelist={["*"]} source={{ html, baseUrl: "https://waka-app-psi.vercel.app/" }} scrollEnabled={false}
      onLoadEnd={() => ref.current?.injectJavaScript(`window.wakaUpdate && window.wakaUpdate(${payload}); true;`)}
      setSupportMultipleWindows={false} javaScriptEnabled domStorageEnabled />
  );
}

