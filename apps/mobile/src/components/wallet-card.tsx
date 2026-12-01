import { Ionicons } from "@expo/vector-icons";
import { colors, formatNaira } from "@waka/core";
import { router } from "expo-router";
import { View } from "react-native";
import { useWallet } from "@/hooks/use-wallet";
import { Button, Card, Row, Text } from "./ui";

/** WAKA wallet balance with quick actions; used on Payments, Earnings and Profile. */
export function WalletCard({ driver }: { driver?: boolean }) {
  const w = useWallet();
  return (
    <Card tone="dark" onPress={() => router.push("/wallet")}>
      <Row style={{ justifyContent: "space-between" }}>
        <Row gap={8}><Ionicons name="wallet" size={18} color={colors.primary} /><Text variant="caption" style={{ color: "rgba(255,255,255,0.6)", fontWeight: "700" }}>WAKA WALLET</Text></Row>
        <Ionicons name="chevron-forward" size={18} color="rgba(255,255,255,0.5)" />
      </Row>
      <Text style={{ color: colors.primary, fontSize: 36, fontWeight: "800", letterSpacing: -1 }}>{w.data ? formatNaira(w.data.balance_kobo, { alwaysDecimals: true }) : "…"}</Text>
      <Text style={{ color: "rgba(255,255,255,0.65)" }}>{driver ? "Your ride earnings land here. Withdraw any time." : "Fund once, pay for rides in one tap."}</Text>
      <View style={{ flexDirection: "row", gap: 10 }}>
        <View style={{ flex: 1 }}><Button title="Fund wallet" icon="add" size="md" onPress={() => router.push("/fund-wallet")} /></View>
        {driver && <View style={{ flex: 1 }}><Button title="Withdraw" icon="arrow-up" size="md" variant="outline" onPress={() => router.push("/withdraw")} /></View>}
      </View>
    </Card>
  );
}
