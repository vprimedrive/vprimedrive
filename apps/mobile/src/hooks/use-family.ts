import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";

export type Relationship = "child" | "parent" | "spouse" | "sibling" | "relative" | "friend" | "colleague" | "other";
export interface FamilyContact {
  id: string; full_name: string; phone: string | null; relationship: Relationship; is_child: boolean; notes: string | null;
}
export const MAX_FAMILY = 3;
export const RELATIONSHIPS: { key: Relationship; label: string; icon: string }[] = [
  { key: "child", label: "My child", icon: "happy-outline" },
  { key: "parent", label: "Parent", icon: "heart-outline" },
  { key: "spouse", label: "Spouse", icon: "heart-circle-outline" },
  { key: "sibling", label: "Sibling", icon: "people-outline" },
  { key: "relative", label: "Relative", icon: "home-outline" },
  { key: "friend", label: "Friend", icon: "person-outline" },
  { key: "colleague", label: "Colleague", icon: "briefcase-outline" },
  { key: "other", label: "Other", icon: "ellipsis-horizontal" },
];
export const relationshipLabel = (r?: string | null) => RELATIONSHIPS.find((x) => x.key === r)?.label ?? "Family & friends";
export const firstName = (n?: string | null) => (n ?? "").trim().split(/\s+/)[0] ?? "";

/** The (up to 3) people I can book rides for. */
export function useFamily() {
  return useQuery({
    queryKey: ["family"],
    queryFn: async () => {
      const { data, error } = await supabase.from("trusted_contacts").select("*").order("created_at");
      if (error) throw error;
      return (data ?? []) as FamilyContact[];
    },
  });
}

export interface FamilyRide {
  kind: "request" | "trip"; id: string; status: string; rider_name: string; rider_is_child: boolean;
  dropoff_address: string; pickup_address: string; code: string | null; total_fare_kobo?: number | null;
}

/** Rides I booked for family & friends that are still in progress (or waiting for me to pay). */
export function useFamilyRides(enabled = true) {
  return useQuery({
    queryKey: ["family-rides"],
    enabled,
    refetchInterval: 5000,
    queryFn: async (): Promise<FamilyRide[]> => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return [];
      const [reqs, trips, codes] = await Promise.all([
        supabase.from("ride_requests").select("id,status,rider_name,rider_is_child,pickup_address,dropoff_address")
          .eq("passenger_id", user.id).eq("booked_for_other", true).eq("status", "searching"),
        supabase.from("trips").select("id,ride_request_id,status,rider_name,rider_is_child,pickup_address,dropoff_address,total_fare_kobo")
          .eq("passenger_id", user.id).eq("booked_for_other", true).in("status", ["accepted", "arrived", "in_progress", "awaiting_payment"]),
        supabase.from("rider_codes").select("ride_request_id,code").order("created_at", { ascending: false }).limit(20),
      ]);
      const code = new Map((codes.data ?? []).map((c) => [c.ride_request_id, c.code]));
      return [
        ...(reqs.data ?? []).map((r) => ({ kind: "request" as const, ...r, code: code.get(r.id) ?? null })),
        ...(trips.data ?? []).map((t) => ({ kind: "trip" as const, ...t, code: code.get(t.ride_request_id) ?? null })),
      ];
    },
  });
}

/** The pickup code for a ride I booked for someone else (only the booker can read it). */
export function useRiderCode(rideRequestId?: string | null, enabled = true) {
  return useQuery({
    queryKey: ["rider-code", rideRequestId],
    enabled: Boolean(rideRequestId) && enabled,
    queryFn: async () => (await supabase.from("rider_codes").select("code").eq("ride_request_id", rideRequestId!).maybeSingle()).data?.code ?? null,
  });
}

export function shareRideMessage(o: { riderName: string; code?: string | null; pickup: string; dropoff: string; driver?: string | null; car?: string | null }) {
  return [
    `Hi ${firstName(o.riderName)}, I've booked you a WAKA ride 🚗`,
    `Pickup: ${o.pickup}`, `To: ${o.dropoff}`,
    o.driver ? `Driver: ${o.driver}${o.car ? ` (${o.car})` : ""}` : null,
    o.code ? `Your WAKA code: ${o.code} — only tell it to the driver when you get in. The trip can't start without it.` : null,
    "The fare is paid from my account.",
  ].filter(Boolean).join("\n");
}
