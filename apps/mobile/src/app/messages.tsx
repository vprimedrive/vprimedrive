import { colors } from "@waka/core";
import { router, useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";
import { AvailabilityTag } from "@/components/availability-dot";
import { Avatar, Button, EmptyState, ErrorState, LoadingState, Row, Text } from "@/components/ui";
import { useConversations } from "@/hooks/use-chat";

const PREVIEW: Record<string, string> = { availability_check: "🙋 Are you available?", available: "✅ Available", not_available: "⏳ Not available right now" };

export default function Messages() {
  const q = useConversations();
  useFocusEffect(useCallback(() => { q.refetch(); }, [q.refetch]));
  if (q.isLoading) return <LoadingState />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const list = q.data ?? [];
  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.white }} contentContainerStyle={{ padding: 12, gap: 2, flexGrow: 1 }} refreshControl={<RefreshControl refreshing={q.isFetching} onRefresh={() => { q.refetch(); }} />}>
      {!list.length ? <EmptyState icon="chatbubbles-outline" title="No messages yet" body="Message a driver you've ridden with to ask if they're free, then book them directly."
        action={<Button title="My drivers" icon="people" onPress={() => router.push("/my-drivers")} />} />
        : list.map((c) => (
          <Pressable key={c.conversation_id} onPress={() => router.push(`/chat/${c.conversation_id}`)} style={({ pressed }) => ({ backgroundColor: pressed ? colors.background : colors.white, borderRadius: 16, padding: 12 })}>
            <Row>
              <Avatar name={c.other_name} uri={c.other_avatar_url} size={50} />
              <View style={{ flex: 1, gap: 2 }}>
                <Row style={{ justifyContent: "space-between" }}>
                  <Text variant="label" numberOfLines={1} style={{ flex: 1 }}>{c.other_name}</Text>
                  <Text variant="caption">{new Date(c.last_message_at).toLocaleTimeString("en-NG", { hour: "2-digit", minute: "2-digit" })}</Text>
                </Row>
                <Row style={{ justifyContent: "space-between" }}>
                  <Text variant="caption" numberOfLines={1} style={{ flex: 1, color: c.unread ? colors.dark : colors.muted, fontWeight: c.unread ? "700" : "400" }}>
                    {c.last_message ? `${c.last_sender_is_me ? "You: " : ""}${PREVIEW[c.last_kind] ?? c.last_message}` : "Say hello 👋"}
                  </Text>
                  {c.unread > 0 && <View style={{ minWidth: 20, height: 20, borderRadius: 10, backgroundColor: colors.primary, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 }}><Text style={{ color: colors.dark, fontSize: 11, fontWeight: "800" }}>{c.unread}</Text></View>}
                </Row>
                {c.my_role === "passenger" ? <AvailabilityTag value={c.other_availability} /> : <Text variant="caption">Passenger</Text>}
              </View>
            </Row>
          </Pressable>
        ))}
    </ScrollView>
  );
}
