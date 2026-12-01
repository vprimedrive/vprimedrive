import { describe, expect, it } from "vitest";
import { DEFAULT_FARE_CONFIG, computeFareBreakdown, newMeter, meterStep, offsetPoint, runMeter, type GpsPoint } from "../src";

const cfg = DEFAULT_FARE_CONFIG; // threshold 1.4 m/s, grace 90 s
const START = { lat: 6.4281, lng: 3.4216 }; // Victoria Island, Lagos
const T0 = 1_700_000_000_000;

/** Build a trace: segments of [seconds, speedMps], one fix per `step` seconds. */
function trace(segments: Array<[number, number]>, step = 2): GpsPoint[] {
  const pts: GpsPoint[] = [{ ...START, t: T0, speed: 0, accuracy: 5 }];
  let pos = START;
  let t = T0;
  for (const [seconds, speed] of segments) {
    for (let i = 0; i < seconds / step; i++) {
      t += step * 1000;
      pos = offsetPoint(pos, 45, speed * step);
      pts.push({ ...pos, t, speed, accuracy: 5 });
    }
  }
  return pts;
}

describe("movement meter", () => {
  it("counts all time while moving", () => {
    const m = runMeter(trace([[600, 10]]), cfg);
    expect(m.activeMs).toBe(600_000);
    expect(computeFareBreakdown({ activeMs: m.activeMs }, cfg).totalKobo).toBe(300000);
    expect(m.distanceM).toBeGreaterThan(5990);
    expect(m.distanceM).toBeLessThan(6010);
  });

  it("keeps running through a short traffic-light stop", () => {
    const m = runMeter(trace([[60, 10], [40, 0], [60, 10]]), cfg);
    expect(m.activeMs).toBe(160_000);
    expect(m.stationaryMs).toBe(0);
  });

  it("pauses after the grace period and resumes on movement", () => {
    const m = runMeter(trace([[60, 10], [300, 0], [60, 10]]), cfg);
    // 60 + 90 (grace) + 60
    expect(m.activeMs).toBe(210_000);
    expect(m.stationaryMs).toBe(210_000);
    expect(m.state).toBe("moving");
  });

  it("reports paused state while stopped beyond grace", () => {
    const m = runMeter(trace([[20, 10], [120, 0]]), cfg);
    expect(m.state).toBe("paused");
    expect(m.activeMs).toBe(20_000 + 90_000);
  });

  it("grace resets after each movement so repeated short stops never pause", () => {
    const m = runMeter(trace([[30, 8], [60, 0], [30, 8], [60, 0], [30, 8], [60, 0], [30, 8]]), cfg);
    expect(m.activeMs).toBe(300_000);
  });

  it("rejects duplicate / out-of-order timestamps", () => {
    const m = newMeter();
    const p = { ...START, t: T0, speed: 10, accuracy: 5 };
    expect(meterStep(m, p, cfg, T0).accepted).toBe(true);
    expect(meterStep(m, { ...p }, cfg, T0).rejection).toBe("non_monotonic");
    expect(meterStep(m, { ...p, t: T0 - 1000 }, cfg, T0).rejection).toBe("non_monotonic");
    expect(m.activeMs).toBe(0);
  });

  it("rejects poor-accuracy fixes", () => {
    const m = newMeter();
    meterStep(m, { ...START, t: T0, accuracy: 5 }, cfg, T0);
    const r = meterStep(m, { ...offsetPoint(START, 0, 20), t: T0 + 2000, speed: 10, accuracy: 200 }, cfg, T0 + 2000);
    expect(r.rejection).toBe("low_accuracy");
  });

  it("rejects and flags impossible jumps (spoofing)", () => {
    const m = newMeter();
    meterStep(m, { ...START, t: T0, accuracy: 5 }, cfg, T0);
    const far = offsetPoint(START, 90, 5000); // 5 km in 2 s
    const r = meterStep(m, { ...far, t: T0 + 2000, speed: 10, accuracy: 5 }, cfg, T0 + 2000);
    expect(r.rejection).toBe("impossible_jump");
    expect(m.flags).toContain("impossible_jump");
    expect(m.activeMs).toBe(0);
  });

  it("rejects and flags timestamps from the future", () => {
    const m = newMeter();
    const r = meterStep(m, { ...START, t: T0 + 3_600_000, accuracy: 5 }, cfg, T0);
    expect(r.rejection).toBe("future_timestamp");
    expect(m.flags).toContain("future_timestamp");
  });

  it("does not trust a reported speed when the position is not changing", () => {
    const pts: GpsPoint[] = [];
    for (let i = 0; i <= 10; i++) pts.push({ ...START, t: T0 + i * 10_000, speed: 15, accuracy: 5 });
    const m = runMeter(pts, cfg);
    // treated as stopped: only grace counts
    expect(m.activeMs).toBe(90_000);
    expect(m.flags).toContain("speed_mismatch");
  });

  it("across a long GPS gap only counts time when displacement proves movement", () => {
    const m = newMeter();
    meterStep(m, { ...START, t: T0, accuracy: 5 }, cfg, Infinity);
    // 120 s gap, moved 1.2 km → 10 m/s, counts
    const p1 = offsetPoint(START, 0, 1200);
    meterStep(m, { ...p1, t: T0 + 120_000, speed: 0, accuracy: 5 }, cfg, Infinity);
    expect(m.activeMs).toBe(120_000);
    expect(m.flags).toContain("gps_gap");
    // another 120 s gap with no movement but a lying speed → grace only
    meterStep(m, { ...p1, t: T0 + 240_000, speed: 20, accuracy: 5 }, cfg, Infinity);
    expect(m.activeMs).toBe(120_000 + 90_000);
  });
});
