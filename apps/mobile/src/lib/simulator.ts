import { createSimulator, simulatorTick, type LatLng, type SimulatorState } from "@vprime/core";
import { rpc } from "./supabase";

/**
 * Developer GPS simulator. Generates fixes along the route at a chosen speed
 * and submits them through the SAME backend validation as a real phone
 * (source = "simulator"). Server refuses this unless simulation is enabled.
 *
 * - As the driver of your own trip: calls ingest_trip_locations.
 * - As a passenger testing alone: acts for the demo driver via dev_driver_act.
 */
type Listener = () => void;
interface Run {
  tripId: string;
  actAsDriverId: string | null;
  sim: SimulatorState;
  timer: ReturnType<typeof setInterval> | null;
  buffer: Array<Record<string, number>>;
  lastError: string | null;
  sent: number;
}

let run: Run | null = null;
const listeners = new Set<Listener>();
const emit = () => listeners.forEach((l) => l());

export const simulator = {
  subscribe(l: Listener) { listeners.add(l); return () => { listeners.delete(l); }; },
  get state() {
    return run ? { tripId: run.tripId, mode: run.sim.mode, speed: run.sim.speedMps, running: Boolean(run.timer), sent: run.sent, error: run.lastError, actAsDriverId: run.actAsDriverId } : null;
  },
  start(tripId: string, path: LatLng[], opts: { actAsDriverId?: string | null; speedMps?: number } = {}) {
    simulator.stop();
    run = { tripId, actAsDriverId: opts.actAsDriverId ?? null, sim: createSimulator(path, opts.speedMps ?? 11), timer: null, buffer: [], lastError: null, sent: 0 };
    run.timer = setInterval(tick, 2000);
    tick();
    emit();
  },
  setMode(mode: "driving" | "stopped") { if (run) { run.sim.mode = mode; emit(); } },
  setSpeed(mps: number) { if (run) { run.sim.speedMps = mps; emit(); } },
  stop() {
    if (run?.timer) clearInterval(run.timer);
    run = null;
    emit();
  },
  isRunningFor(tripId: string) { return run?.tripId === tripId && Boolean(run.timer); },
};

async function tick() {
  const r = run;
  if (!r) return;
  const { point, heading, done } = simulatorTick(r.sim, Date.now());
  r.buffer.push({ lat: point.lat, lng: point.lng, t: point.t, speed: done ? 0 : point.speed ?? 0, accuracy: point.accuracy ?? 5, heading });
  if (done && r.sim.mode === "driving") r.sim.mode = "stopped";
  const batch = r.buffer.splice(0, r.buffer.length);
  try {
    if (r.actAsDriverId) await rpc("dev_driver_act", { p_driver_id: r.actAsDriverId, p_action: "ingest", p_target: r.tripId, p_points: batch });
    else await rpc("ingest_trip_locations", { p_trip_id: r.tripId, p_points: batch, p_source: "simulator" });
    r.sent += batch.length;
    r.lastError = null;
  } catch (e) {
    const msg = (e as Error).message;
    r.lastError = msg;
    if (/not in progress/i.test(msg)) simulator.stop();
    else r.buffer.unshift(...batch.slice(-20)); // retry the most recent fixes
  }
  emit();
}
