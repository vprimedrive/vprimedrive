import { Ionicons } from "@expo/vector-icons";
import { colors, formatDistance } from "@waka/core";
import { router } from "expo-router";
import { useState } from "react";
import { Alert, RefreshControl, ScrollView, View } from "react-native";
import { AvailabilityTag } from "@/components/availability-dot";
import { Avatar, Banner, Button, Card, EmptyState, ErrorState, LoadingState, Row, Stars, Text } from "@/components/ui";
import { useBooking } from "@/hooks/use-booking";
import { openConversation, usePastDrivers, type PastDriver } from "@/hooks/use-chat";

/** Drivers I've ridden with: book them again directly (from anywhere) or message them. */
export default function MyDrivers() {
  const booking = useBooking();
  const q = usePastDrivers(booking.pickup);
  const [opening, setOpening] = useState<string | null>(null);

  function book(d: PastDriver) {
    booking.setDriver({ id: d.driver_id, full_name: d.full_name, vehicle: d.vehicle_make ? `${d.vehicle_color ?? ""} ${d.vehicle_make} ${d.vehicle_model ?? ""}`.trim() : null });
    router.push(booking.dropoff ? "/ride-options" : "/book");
  }
  async function message(d: PastDriver) {
    setOpening(d.driver_id);
    try { const id = d.conversation_id ?? await openConversation(d.driver_id); router.push(`/chat/${id}`); }
    catch (e) { Alert.alert("Couldn't open chat", (e as Error).message); } finally { setOpening(null); }
  }

  if (q.isLoading) return <LoadingState label="Loading your drivers…" />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const list = q.data ?? [];
  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 40 }}
      refreshControl={<RefreshControl refreshing={q.isFetching} onRefresh={() => { q.refetch(); }} />}>
      <Card tone="dark">
        <Row><Ionicons name="heart" size={22} color={colors.primary} /><Text variant="heading" style={{ color: colors.white, flex: 1 }}>Ride with drivers you trust</Text></Row>
        <Text style={{ color: "rgba(255,255,255,0.75)" }}>Book a driver you've ridden with before, even if they're not nearby right now. Only they get the request. Not sure they're free? Send a message first.</Text>
      </Card>
      {!list.length ? (
        <EmptyState icon="people-outline" title="No previous drivers yet" body="After you complete a ride, your driver appears here so you can book them again or message them." action={<Button title="Book a ride" onPress={() => router.replace("/book")} />} />
      ) : list.map((d) => {
        const canBook = d.availability === "online";
        return (
          <Card key={d.driver_id}>
            <Row>
              <Avatar name={d.full_name} uri={d.avatar_url} size={54} />
              <View style={{ flex: 1, gap: 2 }}>
                <Row style={{ justifyContent: "space-between" }}><Text variant="heading" numberOfLines={1} style={{ flexShrink: 1 }}>{d.full_name}</Text><Stars value={Number(d.rating ?? 5)} /></Row>
                {d.vehicle_make && <Text variant="caption">{d.vehicle_color} {d.vehicle_make} {d.vehicle_model} · <Text variant="mono" style={{ fontSize: 12 }}>{d.plate_number}</Text></Text>}
                <AvailabilityTag value={d.availability} extra={d.distance_m != null ? `${formatDistance(d.distance_m)} away` : undefined} />
                <Text variant="caption">{d.trips_together} trip{d.trips_together === 1 ? "" : "s"} together{d.last_trip_at ? ` · last on ${new Date(d.last_trip_at).toLocaleDateString("en-NG", { day: "numeric", month: "short" })}` : ""}</Text>
              </View>
            </Row>
            <Row>
              <Button title={d.unread ? `Message (${d.unread})` : "Message"} icon="chatbubble-ellipses-outline" variant="outline" size="md" style={{ flex: 1 }} onPress={() => message(d)} loading={opening === d.driver_id} />
              <Button title={canBook ? "Book again" : d.availability === "busy" ? "On a trip" : "Offline"} icon="car-sport" size="md" style={{ flex: 1 }} disabled={!canBook} onPress={() => book(d)} />
            </Row>
            {!canBook && d.availability !== "unavailable" && <Text variant="caption">{d.availability === "busy" ? "They're on another ride. Message them to ask when they'll be free." : `Ask ${d.full_name.split(" ")[0]} if they can come online for you.`}</Text>}
          </Card>
        );
      })}
      {Boolean(list.length) && <Banner tone="info" icon="information-circle-outline">If your driver declines or doesn't answer within 2 minutes, you can book the nearest available driver in one tap.</Banner>}
    </ScrollView>
  );
}
