// Maps proxy: place search, road routes and reverse geocoding.
// POST { action: "search", query, lat?, lng? } | { action: "route", from, to } | { action: "reverse", lat, lng }
//
// Providers, tried in order (each falls through to the next if it isn't configured or refuses):
//  - Google (Places, Routes with live traffic, Geocoding) when GOOGLE_MAPS_API_KEY is set (needs active billing).
//  - Geoapify (free tier: 3,000 requests/day, no card) when GEOAPIFY_API_KEY is set.
//  - Otherwise free open data: Photon (OpenStreetMap search/reverse) and OSRM (road routing).
//    OSRM gives free-flow driving times, so durations are multiplied by MAPS_DURATION_FACTOR
//    (default 1.5) to approximate Nigerian city traffic. The fare is still set by the GPS meter.
// Override the open-data hosts with PHOTON_URL / OSRM_URL (e.g. self-hosted) for heavy production use.
import { corsHeaders, errorResponse, json } from "../_shared/http.ts";
import { userClient } from "../_shared/clients.ts";

const KEY = Deno.env.get("GOOGLE_MAPS_API_KEY");
const GEOAPIFY = Deno.env.get("GEOAPIFY_API_KEY");
const PHOTON = (Deno.env.get("PHOTON_URL") ?? "https://photon.komoot.io").replace(/\/$/, "");
const OSRM = (Deno.env.get("OSRM_URL") ?? "https://router.project-osrm.org").replace(/\/$/, "");
const FACTOR = Number(Deno.env.get("MAPS_DURATION_FACTOR") ?? "1.5") || 1.5;
const UA = { "User-Agent": "WAKA-ride-app/1.0 (maps proxy)" };
const NIGERIA_BBOX = "2.6,4.2,14.7,13.9"; // minLon,minLat,maxLon,maxLat

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const { data: auth } = await userClient(req).auth.getUser();
  if (!auth?.user) return errorResponse("Sign in required", 401);
  try {
    const body = await req.json();
    const action = body.action as "search" | "route" | "reverse";
    if (!["search", "route", "reverse"].includes(action)) return errorResponse("Unknown action");
    // Fall through providers so booking never breaks (billing off, quota, outage).
    const chain: [string, Provider][] = [];
    if (KEY) chain.push(["google", google]);
    if (GEOAPIFY) chain.push(["geoapify", geoapify]);
    for (const [name, p] of chain) {
      try {
        const r = await p[action](body);
        if (action === "search" && !(r as { results: unknown[] }).results.length) continue; // try the next provider
        return json({ ...r, provider: name });
      } catch (e) {
        if ((e as { status?: number }).status === 404 && action === "route") throw e;
        console.warn(`${name} maps failed, trying next provider:`, (e as Error).message);
      }
    }
    return json({ ...(await open[action](body)), provider: "openstreetmap" });
  } catch (e) {
    const status = (e as { status?: number }).status ?? 502;
    return errorResponse((e as Error).message, status);
  }
});

const fail = (message: string, status = 502) => Object.assign(new Error(message), { status });

type Provider = Record<"search" | "route" | "reverse", (body: any) => Promise<Record<string, unknown>>>;

// ------------------------------------------------------------------ Google
const google: Provider = {
  async search(body: any) {
    const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Goog-Api-Key": KEY!,
        "X-Goog-FieldMask": "places.id,places.displayName,places.formattedAddress,places.location" },
      body: JSON.stringify({
        textQuery: String(body.query ?? "").slice(0, 120), regionCode: "NG", languageCode: "en", maxResultCount: 8,
        ...(body.lat != null ? { locationBias: { circle: { center: { latitude: body.lat, longitude: body.lng }, radius: 30000 } } } : {}),
      }),
    });
    const data = await res.json();
    if (!res.ok) throw fail(data.error?.message ?? "Place search failed");
    return { results: (data.places ?? []).map((p: any) => ({
      id: p.id, name: p.displayName?.text, address: p.formattedAddress, lat: p.location.latitude, lng: p.location.longitude })) };
  },
  async route(body: any) {
    const res = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Goog-Api-Key": KEY!,
        "X-Goog-FieldMask": "routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline" },
      body: JSON.stringify({
        origin: { location: { latLng: { latitude: body.from.lat, longitude: body.from.lng } } },
        destination: { location: { latLng: { latitude: body.to.lat, longitude: body.to.lng } } },
        travelMode: "DRIVE", routingPreference: "TRAFFIC_AWARE",
      }),
    });
    const data = await res.json();
    if (!res.ok) throw fail(data.error?.message ?? "Route failed");
    const r = data.routes?.[0];
    if (!r) throw fail("No route found", 404);
    return { distance_m: r.distanceMeters, duration_s: parseInt(String(r.duration).replace("s", ""), 10), polyline: r.polyline.encodedPolyline };
  },
  async reverse(body: any) {
    const res = await fetch(`https://maps.googleapis.com/maps/api/geocode/json?latlng=${Number(body.lat)},${Number(body.lng)}&key=${KEY}`);
    const data = await res.json();
    if (data.status && !["OK", "ZERO_RESULTS"].includes(data.status)) throw fail(data.error_message ?? data.status);
    return { address: data.results?.[0]?.formatted_address ?? null };
  },
};

