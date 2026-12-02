import { decodePolyline, haversineM, searchDemoPlaces, syntheticRoute, type LatLng, type Place } from "@waka/core";
import { invoke } from "./supabase";

/**
 * Places & routing go through the `maps` edge function: Google when a key is
 * configured on the server, otherwise free OpenStreetMap search + OSRM road routing.
 * If the service is unreachable we fall back to built-in places and straight-line
 * routes (labelled "simulated"), and try the server again a minute later.
 */
let downUntil = 0;
const PHOTON = "https://photon.komoot.io";

/** OpenStreetMap search straight from the device (Photon allows search-as-you-type from apps). */
async function photonSearch(query: string, near?: LatLng): Promise<Place[]> {
  const u = `${PHOTON}/api/?q=${encodeURIComponent(query.slice(0, 120))}&limit=8&lang=en&bbox=2.6,4.2,14.7,13.9${near ? `&lat=${near.lat}&lon=${near.lng}` : ""}`;
  const res = await fetch(u, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`search ${res.status}`);
  const data = await res.json();
  const seen = new Set<string>();
  return (data.features ?? []).map((f: any) => {
    const p = f.properties ?? {};
    const name = p.name || [p.housenumber, p.street].filter(Boolean).join(" ") || p.city || "Unnamed place";
    const street = p.name && p.street ? [p.housenumber, p.street].filter(Boolean).join(" ") : null;
    const address = [street, p.district ?? p.locality, p.city ?? p.county, p.state].filter((x: string | null, i: number, a: (string | null)[]) => x && a.indexOf(x) === i && x !== name).join(", ") || "Nigeria";
    return { id: `osm-${p.osm_type ?? "x"}${p.osm_id ?? Math.random()}`, name, address, lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0] } as Place;
  }).filter((r: Place) => { const k = `${r.name}|${r.address}`; if (seen.has(k)) return false; seen.add(k); return true; });
}
async function photonReverse(p: LatLng): Promise<string | null> {
  const res = await fetch(`${PHOTON}/reverse?lat=${p.lat}&lon=${p.lng}&lang=en&limit=1`, { headers: { Accept: "application/json" } });
  if (!res.ok) return null;
  const f = (await res.json()).features?.[0]?.properties;
  if (!f) return null;
  return [f.name, [f.housenumber, f.street].filter(Boolean).join(" "), f.district ?? f.locality, f.city ?? f.county].filter(Boolean).join(", ") || null;
}
let provider: "google" | "geoapify" | "openstreetmap" | "demo" = "demo";
export const mapsMode = () => provider;
const up = () => Date.now() > downUntil;
const down = () => { downUntil = Date.now() + 60_000; provider = "demo"; };

export async function searchPlaces(query: string, near?: LatLng): Promise<{ results: Place[]; simulated: boolean }> {
  if (up() && query.trim().length >= 2) {
    try {
      const r = await invoke<{ results: Place[]; provider: typeof provider; unavailable?: boolean }>("maps", { action: "search", query, lat: near?.lat, lng: near?.lng });
      provider = r.provider ?? "google";
      if (r.results.length) return { results: r.results, simulated: false };
      if (r.unavailable) {
        const direct = await photonSearch(query, near).catch(() => null);
        if (direct?.length) return { results: direct, simulated: false };
        if (!direct) return { results: searchDemoPlaces(query, near), simulated: true };
      }
      return { results: searchDemoPlaces(query, near), simulated: false };
    } catch { down(); }
  }
  return { results: searchDemoPlaces(query, near), simulated: query.trim().length >= 2 };
}

export interface RouteInfo { distanceM: number; durationS: number; path: LatLng[]; polyline?: string; simulated: boolean }

export async function getRoute(from: LatLng, to: LatLng): Promise<RouteInfo> {
  if (up()) {
    try {
      const r = await invoke<{ distance_m: number; duration_s: number; polyline: string; provider: typeof provider }>("maps", { action: "route", from, to });
      provider = r.provider ?? "google";
      return { distanceM: r.distance_m, durationS: r.duration_s, path: decodePolyline(r.polyline), polyline: r.polyline, simulated: false };
    } catch { down(); }
  }
  const path = syntheticRoute(from, to);
  const distanceM = Math.round(haversineM(from, to) * 1.3);
  return { distanceM, durationS: Math.round(distanceM / 6.94), path, simulated: true };
}

export async function reverseGeocode(p: LatLng): Promise<string> {
  if (up()) {
    try {
      const r = await invoke<{ address: string | null; provider: typeof provider }>("maps", { action: "reverse", lat: p.lat, lng: p.lng });
      provider = r.provider ?? "google";
      if (r.address) return r.address;
      const direct = await photonReverse(p).catch(() => null);
      if (direct) return direct;
    } catch { down(); }
  }
  const nearest = searchDemoPlaces("", p, 1)[0];
  return nearest && haversineM(p, nearest) < 600 ? `Near ${nearest.name}, ${nearest.address}` : `Pinned location (${p.lat.toFixed(4)}, ${p.lng.toFixed(4)})`;
}
