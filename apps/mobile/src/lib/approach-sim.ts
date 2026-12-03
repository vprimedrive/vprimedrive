import { haversineM, type LatLng } from "@waka/core";
import { getRoute } from "./maps";
import { rpc } from "./supabase";

/**
 * Developer simulation: the demo driver drives along the real road route to the pickup,
 * one position every 2 s, so the passenger can watch the car approach on the map.
 */
type Run = { tripId: string; timer: ReturnType<typeof setInterval> | null; i: number; points: LatLng[] };
let run: Run | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function bearing(a: LatLng, b: LatLng) {
  const r = Math.PI / 180, y = Math.sin((b.lng - a.lng) * r) * Math.cos(b.lat * r);
  const x = Math.cos(a.lat * r) * Math.sin(b.lat * r) - Math.sin(a.lat * r) * Math.cos(b.lat * r) * Math.cos((b.lng - a.lng) * r);
  return (Math.atan2(y, x) / r + 360) % 360;
}
/** Points every `step` metres along the path. */
function densify(path: LatLng[], step: number): LatLng[] {
  const out: LatLng[] = [path[0]];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i], d = haversineM(a, b);
    for (let s = step; s < d; s += step) out.push({ lat: a.lat + ((b.lat - a.lat) * s) / d, lng: a.lng + ((b.lng - a.lng) * s) / d });
    out.push(b);
  }
  return out;
}

export const approachSim = {
  isRunningFor: (tripId: string) => run?.tripId === tripId && Boolean(run.timer),
  progress: () => (run ? Math.round((run.i / Math.max(1, run.points.length - 1)) * 100) : 0),
  subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; },
  async start(tripId: string, driverId: string, from: LatLng, to: LatLng, onArrive: () => void, speedMps = 11) {
    approachSim.stop();
    const r = await getRoute(from, to);
    const points = densify(r.path.length > 1 ? r.path : [from, to], speedMps * 2);
    run = { tripId, timer: null, i: 0, points };
    run.timer = setInterval(async () => {
      if (!run) return;
      const cur = run.points[run.i], next = run.points[Math.min(run.i + 1, run.points.length - 1)];
      try { await rpc("dev_move_demo_driver", { p_driver_id: driverId, p_lat: cur.lat, p_lng: cur.lng, p_heading: bearing(cur, next) }); } catch { /* keep going */ }
      run.i += 1;
      emit();
      if (run.i >= run.points.length) { approachSim.stop(); onArrive(); }
    }, 2000);
    emit();
  },
  stop() { if (run?.timer) clearInterval(run.timer); if (run) run.timer = null; emit(); },
};
