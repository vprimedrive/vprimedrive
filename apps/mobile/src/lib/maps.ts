import { decodePolyline, haversineM, searchDemoPlaces, syntheticRoute, type LatLng, type Place } from "@vprime/core";
import { invoke } from "./supabase";

/**
 * Places & routing go through the `maps` edge function (Google key stays on
 * the server). When it isn't configured we fall back to built-in demo data
 * and mark results as simulated so the UI can label them.
 */
let googleAvailable: boolean | null = null;
export const mapsMode = () => (googleAvailable ? "google" : "demo");

export async function searchPlaces(query: string, near?: LatLng): Promise<{ results: Place[]; simulated: boolean }> {
  if (googleAvailable !== false && query.trim().length >= 2) {
    try {
      const r = await invoke<{ results: Place[] }>("maps", { action: "search", query, lat: near?.lat, lng: near?.lng });
      googleAvailable = true;
      return { results: r.results, simulated: false };
    } catch {
      googleAvailable = false;
    }
  }
  return { results: searchDemoPlaces(query, near), simulated: true };
}

export interface RouteInfo { distanceM: number; durationS: number; path: LatLng[]; polyline?: string; simulated: boolean }

export async function getRoute(from: LatLng, to: LatLng): Promise<RouteInfo> {
  if (googleAvailable !== false) {
    try {
      const r = await invoke<{ distance_m: number; duration_s: number; polyline: string }>("maps", { action: "route", from, to });
      googleAvailable = true;
      return { distanceM: r.distance_m, durationS: r.duration_s, path: decodePolyline(r.polyline), polyline: r.polyline, simulated: false };
    } catch {
      googleAvailable = false;
    }
  }
  const path = syntheticRoute(from, to);
  const distanceM = Math.round(haversineM(from, to) * 1.3);
  return { distanceM, durationS: Math.round(distanceM / 6.94), path, simulated: true };
}

export async function reverseGeocode(p: LatLng): Promise<string> {
  if (googleAvailable !== false) {
    try {
      const r = await invoke<{ address: string | null }>("maps", { action: "reverse", lat: p.lat, lng: p.lng });
      googleAvailable = true;
      if (r.address) return r.address;
    } catch {
      googleAvailable = false;
    }
  }
  const nearest = searchDemoPlaces("", p, 1)[0];
  return nearest && haversineM(p, nearest) < 600 ? `Near ${nearest.name}, ${nearest.address}` : `Pinned location (${p.lat.toFixed(4)}, ${p.lng.toFixed(4)})`;
}
