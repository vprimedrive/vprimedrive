import { offsetPoint, pointAlongPath, type LatLng } from "./geo";
import type { GpsPoint } from "./meter";

/**
 * GPS simulator used by the developer control panel and the end-to-end
 * script. It produces fixes that go through exactly the same backend
 * validation as a real phone. Never enabled for production users.
 */
export interface SimulatorState {
  path: LatLng[];
  travelledM: number;
  mode: "driving" | "stopped";
  speedMps: number;
  lastTickMs: number | null;
}

export function createSimulator(path: LatLng[], speedMps = 11): SimulatorState {
  return { path, travelledM: 0, mode: "driving", speedMps, lastTickMs: null };
}

/** Advance the simulator to `nowMs` and return the fix at that instant. */
export function simulatorTick(s: SimulatorState, nowMs: number): { point: GpsPoint; done: boolean; heading: number } {
  const dt = s.lastTickMs == null ? 0 : (nowMs - s.lastTickMs) / 1000;
  s.lastTickMs = nowMs;
  if (s.mode === "driving") s.travelledM += s.speedMps * dt;
  const { point, done, heading } = pointAlongPath(s.path, s.travelledM);
  // Small jitter like a real receiver (~1–2 m) so stationary detection is exercised honestly.
  const jitter = s.mode === "stopped" ? offsetPoint(point, Math.random() * 360, Math.random() * 1.5) : point;
  return {
    point: {
      lat: jitter.lat,
      lng: jitter.lng,
      t: nowMs,
      speed: s.mode === "driving" && !done ? s.speedMps : 0,
      accuracy: 5,
    },
    done,
    heading,
  };
}

/** A straight-ish fallback route when no Directions API key is configured. */
export function syntheticRoute(from: LatLng, to: LatLng, segments = 12): LatLng[] {
  const out: LatLng[] = [];
  for (let i = 0; i <= segments; i++) {
    const f = i / segments;
    // gentle dogleg so it looks like a road rather than a ruler line
    const bend = Math.sin(f * Math.PI) * 0.0025;
    out.push({ lat: from.lat + (to.lat - from.lat) * f + bend, lng: from.lng + (to.lng - from.lng) * f - bend });
  }
  return out;
}
