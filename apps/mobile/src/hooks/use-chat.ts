import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { channelName } from "@/lib/channel-name";
import { rpc, supabase } from "@/lib/supabase";

export type Availability = "online" | "busy" | "offline" | "unavailable";
export interface PastDriver {
  driver_id: string; full_name: string; avatar_url: string | null; rating: number; trips_together: number; last_trip_at: string | null;
  vehicle_make: string | null; vehicle_model: string | null; vehicle_color: string | null; plate_number: string | null; vehicle_category: string | null;
  availability: Availability; distance_m: number | null; conversation_id: string | null; unread: number;
}
export interface ChatMessage { id: string; conversation_id: string; sender_id: string; kind: "text" | "availability_check" | "available" | "not_available"; body: string; created_at: string; read_at: string | null }

export const AVAILABILITY: Record<Availability, { label: string; color: string }> = {
  online: { label: "Online now", color: "#06CF9C" },
  busy: { label: "On a trip", color: "#F5A524" },
  offline: { label: "Offline", color: "#9AA3A0" },
  unavailable: { label: "Not driving", color: "#9AA3A0" },
};

export function usePastDrivers(near?: { lat: number; lng: number } | null) {
  return useQuery({
    queryKey: ["past-drivers", near?.lat?.toFixed(3), near?.lng?.toFixed(3)],
    queryFn: () => rpc<PastDriver[]>("get_my_past_drivers", { p_lat: near?.lat ?? null, p_lng: near?.lng ?? null }),
    refetchInterval: 15_000,
  });
}

export function useConversations() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["conversations"], queryFn: () => rpc<any[]>("get_my_conversations"), refetchInterval: 20_000 });
  useEffect(() => {
    const ch = supabase.channel(channelName("my-messages"))
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, () => qc.invalidateQueries({ queryKey: ["conversations"] }))
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [qc]);
  return q;
}

/** Unread chat messages across all conversations (for badges). */
export function useUnreadMessages() {
  return useQuery({ queryKey: ["unread-messages"], queryFn: () => rpc<number>("unread_messages_count"), refetchInterval: 15_000 });
}

export function useChat(conversationId?: string) {
  const qc = useQueryClient();
  const meta = useQuery({ queryKey: ["conversation", conversationId], enabled: Boolean(conversationId), queryFn: () => rpc<any>("get_conversation", { p_conversation_id: conversationId }), refetchInterval: 15_000 });
  const messages = useQuery({
    queryKey: ["messages", conversationId], enabled: Boolean(conversationId), refetchInterval: 8_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("messages").select("*").eq("conversation_id", conversationId!).order("created_at").limit(300);
      if (error) throw error;
      return (data ?? []) as ChatMessage[];
    },
  });
  useEffect(() => {
    if (!conversationId) return;
    const ch = supabase.channel(channelName(`chat:${conversationId}`))
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `conversation_id=eq.${conversationId}` }, () => qc.invalidateQueries({ queryKey: ["messages", conversationId] }))
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [conversationId, qc]);
  return { meta, messages };
}

/** Open (or create) the chat with a driver/passenger I've ridden with. */
export const openConversation = (otherId: string) => rpc<string>("start_conversation", { p_other_id: otherId });
