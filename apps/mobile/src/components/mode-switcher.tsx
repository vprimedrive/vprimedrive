import { Ionicons } from "@expo/vector-icons";
import { colors } from "@vprime/core";
import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { Alert, Pressable, View } from "react-native";
import { rpc } from "@/lib/supabase";
import { useAppContext } from "@/providers/session";
import { Text } from "./ui";

/** One account, two modes. Driver mode is gated by server-side approval. */
export function ModeSwitcher({ compact }: { compact?: boolean }) {
  const { data: ctx } = useAppContext();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  if (!ctx) return null;
  const mode = ctx.profile.active_mode;
  const driverStatus = ctx.driver?.status as string | undefined;

  async function switchTo(target: "passenger" | "driver") {
    if (target === "driver" && driverStatus !== "approved") {
      if (!driverStatus || driverStatus === "incomplete" || driverStatus === "rejected") return router.push("/driver-register");
      return router.push("/driver-status");
    }
    setBusy(true);
    try {
      await rpc("set_active_mode", { p_mode: target });
      await qc.invalidateQueries({ queryKey: ["context"] });
      router.replace(target === "driver" ? "/(driver)" : "/(passenger)");
    } catch (e) { Alert.alert("Can't switch mode", (e as Error).message); } finally { setBusy(false); }
  }

  if (compact) {
    const other = mode === "driver" ? "passenger" : "driver";
    return (
      <Pressable onPress={() => switchTo(other)} disabled={busy} style={{ flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: colors.white, borderRadius: 999, paddingHorizontal: 12, height: 36, shadowColor: "#000", shadowOpacity: 0.08, shadowRadius: 8, elevation: 3 }}>
        <Ionicons name={mode === "driver" ? "car-sport" : "person"} size={15} color={colors.dark} />
        <Text variant="label" style={{ fontSize: 13 }}>{mode === "driver" ? "Driver" : "Passenger"}</Text>
        <Ionicons name="swap-horizontal" size={15} color={colors.primaryDeep} />
      </Pressable>
    );
  }

  return (
    <View style={{ gap: 10 }}>
      <Text variant="caption" style={{ fontWeight: "700" }}>CURRENT MODE: {mode.toUpperCase()}</Text>
      <View style={{ flexDirection: "row", backgroundColor: colors.white, borderRadius: 16, padding: 4, borderWidth: 1, borderColor: colors.line }}>
        {(["passenger", "driver"] as const).map((m) => (
          <Pressable key={m} onPress={() => m !== mode && switchTo(m)} disabled={busy}
            style={{ flex: 1, height: 44, borderRadius: 12, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 6, backgroundColor: m === mode ? colors.dark : "transparent" }}>
            <Ionicons name={m === "driver" ? "car-sport-outline" : "person-outline"} size={17} color={m === mode ? colors.primary : colors.dark} />
            <Text variant="label" style={{ color: m === mode ? colors.white : colors.dark }}>{m === "driver" ? "Driver mode" : "Passenger mode"}</Text>
            {m === "driver" && driverStatus !== "approved" && <Ionicons name="lock-closed" size={13} color={colors.muted} />}
          </Pressable>
        ))}
      </View>
      {mode === "passenger" && driverStatus !== "approved" && (
        <Text variant="caption">{!driverStatus || driverStatus === "incomplete" ? "Register as a driver to unlock Driver mode." : driverStatus === "pending_review" ? "Your driver application is under review." : `Driver status: ${driverStatus.replace("_", " ")}.`}</Text>
      )}
    </View>
  );
}
