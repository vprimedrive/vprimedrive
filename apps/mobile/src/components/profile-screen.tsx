import { colors } from "@waka/core";
import { router } from "expo-router";
import { Alert } from "react-native";
import { ModeSwitcher } from "@/components/mode-switcher";
import { Avatar, Banner, Card, ListItem, Row, Screen, SectionTitle, Stars, Text } from "@/components/ui";
import { DEV_TOOLS } from "@/lib/config";
import { resetTours } from "@/lib/first-run";
import { supabase } from "@/lib/supabase";
import { useAppContext } from "@/providers/session";
import { publicUrl } from "@/lib/upload";

export function ProfileScreen({ mode }: { mode: "passenger" | "driver" }) {
  const { data: ctx } = useAppContext();
  if (!ctx) return null;
  const p = ctx.profile;
  const ds = ctx.driver?.status;
  return (
    <Screen>
      <Row>
        <Avatar name={p.full_name} uri={publicUrl("avatars", p.avatar_url)} size={64} />
        <Row style={{ flex: 1, justifyContent: "space-between" }}>
          <Text variant="title" style={{ fontSize: 22, flex: 1 }}>{p.full_name}</Text>
          {mode === "driver" && ctx.driver && <Stars value={ctx.driver.rating_avg} size={16} />}
        </Row>
      </Row>
      <Text variant="caption">{p.email}{p.phone ? ` · ${p.phone}` : ""}{p.phone_verified ? " ✓" : ""}</Text>
      {p.account_status === "suspended" && <Banner tone="danger" title="Account suspended">Contact support.</Banner>}
      <Card><ModeSwitcher /></Card>
      <SectionTitle>Account</SectionTitle>
      <Card style={{ paddingVertical: 4 }}>
        <ListItem icon="person-outline" title="Personal information" subtitle="Name, phone, photo" onPress={() => router.push("/edit-profile")} />
        <ListItem icon="wallet-outline" title="WAKA Wallet" subtitle={mode === "driver" ? "Earnings, withdrawals and history" : "Fund once, pay for rides in one tap"} onPress={() => router.push("/wallet")} />
        {!p.phone_verified && <ListItem icon="shield-checkmark-outline" title="Verify phone number" onPress={() => router.push("/verify")} />}
        {mode === "passenger" && <>
          <ListItem icon="heart-outline" title="My drivers" subtitle="Book drivers you've ridden with again" onPress={() => router.push("/my-drivers")} />
          <ListItem icon="people-outline" title="Family & friends" subtitle={ctx.family_contacts ? `${ctx.family_contacts} of 3 saved · book rides for them` : "Book rides for your kids, parents or friends"} onPress={() => router.push("/family")} />
          <ListItem icon="bookmark-outline" title="Saved places" onPress={() => router.push("/saved-places")} />
          <ListItem icon="card-outline" title="Payment methods" onPress={() => router.push("/payment-methods")} />
        </>}
        {mode === "driver" && <>
          <ListItem icon="car-sport-outline" title="Vehicle" subtitle={ctx.vehicle ? `${ctx.vehicle.make} ${ctx.vehicle.model} · ${ctx.vehicle.plate_number}` : "Add vehicle"} onPress={() => router.push("/vehicle")} />
          <ListItem icon="document-text-outline" title="Documents & verification" subtitle={ds?.replace("_", " ")} onPress={() => router.push("/driver-status")} />
          <ListItem icon="cash-outline" title="Withdrawals" onPress={() => router.push("/withdraw")} />
        </>}
        <ListItem icon="chatbubbles-outline" title="Messages" subtitle={mode === "driver" ? "Passengers asking if you're available" : "Chat with your previous drivers"} onPress={() => router.push("/messages")} />
        <ListItem icon="star-outline" title="Ratings & reviews" onPress={() => router.push("/ratings")} />
        <ListItem icon="notifications-outline" title="Notifications" subtitle={ctx.unread_notifications ? `${ctx.unread_notifications} unread` : undefined} onPress={() => router.push("/notifications")} />
      </Card>
      {mode === "passenger" && (!ds || ds === "incomplete" || ds === "rejected") && (
        <Card tone="mint" onPress={() => router.push("/driver-register")}>
          <Text variant="heading">Earn with WAKA</Text>
          <Text>Register as a driver with the same account. Fares are set by the meter — no haggling.</Text>
        </Card>
      )}
      <SectionTitle>Support</SectionTitle>
      <Card style={{ paddingVertical: 4 }}>
        <ListItem icon="play-circle-outline" title="How WAKA works" subtitle="Replay the intro and guided tours" onPress={async () => { await resetTours(); router.push("/intro"); }} />
        <ListItem icon="help-buoy-outline" title="Help & support" onPress={() => router.push("/support")} />
        <ListItem icon="shield-outline" title="Emergency assistance" subtitle="SOS is available on every active trip" onPress={() => router.push("/support")} />
        {DEV_TOOLS && <ListItem icon="construct-outline" title="Developer tools" subtitle="Simulation controls (demo only)" onPress={() => router.push("/dev")} />}
        <ListItem icon="log-out-outline" title="Log out" danger onPress={() => Alert.alert("Log out?", "", [{ text: "Cancel", style: "cancel" }, { text: "Log out", style: "destructive", onPress: async () => { await supabase.auth.signOut(); router.replace("/welcome"); } }])} />
      </Card>
      <Text variant="caption" style={{ textAlign: "center", color: colors.muted }}>WAKA · Move smarter. Pay fairly.</Text>
    </Screen>
  );
}

