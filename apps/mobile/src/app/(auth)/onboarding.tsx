import { Ionicons } from "@expo/vector-icons";
import { colors } from "@vprime/core";
import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { Banner, Button, Field, Screen, Text, type IconName } from "@/components/ui";
import { ensureLocationPermission } from "@/lib/location";
import { rpc } from "@/lib/supabase";
import { useAppContext } from "@/providers/session";

const MODES: Array<{ id: "passenger" | "driver" | "both"; title: string; body: string; icon: IconName }> = [
  { id: "passenger", title: "Ride", body: "Request rides and pay a fair, metered fare.", icon: "person-outline" },
  { id: "driver", title: "Drive", body: "Earn with your vehicle after a quick verification.", icon: "car-sport-outline" },
  { id: "both", title: "Both", body: "Ride and drive with one account. Switch any time.", icon: "swap-horizontal-outline" },
];

export default function Onboarding() {
  const ctx = useAppContext();
  const qc = useQueryClient();
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [mode, setMode] = useState<"passenger" | "driver" | "both">("passenger");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (ctx.data) { setName(ctx.data.profile.full_name ?? ""); setPhone(ctx.data.profile.phone ?? ""); } }, [ctx.data]);

  async function finish() {
    setBusy(true); setError(null);
    try {
      await rpc("complete_onboarding", { p_full_name: name, p_phone: phone, p_intended_mode: mode });
      await ensureLocationPermission();
      await qc.invalidateQueries({ queryKey: ["context"] });
      router.replace(mode === "passenger" ? "/(passenger)" : "/driver-register");
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <Screen>
      <Text variant="caption" style={{ fontWeight: "700" }}>STEP {step + 1} OF 3</Text>
      {error && <Banner tone="danger">{error}</Banner>}
      {step === 0 && <>
        <Text variant="title">Tell us about you</Text>
        <Field label="Full name" value={name} onChangeText={setName} />
        <Field label="Phone number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="+234…" hint="Shared with your driver/passenger only during an active trip" />
        <Button title="Continue" onPress={() => setStep(1)} disabled={name.trim().length < 2} />
      </>}
      {step === 1 && <>
        <Text variant="title">How will you use VPrime?</Text>
        {MODES.map((m) => (
          <Pressable key={m.id} onPress={() => setMode(m.id)} style={{ flexDirection: "row", gap: 14, padding: 16, borderRadius: 18, borderWidth: 2, borderColor: mode === m.id ? colors.primary : colors.line, backgroundColor: mode === m.id ? colors.mint : colors.white }}>
            <Ionicons name={m.icon} size={26} color={colors.dark} />
            <View style={{ flex: 1 }}><Text variant="heading">{m.title}</Text><Text>{m.body}</Text></View>
            {mode === m.id && <Ionicons name="checkmark-circle" size={24} color={colors.primaryDeep} />}
          </Pressable>
        ))}
        {mode !== "passenger" && <Banner tone="info">Driver Mode unlocks after you submit your documents and an administrator approves them. You can ride in the meantime.</Banner>}
        <Button title="Continue" onPress={() => setStep(2)} />
      </>}
      {step === 2 && <>
        <Text variant="title">How fares work</Text>
        {[
          ["speedometer", "A GPS meter runs only while the car is moving."],
          ["pause-circle", "Brief traffic-light stops are free of interruptions; long stops pause the meter."],
          ["cash", "The fare is calculated by VPrime — no negotiating with drivers."],
          ["location", "We'll ask for location access to find drivers near you."],
        ].map(([i, t]) => <View key={t} style={{ flexDirection: "row", gap: 12 }}><Ionicons name={i as never} size={22} color={colors.primaryDeep} /><Text style={{ flex: 1 }}>{t}</Text></View>)}
        <Button title={mode === "passenger" ? "Start riding" : "Continue to driver registration"} onPress={finish} loading={busy} />
      </>}
      {step > 0 && <Button title="Back" variant="ghost" onPress={() => setStep(step - 1)} />}
    </Screen>
  );
}
