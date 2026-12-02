import { Ionicons } from "@expo/vector-icons";
import { colors } from "@waka/core";
import { Image } from "expo-image";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Animated, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Row, Text, type IconName } from "@/components/ui";
import { DEMO_PASSWORD, DEV_TOOLS } from "@/lib/config";
import { supabase } from "@/lib/supabase";

const DEMOS: Array<{ email: string; name: string; role: string; icon: IconName }> = [
  { email: "chioma@waka.test", name: "Chioma", role: "Passenger with ₦25k wallet", icon: "person" },
  { email: "musa@waka.test", name: "Musa", role: "Approved driver", icon: "car-sport" },
  { email: "dayo@waka.test", name: "Dayo", role: "Passenger + driver", icon: "swap-horizontal" },
  { email: "kelechi@waka.test", name: "Kelechi", role: "Driver awaiting approval", icon: "hourglass" },
];

export default function Welcome() {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [showDemo, setShowDemo] = useState(false);
  const rise = useRef(new Animated.Value(0)).current;
  useEffect(() => { Animated.spring(rise, { toValue: 1, useNativeDriver: true, friction: 8 }).start(); }, [rise]);

  async function demoLogin(email: string) {
    setBusy(email); setErr(null);
    const { error } = await supabase.auth.signInWithPassword({ email, password: DEMO_PASSWORD });
    setBusy(null);
    if (error) setErr(error.message); else router.replace("/");
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.white }}>
      <ScrollView contentContainerStyle={{ padding: 24, gap: 22, flexGrow: 1, justifyContent: "space-between" }}>
        <Animated.View style={{ gap: 18, opacity: rise, transform: [{ translateY: rise.interpolate({ inputRange: [0, 1], outputRange: [20, 0] }) }] }}>
          <Image source={require("../../../assets/images/logo.png")} style={{ width: 170, height: 134, alignSelf: "center", marginTop: 10 }} contentFit="contain" />
          <Text style={s.h1}>Move smarter.{"\n"}<Text style={[s.h1, { color: colors.primaryDeep }]}>Pay fairly.</Text></Text>
          <View style={{ gap: 10 }}>
            {([
              ["speedometer", "Fair fares", "The GPS meter sets the price. No haggling."],
              ["shield-checkmark", "Safe rides", "Verified drivers, live tracking and SOS."],
              ["wallet", "One-tap pay", "Fund your WAKA wallet and pay in a tap."],
            ] as Array<[IconName, string, string]>).map(([icon, title, body]) => (
              <Row key={title} style={s.benefit}>
                <View style={s.benefitIcon}><Ionicons name={icon} size={20} color={colors.primaryDeep} /></View>
                <View style={{ flex: 1 }}><Text variant="label">{title}</Text><Text variant="caption">{body}</Text></View>
              </Row>
            ))}
          </View>
          <Pressable onPress={() => router.push("/intro")} style={s.howLink}>
            <Ionicons name="play-circle" size={20} color={colors.primaryDeep} />
            <Text variant="label" style={{ color: colors.primaryDeep }}>See how WAKA works (1 min)</Text>
          </Pressable>
        </Animated.View>

        <View style={{ gap: 12 }}>
          <Button title="Create a free account" onPress={() => router.push("/sign-up")} />
          <Button title="I already have an account" variant="outline" onPress={() => router.push("/sign-in")} />
          {DEV_TOOLS && (
            <View style={s.demoBox}>
              <Pressable onPress={() => setShowDemo(!showDemo)} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                <Ionicons name="flask" size={18} color={colors.primaryDeep} />
                <View style={{ flex: 1 }}>
                  <Text variant="label">Explore with a demo account</Text>
                  <Text variant="caption">No sign-up needed: try it as a passenger or a driver</Text>
                </View>
                <Ionicons name={showDemo ? "chevron-up" : "chevron-down"} size={18} color={colors.muted} />
              </Pressable>
              {showDemo && (
                <View style={{ gap: 8, marginTop: 12 }}>
                  {DEMOS.map((d) => (
                    <Pressable key={d.email} onPress={() => demoLogin(d.email)} disabled={Boolean(busy)}
                      style={({ pressed }) => [s.demo, pressed && { backgroundColor: colors.mint }]}>
                      <View style={s.demoIcon}><Ionicons name={d.icon} size={18} color={colors.dark} /></View>
                      <View style={{ flex: 1 }}><Text variant="label">{d.name}</Text><Text variant="caption">{d.role}</Text></View>
                      {busy === d.email ? <ActivityIndicator color={colors.primary} /> : <Ionicons name="arrow-forward" size={18} color={colors.primaryDeep} />}
                    </Pressable>
                  ))}
                  {err && <Text variant="caption" style={{ color: colors.danger }}>{err}</Text>}
                </View>
              )}
            </View>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  h1: { fontSize: 36, fontWeight: "800", letterSpacing: -1.2, lineHeight: 40, color: colors.dark, textAlign: "center" },
  benefit: { backgroundColor: colors.background, borderRadius: 16, padding: 12 },
  benefitIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: colors.mint, alignItems: "center", justifyContent: "center" },
  howLink: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 6 },
  demoBox: { borderWidth: 1, borderColor: colors.line, borderRadius: 18, padding: 14, backgroundColor: colors.white },
  demo: { flexDirection: "row", alignItems: "center", gap: 12, padding: 10, borderRadius: 14, backgroundColor: colors.background },
  demoIcon: { width: 36, height: 36, borderRadius: 10, backgroundColor: colors.white, alignItems: "center", justifyContent: "center" },
});
