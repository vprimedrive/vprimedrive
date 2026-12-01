import * as Location from "expo-location";
import { useEffect, useRef, useState } from "react";
import { DEMO_LOCATION } from "@/lib/config";
import { usingDemoLocation } from "@/lib/location";
import { rpc } from "@/lib/supabase";
import { simulator } from "@/lib/simulator";

/**
 * Driver-side location publishing.
 *  - Online, no trip: heartbeat position every ~8 s (discoverability).
 *  - Trip in progress: stream GPS fixes in batches every ~3 s to the fare
 *    meter (skipped while the developer simulator is driving this trip).
 * Location tracking stops entirely when offline.
 */
export function useDriverTracking({ online, tripId, tripStatus }: { online: boolean; tripId?: string | null; tripStatus?: string | null }) {
  const [lastFix, setLastFix] = useState<{ lat: number; lng: number; accuracy?: number | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const buffer = useRef<Array<Record<string, number | null>>>([]);

  useEffect(() => {
    if (!online) return;
    let sub: Location.LocationSubscription | null = null;
    let heartbeat: ReturnType<typeof setInterval> | null = null;
    let flusher: ReturnType<typeof setInterval> | null = null;
    let cancelled = false;
    const inTrip = tripStatus === "in_progress" && tripId;

    (async () => {
      const demo = await usingDemoLocation();
      if (demo) {
        // Demo location: keep the driver discoverable; trip fixes come from the simulator.
        heartbeat = setInterval(() => { if (!inTrip) rpc("update_driver_location", { p_lat: DEMO_LOCATION.lat + 0.004, p_lng: DEMO_LOCATION.lng + 0.003 }).catch(() => {}); }, 15000);
        return;
      }
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== "granted") { setError("Location permission is required while online."); return; }
      if (cancelled) return;
      sub = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.BestForNavigation, timeInterval: inTrip ? 2000 : 8000, distanceInterval: 0 },
        (pos) => {
          const fix = { lat: pos.coords.latitude, lng: pos.coords.longitude, t: pos.timestamp, speed: pos.coords.speed, accuracy: pos.coords.accuracy, heading: pos.coords.heading };
          setLastFix(fix);
          if (inTrip) buffer.current.push(fix);
        },
      );
      if (inTrip) {
        flusher = setInterval(async () => {
          if (simulator.isRunningFor(tripId!) || buffer.current.length === 0) return;
          const batch = buffer.current.splice(0, buffer.current.length);
          try { await rpc("ingest_trip_locations", { p_trip_id: tripId, p_points: batch }); setError(null); }
          catch (e) { buffer.current.unshift(...batch); setError((e as Error).message); } // keep for retry when offline
        }, 3000);
      } else {
        heartbeat = setInterval(async () => {
          const pos = await Location.getLastKnownPositionAsync();
          if (pos) rpc("update_driver_location", { p_lat: pos.coords.latitude, p_lng: pos.coords.longitude, p_heading: pos.coords.heading, p_speed: pos.coords.speed, p_accuracy: pos.coords.accuracy }).catch(() => {});
        }, 8000);
      }
    })();
    return () => { cancelled = true; sub?.remove(); if (heartbeat) clearInterval(heartbeat); if (flusher) clearInterval(flusher); };
  }, [online, tripId, tripStatus]);

  return { lastFix, error };
}
