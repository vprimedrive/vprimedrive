import { Ionicons } from "@expo/vector-icons";
import { colors } from "@waka/core";
import { useQueryClient } from "@tanstack/react-query";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AvailabilityTag } from "@/components/availability-dot";
import { Avatar, Button, ErrorState, LoadingState, Row, Text } from "@/components/ui";
import { useBooking } from "@/hooks/use-booking";
import { useChat, type ChatMessage } from "@/hooks/use-chat";
import { rpc } from "@/lib/supabase";
import { useSession } from "@/providers/session";

export default function Chat() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useSession();
  const me = session?.user.id;
  const qc = useQueryClient();
  const booking = useBooking();
  const { meta, messages } = useChat(id);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const scroll = useRef<any>(null);
  const count = messages.data?.length ?? 0;
  const unreadFromOther = (messages.data ?? []).some((m) => m.sender_id !== me && !m.read_at);

  useEffect(() => {
    if (!id || !unreadFromOther) return;
    rpc("mark_conversation_read", { p_conversation_id: id }).then(() => {
      qc.invalidateQueries({ queryKey: ["conversations"] }); qc.invalidateQueries({ queryKey: ["unread-messages"] }); qc.invalidateQueries({ queryKey: ["past-drivers"] });
    }).catch(() => {});
  }, [id, unreadFromOther, count, qc]);
  useEffect(() => { setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50); }, [count]);

  async function send(body: string, kind: ChatMessage["kind"] = "text") {
    if (!body.trim()) return;
    setSending(true);
    try {
      await rpc("send_chat_message", { p_conversation_id: id, p_body: body.trim(), p_kind: kind });
      if (kind === "text") setText("");
      await qc.invalidateQueries({ queryKey: ["messages", id] });
    } catch (e) { Alert.alert("Message not sent", (e as Error).message); } finally { setSending(false); }
  }

  if (meta.isLoading || messages.isLoading) return <LoadingState />;
  if (meta.error || !meta.data) return <ErrorState error={meta.error ?? "Conversation not found"} onRetry={() => meta.refetch()} />;
  const c = meta.data;
  const isPassenger = c.my_role === "passenger";
  const first = String(c.other.full_name ?? "").split(" ")[0];
  const lastCheck = [...(messages.data ?? [])].reverse().find((m) => m.kind === "availability_check");
  const answered = lastCheck && (messages.data ?? []).some((m) => m.created_at > lastCheck.created_at && (m.kind === "available" || m.kind === "not_available"));

  function bookDriver() {
    booking.setDriver({ id: c.driver_id, full_name: c.other.full_name, vehicle: c.vehicle ? `${c.vehicle.color} ${c.vehicle.make} ${c.vehicle.model}` : null });
    router.push(booking.dropoff ? "/ride-options" : "/book");
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.background }} behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={90}>
      <Stack.Screen options={{ title: c.other.full_name }} />
      <View style={{ backgroundColor: colors.white, padding: 14, borderBottomWidth: 1, borderBottomColor: colors.line, gap: 10 }}>
        <Row>
          <Avatar name={c.other.full_name} uri={c.other.avatar_url} size={44} />
          <View style={{ flex: 1 }}>
            <Text variant="label">{c.other.full_name}</Text>
            {isPassenger ? <AvailabilityTag value={c.availability} extra={c.vehicle ? `${c.vehicle.color} ${c.vehicle.make} ${c.vehicle.model}` : undefined} />
              : <Text variant="caption">Passenger · {c.trips_together} trip{Number(c.trips_together) === 1 ? "" : "s"} together</Text>}
          </View>
          {isPassenger && <Button title="Book" icon="car-sport" size="md" disabled={c.availability !== "online"} onPress={bookDriver} />}
        </Row>
        {isPassenger && c.availability !== "online" && <Text variant="caption">{first} is {c.availability === "busy" ? "on a trip" : "offline"}. Ask if they can come online — you can book them as soon as they are.</Text>}
      </View>
      <ScrollView ref={scroll} contentContainerStyle={{ padding: 14, gap: 8, flexGrow: 1 }}>
        {!count && <View style={{ alignItems: "center", gap: 6, marginTop: 40 }}>
          <Ionicons name="chatbubbles-outline" size={40} color={colors.muted} />
          <Text style={{ textAlign: "center", maxWidth: 260 }}>{isPassenger ? `Ask ${first} if they're free to pick you up.` : `Messages from ${first} will appear here.`}</Text>
        </View>}
        {(messages.data ?? []).map((m) => <Bubble key={m.id} m={m} mine={m.sender_id === me} />)}
      </ScrollView>
      <SafeAreaView edges={["bottom"]} style={{ backgroundColor: colors.white, padding: 10, gap: 8, borderTopWidth: 1, borderTopColor: colors.line }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} keyboardShouldPersistTaps="handled">
          {isPassenger ? <>
            <Quick label="🙋 Are you available?" onPress={() => send(`Hi ${first}, are you available for a ride now?`, "availability_check")} />
            <Quick label="⏰ Free in 30 min?" onPress={() => send(`Hi ${first}, could you pick me up in about 30 minutes?`, "availability_check")} />
            <Quick label="Thanks!" onPress={() => send("Thank you! 🙏")} />
          </> : <>
            <Quick label="✅ Yes, I'm available" highlight={Boolean(lastCheck && !answered)} onPress={() => send("Yes, I'm available. Book me in the WAKA app and I'll come for you.", "available")} />
            <Quick label="⏳ Not right now" onPress={() => send("Sorry, I'm not available right now.", "not_available")} />
            <Quick label="🕒 In 20 minutes" onPress={() => send("I can be available in about 20 minutes.", "available")} />
          </>}
        </ScrollView>
        <Row gap={8}>
          <TextInput value={text} onChangeText={setText} placeholder="Type a message" placeholderTextColor={colors.muted} maxLength={1000} multiline accessibilityLabel="Message"
            style={{ flex: 1, minHeight: 44, maxHeight: 120, borderRadius: 22, backgroundColor: colors.background, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 10, fontSize: 15, color: colors.dark }} />
          <Pressable accessibilityLabel="Send" disabled={sending || !text.trim()} onPress={() => send(text)}
            style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: text.trim() ? colors.primary : colors.line, alignItems: "center", justifyContent: "center" }}>
            <Ionicons name="send" size={18} color={colors.dark} />
          </Pressable>
        </Row>
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
}

