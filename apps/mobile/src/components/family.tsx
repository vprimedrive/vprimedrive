import { Ionicons } from "@expo/vector-icons";
import { colors } from "@waka/core";
import { router } from "expo-router";
import { ScrollView, View } from "react-native";
import { Avatar, Card, Chip, Row, Text } from "@/components/ui";
import { firstName, MAX_FAMILY, relationshipLabel, type FamilyContact, type FamilyRide } from "@/hooks/use-family";

export function ChildBadge({ onDark }: { onDark?: boolean }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 3, backgroundColor: onDark ? "rgba(6,207,156,0.18)" : colors.mint, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 }}>
      <Ionicons name="happy" size={12} color={onDark ? colors.primary : colors.primaryDeep} />
      <Text variant="caption" style={{ color: onDark ? colors.primary : colors.primaryDeep, fontWeight: "800", fontSize: 11 }}>CHILD</Text>
    </View>
  );
}

const STATUS_TEXT: Record<string, string> = {
  searching: "Finding a driver", accepted: "Driver on the way", arrived: "Driver at pickup", in_progress: "On the way", awaiting_payment: "Arrived · tap to pay",
};
export function FamilyRideCard({ ride, compact }: { ride: FamilyRide; compact?: boolean }) {
  const open = () => router.push(ride.kind === "trip" ? `/trip/${ride.id}` : `/ride/${ride.id}`);
  return (
    <Card tone="mint" onPress={open} style={compact ? { padding: 12 } : undefined}>
      <Row>
        <Avatar name={ride.rider_name} size={compact ? 38 : 44} />
        <View style={{ flex: 1, gap: 1 }}>
          <Row gap={6}><Text variant="label" numberOfLines={1} style={{ flexShrink: 1 }}>{firstName(ride.rider_name)}'s ride</Text>{ride.rider_is_child && <ChildBadge />}</Row>
          <Text variant="caption" numberOfLines={1}>{STATUS_TEXT[ride.status] ?? ride.status} · to {ride.dropoff_address.split(",")[0]}</Text>
        </View>
        {ride.code && ride.status !== "awaiting_payment" && ride.status !== "in_progress" && (
          <View style={{ alignItems: "center" }}><Text variant="caption" style={{ fontSize: 10, fontWeight: "700" }}>CODE</Text><Text variant="mono" style={{ fontSize: 18, fontWeight: "800", color: colors.dark, letterSpacing: 2 }}>{ride.code}</Text></View>
        )}
        <Ionicons name="chevron-forward" size={18} color={colors.muted} />
      </Row>
    </Card>
  );
}

/** "Who's riding?" — me, or one of my saved family & friends. */
export function RiderPicker({ contacts, rider, onChange }: { contacts: FamilyContact[]; rider: FamilyContact | null; onChange: (c: FamilyContact | null) => void }) {
  return (
    <View style={{ gap: 8 }}>
      <Text variant="caption" style={{ fontWeight: "700" }}>WHO'S RIDING?</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        <Chip label="Me" icon="person" selected={!rider} onPress={() => onChange(null)} />
        {contacts.map((c) => <Chip key={c.id} label={firstName(c.full_name)} icon={c.is_child ? "happy-outline" : "people-outline"} selected={rider?.id === c.id} onPress={() => onChange(c)} />)}
        {contacts.length < MAX_FAMILY && <Chip label={contacts.length ? "Add" : "Someone else"} icon="person-add-outline" onPress={() => router.push("/family")} />}
      </ScrollView>
      {rider && <Text variant="caption">Booking for <Text variant="caption" style={{ color: colors.dark, fontWeight: "700" }}>{rider.full_name}</Text> ({relationshipLabel(rider.relationship).toLowerCase()}). You'll get a 4-digit code to share with them — the driver needs it to start the trip. You pay the fare.</Text>}
    </View>
  );
}
