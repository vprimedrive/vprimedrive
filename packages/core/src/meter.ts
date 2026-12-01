import { haversineM } from "./geo";
import type { FareConfig } from "./fare";

/**
 * GPS movement meter. This is the reference implementation of the
 * algorithm in public.meter_step() (supabase/migrations). The backend is
 * authoritative; clients use this only to visualise and to test.
 *
 * For each pair of consecutive accepted fixes (prev → cur), dt = cur.t - prev.t:
 *   moving   → dt counts as active driving time, distance is added.
 *   stopped  → the first `stationaryGraceSeconds` of a continuous stop
 *              still count (traffic lights); beyond that the meter pauses.
 *   gap > maxGpsGapSeconds → only counted if displacement alone proves
 *              movement (we don't trust reported speed across gaps).
 * Fixes are rejected for poor accuracy, non-increasing timestamps,
 * timestamps in the future, and physically impossible jumps.
 */
export interface GpsPoint {
  lat: number;
  lng: number;
  /** epoch milliseconds when the fix was recorded on device */
  t: number;
  /** GPS-reported speed in m/s, if the device provides it */
  speed?: number | null;
  accuracy?: number | null;
}

export type MeterState = "idle" | "moving" | "grace" | "paused";

export type RejectionReason = "low_accuracy" | "non_monotonic" | "future_timestamp" | "impossible_jump";

export interface MeterAccumulator {
  activeMs: number;
  stationaryMs: number;
  stationaryRunMs: number;
  distanceM: number;
  state: MeterState;
  last: GpsPoint | null;
  acceptedPoints: number;
  rejectedPoints: number;
  flags: string[];
  speedMismatches: number;
}

export type MeterConfig = Pick<
  FareConfig,
  "movementSpeedThresholdMps" | "stationaryGraceSeconds" | "maxGpsAccuracyM" | "maxPlausibleSpeedMps" | "maxGpsGapSeconds"
>;

export function newMeter(): MeterAccumulator {
  return {
    activeMs: 0,
    stationaryMs: 0,
    stationaryRunMs: 0,
    distanceM: 0,
    state: "idle",
    last: null,
    acceptedPoints: 0,
    rejectedPoints: 0,
    flags: [],
    speedMismatches: 0,
  };
}

export interface StepResult {
  accepted: boolean;
  rejection?: RejectionReason;
  moving?: boolean;
}

const FUTURE_TOLERANCE_MS = 30_000;
const SPEED_MISMATCH_FLAG_COUNT = 3;

function addFlag(m: MeterAccumulator, flag: string) {
  if (!m.flags.includes(flag)) m.flags.push(flag);
}

export function meterStep(m: MeterAccumulator, p: GpsPoint, cfg: MeterConfig, nowMs: number = Date.now()): StepResult {
  const reject = (reason: RejectionReason): StepResult => {
    m.rejectedPoints++;
    if (reason === "future_timestamp" || reason === "impossible_jump") addFlag(m, reason);
    return { accepted: false, rejection: reason };
  };

  if (p.accuracy != null && p.accuracy > cfg.maxGpsAccuracyM) return reject("low_accuracy");
  if (p.t > nowMs + FUTURE_TOLERANCE_MS) return reject("future_timestamp");

  const prev = m.last;
  if (!prev) {
    m.last = p;
    m.acceptedPoints++;
    m.state = "moving";
    return { accepted: true, moving: false };
  }
  if (p.t <= prev.t) return reject("non_monotonic");

  const dt = p.t - prev.t;
  const d = haversineM(prev, p);
  const segSpeed = d / (dt / 1000);
  if (segSpeed > cfg.maxPlausibleSpeedMps && d > 2 * cfg.maxGpsAccuracyM) return reject("impossible_jump");

  let reported = p.speed != null && p.speed >= 0 ? p.speed : null;
  if (reported != null && reported > cfg.maxPlausibleSpeedMps) {
    addFlag(m, "implausible_reported_speed");
    reported = null;
  }

  let moving: boolean;
  if (dt > cfg.maxGpsGapSeconds * 1000) {
    addFlag(m, "gps_gap");
    moving = segSpeed >= cfg.movementSpeedThresholdMps;
  } else {
    moving = (reported ?? segSpeed) >= cfg.movementSpeedThresholdMps;
    // Device claims motion but position barely changed over a meaningful window.
    if (moving && reported != null && dt >= 5000 && segSpeed < cfg.movementSpeedThresholdMps * 0.25) {
      moving = false;
      m.speedMismatches++;
      if (m.speedMismatches >= SPEED_MISMATCH_FLAG_COUNT) addFlag(m, "speed_mismatch");
    }
  }

  if (moving) {
    m.activeMs += dt;
    m.distanceM += d;
    m.stationaryRunMs = 0;
    m.state = "moving";
  } else {
    const graceMs = cfg.stationaryGraceSeconds * 1000;
    const before = m.stationaryRunMs;
    m.stationaryRunMs += dt;
    const countable = Math.max(0, Math.min(dt, graceMs - before));
    m.activeMs += countable;
    m.stationaryMs += dt - countable;
    m.state = m.stationaryRunMs >= graceMs ? "paused" : "grace";
  }
  m.last = p;
  m.acceptedPoints++;
  return { accepted: true, moving };
}

/** Run the meter over a whole trace (the backend does this when a trip ends). */
export function runMeter(points: GpsPoint[], cfg: MeterConfig, nowMs?: number): MeterAccumulator {
  const m = newMeter();
  for (const p of points) meterStep(m, p, cfg, nowMs ?? Number.MAX_SAFE_INTEGER);
  return m;
}

/**
 * Client-side display smoothing: the server updates the meter whenever the
 * driver's phone uploads fixes (every few seconds). Between updates the UI
 * extrapolates while the meter is running, capped so it never runs far
 * ahead of the authoritative value.
 */
export function extrapolateActiveMs(
  serverActiveMs: number,
  state: MeterState,
  serverUpdatedAtMs: number,
  nowMs: number,
  graceRemainingMs = Infinity,
  capMs = 10_000,
): number {
  if (state !== "moving" && state !== "grace") return serverActiveMs;
  const ahead = Math.max(0, Math.min(nowMs - serverUpdatedAtMs, capMs, state === "grace" ? graceRemainingMs : Infinity));
  return serverActiveMs + ahead;
}