function Bubble({ m, mine }: { m: ChatMessage; mine: boolean }) {
  const special = m.kind !== "text";
  const tone = m.kind === "available" ? "#DFF8EF" : m.kind === "not_available" ? "#FFF3DD" : null;
  return (
    <View style={{ alignSelf: mine ? "flex-end" : "flex-start", maxWidth: "82%", gap: 2 }}>
      <View style={{ backgroundColor: tone ?? (mine ? colors.dark : colors.white), borderRadius: 18, borderBottomRightRadius: mine ? 4 : 18, borderBottomLeftRadius: mine ? 18 : 4, paddingHorizontal: 14, paddingVertical: 10,
        borderWidth: special ? 1 : 0, borderColor: colors.line }}>
        {special && <Text variant="caption" style={{ fontWeight: "800", color: tone ? colors.dark : mine ? colors.primary : colors.primaryDeep }}>
          {m.kind === "availability_check" ? "AVAILABILITY CHECK" : m.kind === "available" ? "✅ AVAILABLE" : "⏳ NOT AVAILABLE"}</Text>}
        <Text style={{ color: tone ? colors.dark : mine ? colors.white : colors.dark }}>{m.body}</Text>
      </View>
      <Text variant="caption" style={{ fontSize: 11, textAlign: mine ? "right" : "left" }}>{new Date(m.created_at).toLocaleTimeString("en-NG", { hour: "2-digit", minute: "2-digit" })}{mine && m.read_at ? " · Seen" : ""}</Text>
    </View>
  );
}

function Quick({ label, onPress, highlight }: { label: string; onPress: () => void; highlight?: boolean }) {
  return (
    <Pressable onPress={onPress} style={{ borderRadius: 999, paddingHorizontal: 14, height: 36, justifyContent: "center", backgroundColor: highlight ? colors.primary : colors.mint }}>
      <Text variant="label" style={{ fontSize: 13 }}>{label}</Text>
    </Pressable>
  );
}
