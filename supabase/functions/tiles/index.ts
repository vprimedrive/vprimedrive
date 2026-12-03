// Map tile proxy for the app's key-free map (Android builds without a Google Maps key).
// GET /functions/v1/tiles/{z}/{x}/{y}.png  -> PNG tile, cached for a week.
//
// The phone's WebView map can't always load third-party tiles directly (some hosts refuse requests
// without a proper Referer/User-Agent, or now need a key). Serving them from here keeps any key on
// the server and lets us fall back across providers:
//   1. Geoapify "osm-bright" tiles when GEOAPIFY_API_KEY is set (free tier, no card)
//   2. OpenStreetMap standard tiles
// (CARTO's free basemap now answers keyless requests with a small "API key required" image, so it's not used.)
// GET /functions/v1/tiles/debug?z=..&x=..&y=.. reports what each provider answered (no tile body).
const GEOAPIFY = Deno.env.get("GEOAPIFY_API_KEY");
const HEADERS = { "User-Agent": "WAKA-ride-app/1.0 (+https://waka-app-psi.vercel.app)", Referer: "https://waka-app-psi.vercel.app/" };
const CORS = { "Access-Control-Allow-Origin": "*" };

function sources(z: number, x: number, y: number) {
  return [
    ...(GEOAPIFY ? [["geoapify", `https://maps.geoapify.com/v1/tile/osm-bright/${z}/${x}/${y}.png?apiKey=${GEOAPIFY}`]] : []),
    ["osm", `https://tile.openstreetmap.org/${z}/${x}/${y}.png`],
  ] as [string, string][];
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: { ...CORS, "Access-Control-Allow-Methods": "GET" } });
  const url = new URL(req.url);
  const parts = url.pathname.split("/").filter(Boolean);
  const i = parts.indexOf("tiles");
  const rest = parts.slice(i + 1);

  if (rest[0] === "debug") {
    const [z, x, y] = ["z", "x", "y"].map((k) => Number(url.searchParams.get(k) ?? { z: 14, x: 8347, y: 7898 }[k]));
    const out: Record<string, unknown> = {};
    for (const [name, u] of sources(z, x, y)) {
      try {
        const r = await fetch(u, { headers: HEADERS });
        const buf = new Uint8Array(await r.arrayBuffer());
        out[name] = { status: r.status, type: r.headers.get("content-type"), bytes: buf.length, text: r.headers.get("content-type")?.includes("image") ? undefined : new TextDecoder().decode(buf.slice(0, 200)) };
      } catch (e) { out[name] = { error: (e as Error).message }; }
    }
    return new Response(JSON.stringify(out, null, 2), { headers: { ...CORS, "Content-Type": "application/json" } });
  }

  const [z, x, yRaw] = rest;
  const zi = Number(z), xi = Number(x), yi = Number(String(yRaw ?? "").replace(/\.png$/, ""));
  const max = 2 ** zi;
  if (![zi, xi, yi].every(Number.isInteger) || zi < 0 || zi > 19 || xi < 0 || yi < 0 || xi >= max || yi >= max) {
    return new Response("bad tile", { status: 400, headers: CORS });
  }
  for (const [name, u] of sources(zi, xi, yi)) {
    try {
      const r = await fetch(u, { headers: HEADERS });
      if (r.ok && (r.headers.get("content-type") ?? "").startsWith("image")) {
        return new Response(r.body, { headers: { ...CORS, "Content-Type": r.headers.get("content-type")!, "Cache-Control": "public, max-age=604800, immutable", "X-Tile-Source": name } });
      }
      await r.body?.cancel();
    } catch { /* try the next provider */ }
  }
  return new Response("tile unavailable", { status: 502, headers: CORS });
});
