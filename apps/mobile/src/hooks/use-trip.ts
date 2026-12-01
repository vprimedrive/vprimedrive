import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { channelName } from "@/lib/channel-name";
import { rpc, supabase } from "@/lib/supabase";

export interface TripView {
  trip: Record<string, any>;
  role: "passenger" | "driver" | "admin";
  snapshot: Record<string, any> | null;
  breakdown: Record<string, any> | null;
  driver: Record<string, any> | null;
  vehicle: Record<string, any> | null;
  passenger: Record<string, any> | null;
  driver_location: { lat: number; lng: number; heading: number | null; updated_at: string } | null;
  payment: Record<string, any> | null;
  my_rating: Record<string, any> | null;
  server_time: string;
}

/** Live trip state: realtime pushes + a polling fallback so it never goes stale. */
export function useTrip(tripId?: string) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["trip", tripId],
    enabled: Boolean(tripId),
    queryFn: () => rpc<TripView>("get_trip_view", { p_trip_id: tripId }),
    refetchInterval: (query) => {
      const s = query.state.data?.trip?.status;
      return s === "completed" || s === "cancelled" ? false : 3000;
    },
  });
  const driverId = q.data?.trip?.driver_id;
  useEffect(() => {
    if (!tripId) return;
    const ch = supabase.channel(channelName(`trip:${tripId}`))
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "trips", filter: `id=eq.${tripId}` }, () => qc.invalidateQueries({ queryKey: ["trip", tripId] }));
    if (driverId) ch.on("postgres_changes", { event: "*", schema: "public", table: "driver_locations", filter: `driver_id=eq.${driverId}` }, () => qc.invalidateQueries({ queryKey: ["trip", tripId] }));
    ch.subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [tripId, driverId, qc]);
  return q;
}
