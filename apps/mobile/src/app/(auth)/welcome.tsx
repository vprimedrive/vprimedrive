import { Ionicons } from "@expo/vector-icons";
import { colors } from "@waka/core";
import { Image } from "expo-image";
import { router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Card, Chip, Row, Text } from "@/components/ui";
import { DEMO_ACCOUNTS, DEMO_PASSWORD, DEV_TOOLS } from "@/lib/config";
import { supabase } from "@/lib/supabase";

export default function Welcome() {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  async function demoLogin(email: string) {
    setBusy(email); setErr(null);
    const { error } = await supabase.auth.signInWithPassword({ email, password: DEMO_PASSWORD });
    setBusy(null);
    if (error) setErr(error.message); else router.replace("/");
  }
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.dark }}>
      <View style={{ flex: 1, padding: 24, justifyContent: "space-between" }}>
        <Row><View style={{ width: 44, height: 44, borderRadius: 12, backgroundColor: colors.white, alignItems: "center", justifyContent: "center", padding: 4 }}><Image source={require("../../../assets/images/logo-mark.png")} style={{ width: 36, height: 36 }} contentFit="contain" /></View>
          <Text style={{ color: colors.white, fontWeight: "800", fontSize: 18 }}>WAKA</Text></Row>
        <View style={{ gap: 18 }}>
          <Text style={{ color: colors.white, fontSize: 42, fontWeight: "800", letterSpacing: -1.5, lineHeight: 46 }}>Move smarter.{"\n"}<Text style={{ color: colors.primary, fontSize: 42, fontWeight: "800" }}>Pay fairly.</Text></Text>
          {[
            ["speedometer-outline", "No haggling. The GPS meter charges only for active driving time."],
            ["shield-checkmark-outline", "Verified drivers, live tracking and an SOS button on every trip."],
            ["swap-horizontal-outline", "One app: ride as a passenger or earn as a driver."],
          ].map(([icon, text]) => (
            <Row key={text} style={{ alignItems: "flex-start" }}><Ionicons name={icon as never} size={20} color={colors.primary} /><Text style={{ color: "rgba(255,255,255,0.75)", flex: 1 }}>{text}</Text></Row>
          ))}
        </View>
        <View style={{ gap: 12 }}>
          <Button title="Create an account" onPress={() => router.push("/sign-up")} />
          <Button title="I already have an account" variant="outline" onPress={() => router.push("/sign-in")} />
          {DEV_TOOLS && (
            <Card style={{ backgroundColor: "#1B221F", borderColor: "#2A332F" }}>
              <Text variant="caption" style={{ color: colors.primary, fontWeight: "700" }}>DEMO MODE · one-tap sign in (password {DEMO_PASSWORD})</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {DEMO_ACCOUNTS.map((a) => <Chip key={a.email} label={busy === a.email ? "Signing in…" : a.label} onPress={() => demoLogin(a.email)} />)}
              </View>
              {err && <Text variant="caption" style={{ color: colors.danger }}>{err}</Text>}
            </Card>
          )}
        </View>
      </View>
    </SafeAreaView>
  );
}
