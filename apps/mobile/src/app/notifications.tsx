import { Ionicons } from "@expo/vector-icons";
import { colors } from "@waka/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect } from "react";
import { Pressable, View } from "react-native";
import { EmptyState, Row, Screen, Text } from "@/components/ui";
import { rpc, supabase } from "@/lib/supabase";

export default function Notifications() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["notifications"], queryFn: async () => (await supabase.from("notifications").select("*").order("created_at", { ascending: false }).limit(100)).data ?? [] });
  useEffect(() => { const t = setTimeout(() => rpc("mark_notifications_read", { p_ids: null }).then(() => qc.invalidateQueries({ queryKey: ["context"] })), 1500); return () => clearTimeout(t); }, [qc]);
  if (!q.data?.length) return <Screen><EmptyState icon="notifications-outline" title="No notifications" body="Ride, payment and account updates appear here." /></Screen>;
  return (
    <Screen>
      {q.data.map((n: any) => (
        <Pressable key={n.id} onPress={() => n.data?.conversation_id ? router.push(`/chat/${n.data.conversation_id}`) : n.data?.trip_id ? router.push(`/trip/${n.data.trip_id}`) : n.type === "direct_unavailable" ? router.push("/my-drivers") : undefined}>
          <Row style={{ alignItems: "flex-start", backgroundColor: n.read_at ? colors.white : colors.mint, borderRadius: 16, padding: 14 }}>
            <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: colors.white, alignItems: "center", justifyContent: "center" }}>
              <Ionicons name={n.type === "message" ? "chatbubbles" : n.type.includes("payment") ? "card" : n.type.includes("driver") || n.type.includes("trip") || n.type.includes("ride") ? "car-sport" : "notifications"} size={18} color={colors.dark} />
            </View>
            <View style={{ flex: 1, gap: 2 }}><Text variant="label">{n.title}</Text><Text>{n.body}</Text><Text variant="caption">{new Date(n.created_at).toLocaleString("en-NG")}</Text></View>
          </Row>
        </Pressable>
      ))}
    </Screen>
  );
}