// ------------------------------------------------------------------ Geoapify (OpenStreetMap-based, free tier)
/** Google encoded-polyline (precision 5) so the app decodes every provider the same way. */
function encodePolyline(points: [number, number][]) {
  let out = "", plat = 0, plng = 0;
  const enc = (v: number) => { v = v < 0 ? ~(v << 1) : v << 1; let s = ""; while (v >= 0x20) { s += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; } return s + String.fromCharCode(v + 63); };
  for (const [lat, lng] of points) {
    const la = Math.round(lat * 1e5), ln = Math.round(lng * 1e5);
    out += enc(la - plat) + enc(ln - plng); plat = la; plng = ln;
  }
  return out;
}
const geoapify: Provider = {
  async search(body: any) {
    const q = String(body.query ?? "").trim().slice(0, 120);
    if (q.length < 2) return { results: [] };
    const u = new URL("https://api.geoapify.com/v1/geocode/autocomplete");
    u.searchParams.set("text", q); u.searchParams.set("filter", "countrycode:ng"); u.searchParams.set("limit", "8");
    u.searchParams.set("format", "json"); u.searchParams.set("lang", "en"); u.searchParams.set("apiKey", GEOAPIFY!);
    if (body.lat != null && body.lng != null) u.searchParams.set("bias", `proximity:${Number(body.lng)},${Number(body.lat)}`);
    const res = await fetch(u);
    const data = await res.json();
    if (!res.ok) throw fail(data.message ?? `Geoapify search ${res.status}`);
    return { results: (data.results ?? []).map((r: any) => ({
      id: `geo-${r.place_id}`, name: r.name ?? r.address_line1 ?? r.formatted, address: r.address_line2 ?? r.formatted, lat: r.lat, lng: r.lon })) };
  },
  async route(body: any) {
    const u = new URL("https://api.geoapify.com/v1/routing");
    u.searchParams.set("waypoints", `${Number(body.from.lat)},${Number(body.from.lng)}|${Number(body.to.lat)},${Number(body.to.lng)}`);
    u.searchParams.set("mode", "drive"); u.searchParams.set("traffic", "approximated"); u.searchParams.set("apiKey", GEOAPIFY!);
    const res = await fetch(u);
    const data = await res.json();
    if (!res.ok) throw fail(data.message ?? `Geoapify route ${res.status}`);
    const f = data.features?.[0];
    if (!f) throw fail("No route found", 404);
    const lines: [number, number][][] = f.geometry.type === "MultiLineString" ? f.geometry.coordinates : [f.geometry.coordinates];
    const pts = lines.flat().map(([lng, lat]) => [lat, lng] as [number, number]);
    return { distance_m: Math.round(f.properties.distance), duration_s: Math.round(f.properties.time), polyline: encodePolyline(pts) };
  },
  async reverse(body: any) {
    const res = await fetch(`https://api.geoapify.com/v1/geocode/reverse?lat=${Number(body.lat)}&lon=${Number(body.lng)}&format=json&lang=en&apiKey=${GEOAPIFY}`);
    const data = await res.json();
    if (!res.ok) throw fail(data.message ?? `Geoapify reverse ${res.status}`);
    return { address: data.results?.[0]?.formatted ?? null };
  },
};

// ------------------------------------------------------------------ OpenStreetMap (free)
function label(p: any) {
  const name = p.name ?? [p.housenumber, p.street].filter(Boolean).join(" ") ?? p.city;
  const street = p.name && p.street ? [p.housenumber, p.street].filter(Boolean).join(" ") : null;
  const parts = [street, p.district ?? p.locality, p.city ?? p.county, p.state].filter((x, i, a) => x && a.indexOf(x) === i && x !== name);
  return { name: name || p.city || p.state || "Unnamed place", address: parts.join(", ") || p.country || "Nigeria" };
}

const open: Provider = {
  async search(body: any) {
    const q = String(body.query ?? "").trim().slice(0, 120);
    if (q.length < 2) return { results: [] };
    const url = new URL(`${PHOTON}/api/`);
    url.searchParams.set("q", q);
    url.searchParams.set("limit", "8");
    url.searchParams.set("lang", "en");
    url.searchParams.set("bbox", NIGERIA_BBOX);
    if (body.lat != null && body.lng != null) {
      url.searchParams.set("lat", String(Number(body.lat)));
      url.searchParams.set("lon", String(Number(body.lng)));
    }
    const res = await fetch(url, { headers: { Accept: "application/json" } });
    // Keep routing usable even if search is refused: the app then shows its built-in popular places.
    if (!res.ok) return { results: [], unavailable: true, upstream_status: res.status };
    const data = await res.json();
    const seen = new Set<string>();
    const results = (data.features ?? []).map((f: any) => {
      const l = label(f.properties ?? {});
      return { id: `osm-${f.properties?.osm_type ?? "x"}${f.properties?.osm_id ?? Math.random()}`, ...l, lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0] };
    }).filter((r: any) => {
      const k = `${r.name}|${r.address}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    return { results };
  },
  async route(body: any) {
    const c = (p: any) => `${Number(p.lng)},${Number(p.lat)}`;
    const res = await fetch(`${OSRM}/route/v1/driving/${c(body.from)};${c(body.to)}?overview=full&geometries=polyline&alternatives=false&steps=false`, { headers: UA });
    const data = await res.json().catch(() => ({}));
    const r = data.routes?.[0];
    if (!res.ok || !r) throw fail(data.message ?? "No route found", res.status === 400 ? 404 : 502);
    return { distance_m: Math.round(r.distance), duration_s: Math.round(r.duration * FACTOR), polyline: r.geometry, free_flow_duration_s: Math.round(r.duration) };
  },
  async reverse(body: any) {
    const res = await fetch(`${PHOTON}/reverse?lat=${Number(body.lat)}&lon=${Number(body.lng)}&lang=en&limit=1`, { headers: { Accept: "application/json" } });
    if (!res.ok) return { address: null };
    const data = await res.json();
    const p = data.features?.[0]?.properties;
    if (!p) return { address: null };
    const l = label(p);
    return { address: [l.name, l.address].filter(Boolean).join(", ") };
  },
};
