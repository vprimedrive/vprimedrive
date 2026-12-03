import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import { Platform } from "react-native";
import { PUSH_OK_KEY, showOnce } from "./notifications";
import { rpc, supabase } from "./supabase";
import { simulator } from "./simulator";

/**
 * Background driver tracking. Keeps publishing the driver's position (and
 * the trip's GPS fixes for the fare meter) when the app is minimised or the
 * screen is off, using an Android foreground service / iOS background mode.
 *
 * Needs a development or production build (not Expo Go) and "Allow all the
 * time" / "Always" location permission. When unavailable, the caller falls
 * back to foreground tracking.
 */
export const TASK = "waka-driver-location";
const STATE_KEY = "waka.tracking";
const QUEUE_KEY = "waka.tracking.queue";
const SINCE_KEY = "waka.tracking.notified_since";
let lastPoll = 0;

/**
 * While the driver is online the background service is already running, so it also checks for
 * new ride requests and messages and shows them as phone notifications. This works without
 * Firebase push; with push configured, showOnce() keeps them from appearing twice.
 */
async function pollNotifications() {
  if (Date.now() - lastPoll < 8000) return;
  lastPoll = Date.now();
  if ((await AsyncStorage.getItem(PUSH_OK_KEY)) === "1") return; // real push is delivering these
  const since = (await AsyncStorage.getItem(SINCE_KEY)) ?? new Date(Date.now() - 60_000).toISOString();
  const { data } = await supabase.from("notifications").select("id,type,title,body,data,created_at")
    .is("read_at", null).gt("created_at", since).order("created_at").limit(5);
  if (!data?.length) return;
  for (const n of data) await showOnce(n as any);
  await AsyncStorage.setItem(SINCE_KEY, data[data.length - 1].created_at);
}

/** online.pickup: driving to a passenger, so positions are shared more often. */
export type TrackingMode = { mode: "online"; pickup?: boolean } | { mode: "trip"; tripId: string };

TaskManager.defineTask<{ locations: Location.LocationObject[] }>(TASK, async ({ data, error }) => {
  if (error || !data?.locations?.length) return;
  try {
    const raw = await AsyncStorage.getItem(STATE_KEY);
    if (!raw) return;
    const state = JSON.parse(raw) as TrackingMode;
    const fixes = data.locations.map((l) => ({
      lat: l.coords.latitude, lng: l.coords.longitude, t: l.timestamp, speed: l.coords.speed, accuracy: l.coords.accuracy, heading: l.coords.heading,
    }));
    if (state.mode === "trip") {
      if (simulator.isRunningFor(state.tripId)) return; // developer simulator is driving this trip
      // Queue first so nothing is lost if the network drops; flush everything queued.
      const queued = JSON.parse((await AsyncStorage.getItem(QUEUE_KEY)) ?? "[]");
      const batch = [...queued, ...fixes].slice(-300);
      try {
        await rpc("ingest_trip_locations", { p_trip_id: state.tripId, p_points: batch });
        await AsyncStorage.removeItem(QUEUE_KEY);
      } catch (e) {
        if (/not in progress/i.test((e as Error).message)) await AsyncStorage.removeItem(QUEUE_KEY);
        else await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(batch));
      }
    } else {
      const last = fixes[fixes.length - 1];
      await rpc("update_driver_location", { p_lat: last.lat, p_lng: last.lng, p_heading: last.heading, p_speed: last.speed, p_accuracy: last.accuracy });
    }
    await pollNotifications().catch(() => {});
  } catch {
    // Never throw from a background task.
  }
});

let current: string | null = null;

/** Idempotently make background tracking match the desired mode. Returns false if unavailable. */
export async function syncBackgroundTracking(desired: TrackingMode | null): Promise<boolean> {
  const key = desired ? (desired.mode === "trip" ? `trip:${desired.tripId}` : desired.pickup ? "pickup" : "online") : null;
  try {
    const running = await Location.hasStartedLocationUpdatesAsync(TASK).catch(() => false);
    if (!desired) {
      await AsyncStorage.removeItem(STATE_KEY);
      if (running) await Location.stopLocationUpdatesAsync(TASK);
      current = null;
      return true;
    }
    if (Platform.OS === "web" || !(await TaskManager.isAvailableAsync())) return false;
    const fg = await Location.requestForegroundPermissionsAsync();
    if (fg.status !== "granted") return false;
    const bg = await Location.requestBackgroundPermissionsAsync();
    if (bg.status !== "granted") return false;
    await AsyncStorage.setItem(STATE_KEY, JSON.stringify(desired));
    if (!running) await AsyncStorage.setItem(SINCE_KEY, new Date().toISOString());
    if (running && current === key) return true;
    if (running) await Location.stopLocationUpdatesAsync(TASK);
    const trip = desired.mode === "trip";
    const fast = trip || (desired.mode === "online" && desired.pickup);
    await Location.startLocationUpdatesAsync(TASK, {
      accuracy: fast ? Location.Accuracy.BestForNavigation : Location.Accuracy.Balanced,
      timeInterval: trip ? 2000 : fast ? 3000 : 10000,
      distanceInterval: fast ? 0 : 20,
      deferredUpdatesInterval: trip ? 3000 : fast ? 3000 : 10000,
      pausesUpdatesAutomatically: false,
      activityType: Location.ActivityType.AutomotiveNavigation,
      showsBackgroundLocationIndicator: true,
      foregroundService: {
        notificationTitle: trip ? "WAKA trip in progress" : "WAKA: you're online",
        notificationBody: trip ? "Sharing location for the fare meter and your passenger." : "Receiving ride requests nearby. Go offline to stop.",
        notificationColor: "#06CF9C",
        killServiceOnDestroy: false,
      },
    });
    current = key;
    return true;
  } catch {
    return false; // e.g. Expo Go, which can't run background location
  }
}
