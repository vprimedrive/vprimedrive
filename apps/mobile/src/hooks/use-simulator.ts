import { useSyncExternalStore } from "react";
import { simulator } from "@/lib/simulator";

let cached = simulator.state;
let cachedKey = JSON.stringify(cached);
function snapshot() {
  const s = simulator.state;
  const k = JSON.stringify(s);
  if (k !== cachedKey) { cached = s; cachedKey = k; }
  return cached;
}
export function useSimulator() {
  return useSyncExternalStore(simulator.subscribe, snapshot, snapshot);
}
