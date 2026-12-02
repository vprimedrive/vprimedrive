import { useSyncExternalStore } from "react";
import type { FamilyContact } from "@/hooks/use-family";

/** Small shared store for the booking flow (who's riding → pickup → destination → options). */
export interface Stop { lat: number; lng: number; address: string; name?: string }
export interface DirectDriver { id: string; full_name: string; vehicle?: string | null }
interface State { pickup: Stop | null; dropoff: Stop | null; rider: FamilyContact | null; driver: DirectDriver | null }
let state: State = { pickup: null, dropoff: null, rider: null, driver: null };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };

export function useBooking() {
  const s = useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => state, () => state);
  return {
    ...s,
    setPickup: (pickup: Stop | null) => set({ pickup }),
    setDropoff: (dropoff: Stop | null) => set({ dropoff }),
    /** null = the ride is for me. */
    setRider: (rider: FamilyContact | null) => set({ rider }),
    /** Book this previous driver directly (no distance limit). null = match the nearest driver. */
    setDriver: (driver: DirectDriver | null) => set({ driver }),
    reset: () => set({ dropoff: null, rider: null, driver: null }),
  };
}
