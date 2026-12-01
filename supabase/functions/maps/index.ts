// Google Maps proxy so the API key stays on the server.
// POST { action: "search", query, lat?, lng? } | { action: "route", from, to } | { action: "reverse", lat, lng }
// Without GOOGLE_MAPS_API_KEY it returns 503 and the app falls back to its
// built-in demo places and synthetic routes (clearly labelled "Demo map data").
import { corsHeaders, errorResponse, json } from "../_shared/http.ts";
import { userClient } from "../_shared/clients.ts";

const KEY = Deno.env.get("GOOGLE_MAPS_API_KEY");

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const { data: auth } = await userClient(req).auth.getUser();
  if (!auth?.user) return errorResponse("Sign in required", 401);
  if (!KEY) return errorResponse("Maps not configured", 503);
  try {
    const body = await req.json();
    if (body.action === "search") {
      const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Goog-Api-Key": KEY,
          "X-Goog-FieldMask": "places.id,places.displayName,places.formattedAddress,places.location" },
        body: JSON.stringify({
          textQuery: String(body.query ?? "").slice(0, 120), regionCode: "NG", languageCode: "en", maxResultCount: 8,
          ...(body.lat != null ? { locationBias: { circle: { center: { latitude: body.lat, longitude: body.lng }, radius: 30000 } } } : {}),
        }),
      });
      const data = await res.json();
      return json({ results: (data.places ?? []).map((p: any) => ({
        id: p.id, name: p.displayName?.text, address: p.formattedAddress, lat: p.location.latitude, lng: p.location.longitude })) });
    }
    if (body.action === "route") {
      const res = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Goog-Api-Key": KEY,
          "X-Goog-FieldMask": "routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline" },
        body: JSON.stringify({
          origin: { location: { latLng: { latitude: body.from.lat, longitude: body.from.lng } } },
          destination: { location: { latLng: { latitude: body.to.lat, longitude: body.to.lng } } },
          travelMode: "DRIVE", routingPreference: "TRAFFIC_AWARE",
        }),
      });
      const data = await res.json();
      const r = data.routes?.[0];
      if (!r) return errorResponse("No route found", 404);
      return json({ distance_m: r.distanceMeters, duration_s: parseInt(String(r.duration).replace("s", ""), 10), polyline: r.polyline.encodedPolyline });
    }
    if (body.action === "reverse") {
      const res = await fetch(`https://maps.googleapis.com/maps/api/geocode/json?latlng=${body.lat},${body.lng}&key=${KEY}`);
      const data = await res.json();
      return json({ address: data.results?.[0]?.formatted_address ?? null });
    }
    return errorResponse("Unknown action");
  } catch (e) {
    return errorResponse((e as Error).message, 500);
  }
});
