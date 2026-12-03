import * as Location from "expo-location";
import { useEffect, useState } from "react";
import type { LatLng } from "@waka/core";

/** Live position of this phone (e.g. the passenger waiting for pickup). Real GPS only; null until known or if not allowed. */
export function useMyPosition(enabled: boolean): LatLng | null {
  const [pos, setPos] = useState<LatLng | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let sub: Location.LocationSubscription | null = null;
    let cancelled = false;
    (async () => {
      const perm = await Location.getForegroundPermissionsAsync().catch(() => null);
      if (!perm || perm.status !== "granted" || cancelled) return;
      sub = await Location.watchPositionAsync({ accuracy: Location.Accuracy.High, timeInterval: 4000, distanceInterval: 5 },
        (p) => setPos({ lat: p.coords.latitude, lng: p.coords.longitude })).catch(() => null);
      if (cancelled) sub?.remove();
    })();
    return () => { cancelled = true; sub?.remove(); };
  }, [enabled]);
  return pos;
}
