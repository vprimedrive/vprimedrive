import { useSyncExternalStore } from "react";

/** Small shared store for the booking flow (pickup → destination → options). */
export interface Stop { lat: number; lng: number; address: string; name?: string }
interface State { pickup: Stop | null; dropoff: Stop | null }
let state: State = { pickup: null, dropoff: null };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };

export function useBooking() {
  const s = useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => state, () => state);
  return {
    ...s,
    setPickup: (pickup: Stop | null) => set({ pickup }),
    setDropoff: (dropoff: Stop | null) => set({ dropoff }),
    reset: () => set({ dropoff: null }),
  };
}
