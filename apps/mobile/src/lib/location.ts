import * as Location from "expo-location";
import { Linking, Platform } from "react-native";
import type { LatLng } from "@waka/core";

/**
 * Real device location only: there is no demo/fake location in the app.
 * If location is off or not allowed, callers get a LocationError and show the user how to turn it on.
 */
export type LocationResult = { coords: LatLng; source: "gps"; accuracy?: number | null };
export class LocationError extends Error {
  constructor(public reason: "denied" | "off" | "unavailable", public canAskAgain = true) {
    super(reason === "off" ? "Location is turned off on this phone. Turn it on to see where you are."
      : reason === "denied" ? "WAKA needs your location to find drivers near you and show your pickup on the map."
      : "We couldn't get your location. Move to an open area and try again.");
  }
}

export async function getCurrentLocation(): Promise<LocationResult> {
  if (Platform.OS !== "web" && !(await Location.hasServicesEnabledAsync().catch(() => true))) throw new LocationError("off");
  const perm = await Location.requestForegroundPermissionsAsync();
  if (perm.status !== "granted") throw new LocationError("denied", perm.canAskAgain);
  const last = await Location.getLastKnownPositionAsync({ maxAge: 30_000, requiredAccuracy: 100 }).catch(() => null);
  try {
    const pos = last ?? (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }));
    return { coords: { lat: pos.coords.latitude, lng: pos.coords.longitude }, source: "gps", accuracy: pos.coords.accuracy };
  } catch {
    throw new LocationError("unavailable");
  }
}

export async function ensureLocationPermission(): Promise<boolean> {
  const perm = await Location.requestForegroundPermissionsAsync();
  return perm.status === "granted";
}

/** Where to send the user to fix location: app settings if they said "don't ask again". */
export function openLocationSettings() {
  if (Platform.OS === "android") Linking.sendIntent("android.settings.LOCATION_SOURCE_SETTINGS").catch(() => Linking.openSettings());
  else Linking.openSettings();
}

/** Kept for older call sites: the app never uses a demo location any more. */
export async function usingDemoLocation(): Promise<boolean> { return false; }
