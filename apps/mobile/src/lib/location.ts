import * as Location from "expo-location";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { LatLng } from "@vprime/core";
import { DEMO_LOCATION, DEV_TOOLS } from "./config";

const KEY = "vprime.demoLocation";
let demoOverride: boolean | null = null;

/** Demo location mode keeps the experience in Lagos when testing elsewhere. */
export async function usingDemoLocation(): Promise<boolean> {
  if (demoOverride !== null) return demoOverride;
  const stored = await AsyncStorage.getItem(KEY);
  demoOverride = stored !== null ? stored === "1" : process.env.EXPO_PUBLIC_DEMO_LOCATION === "true" && DEV_TOOLS;
  return demoOverride;
}
export async function setDemoLocation(on: boolean) {
  demoOverride = on;
  await AsyncStorage.setItem(KEY, on ? "1" : "0");
}

export type LocationResult = { coords: LatLng; source: "gps" | "demo"; accuracy?: number | null; denied?: boolean };

export async function getCurrentLocation(): Promise<LocationResult> {
  if (await usingDemoLocation()) return { coords: DEMO_LOCATION, source: "demo" };
  const perm = await Location.requestForegroundPermissionsAsync();
  if (perm.status !== "granted") return { coords: DEMO_LOCATION, source: "demo", denied: true };
  const last = await Location.getLastKnownPositionAsync({ maxAge: 60_000 });
  const pos = last ?? (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }));
  return { coords: { lat: pos.coords.latitude, lng: pos.coords.longitude }, source: "gps", accuracy: pos.coords.accuracy };
}

export async function ensureLocationPermission(): Promise<boolean> {
  if (await usingDemoLocation()) return true;
  const perm = await Location.requestForegroundPermissionsAsync();
  return perm.status === "granted";
}
