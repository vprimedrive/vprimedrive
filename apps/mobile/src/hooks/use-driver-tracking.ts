import * as Location from "expo-location";
import { useEffect, useRef, useState } from "react";
import { syncBackgroundTracking } from "@/lib/background-location";
import { DEMO_LOCATION } from "@/lib/config";
import { usingDemoLocation } from "@/lib/location";
import { rpc } from "@/lib/supabase";
import { simulator } from "@/lib/simulator";

/**
 * Driver-side location publishing.
 *  - Online, no trip: position heartbeat (discoverability).
 *  - Trip in progress: GPS fixes streamed in batches to the server fare meter.
 * Uses background tracking (app minimised / screen off) when the build and
 * permissions allow it; otherwise falls back to foreground tracking.
 * Stops completely when the driver goes offline.
 */
export function useDriverTracking({ online, tripId, tripStatus }: { online: boolean; tripId?: string | null; tripStatus?: string | null }) {
  const [lastFix, setLastFix] = useState<{ lat: number; lng: number; accuracy?: number | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [background, setBackground] = useState(false);
  const buffer = useRef<Array<Record<string, number | null>>>([]);
  const lastSent = useRef(0);

  useEffect(() => {
    let sub: Location.LocationSubscription | null = null;
    let heartbeat: ReturnType<typeof setInterval> | null = null;
    let flusher: ReturnType<typeof setInterval> | null = null;
    let cancelled = false;
    const inTrip = tripStatus === "in_progress" && tripId;
    const activeTrip = tripId && ["accepted", "arrived", "in_progress"].includes(tripStatus ?? "");

    (async () => {
      const demo = await usingDemoLocation();
      if (!online && !activeTrip) {
        if (!tripId) await syncBackgroundTracking(null); // offline: stop everything
        return;
      }
      if (demo) {
        // Demo location: keep the driver discoverable; trip fixes come from the simulator.
        const beat = () => { if (!inTrip) rpc("update_driver_location", { p_lat: DEMO_LOCATION.lat + 0.004, p_lng: DEMO_LOCATION.lng + 0.003 }).catch(() => {}); };
        beat(); // publish right away so the driver is matchable immediately
        heartbeat = setInterval(beat, 15000);
        return;
      }
      const bg = await syncBackgroundTracking(inTrip ? { mode: "trip", tripId: tripId! } : { mode: "online", pickup: Boolean(activeTrip) });
      if (cancelled) return;
      setBackground(bg);
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== "granted") { setError("Location permission is required while online."); return; }
      // Foreground watch: drives the on-screen position, and the meter too when background isn't available.
      sub = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.BestForNavigation, timeInterval: activeTrip ? 2000 : 8000, distanceInterval: 0 },
        (pos) => {
          const fix = { lat: pos.coords.latitude, lng: pos.coords.longitude, t: pos.timestamp, speed: pos.coords.speed, accuracy: pos.coords.accuracy, heading: pos.coords.heading };
          setLastFix(fix);
          if (inTrip && !bg) buffer.current.push(fix);
          // Driving to the pickup: share the position every ~3 s so the passenger watches the car approach.
          if (activeTrip && !inTrip && Date.now() - lastSent.current > 2800) {
            lastSent.current = Date.now();
            rpc("update_driver_location", { p_lat: fix.lat, p_lng: fix.lng, p_heading: fix.heading, p_speed: fix.speed, p_accuracy: fix.accuracy }).catch(() => {});
          }
        },
      );
      if (bg) return;
      if (inTrip) {
        flusher = setInterval(async () => {
          if (simulator.isRunningFor(tripId!) || buffer.current.length === 0) return;
          const batch = buffer.current.splice(0, buffer.current.length);
          try { await rpc("ingest_trip_locations", { p_trip_id: tripId, p_points: batch }); setError(null); }
          catch (e) { buffer.current.unshift(...batch); setError((e as Error).message); } // retried when back online
        }, 3000);
      } else {
        const beat = async () => {
          const pos = await Location.getLastKnownPositionAsync();
          if (pos) rpc("update_driver_location", { p_lat: pos.coords.latitude, p_lng: pos.coords.longitude, p_heading: pos.coords.heading, p_speed: pos.coords.speed, p_accuracy: pos.coords.accuracy }).catch(() => {});
        };
        beat();
        heartbeat = setInterval(beat, 8000);
      }
    })();
    return () => { cancelled = true; sub?.remove(); if (heartbeat) clearInterval(heartbeat); if (flusher) clearInterval(flusher); };
  }, [online, tripId, tripStatus]);

  return { lastFix, error, background };
}
