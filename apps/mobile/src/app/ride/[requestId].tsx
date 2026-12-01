import { Ionicons } from "@expo/vector-icons";
import { colors } from "@vprime/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef } from "react";
import { Alert, Animated, Easing, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { DevDriverOffers } from "@/components/dev-panel";
import { Banner, Button, StatusChip, Text } from "@/components/ui";
import { DEV_TOOLS } from "@/lib/config";
import { rpc } from "@/lib/supabase";

/** Searching for a driver. Never spins forever: the server ends the search with a clear outcome. */
export default function FindingDriver() {
  const { requestId } = useLocalSearchParams<{ requestId: string }>();
  const qc = useQueryClient();
  const status = useQuery({
    queryKey: ["request", requestId],
    queryFn: () => rpc("get_ride_request_status", { p_request_id: requestId }),
    refetchInterval: (q) => (q.state.data?.status === "searching" ? 2500 : false),
  });
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(pulse, { toValue: 1, duration: 1600, easing: Easing.out(Easing.ease), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  useEffect(() => {
    if (status.data?.status === "accepted" && status.data.trip_id) {
      qc.invalidateQueries({ queryKey: ["context"] });
      router.replace(`/trip/${status.data.trip_id}`);
    }
  }, [status.data, qc]);

  const s = status.data?.status ?? "searching";
  async function cancel() {
    try { await rpc("cancel_ride_request", { p_request_id: requestId, p_reason: "Cancelled while searching" }); } catch (e) { Alert.alert("Error", (e as Error).message); }
    qc.invalidateQueries({ queryKey: ["context"] });
    router.replace("/(passenger)");
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.white, padding: 24, justifyContent: "space-between" }}>
      <View style={{ alignItems: "center", marginTop: 60, gap: 18 }}>
        {s === "searching" ? (
          <View style={{ width: 160, height: 160, alignItems: "center", justifyContent: "center" }}>
            <Animated.View style={{ position: "absolute", width: 160, height: 160, borderRadius: 80, backgroundColor: colors.primary, opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0] }), transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }] }} />
            <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: colors.dark, alignItems: "center", justifyContent: "center" }}><Ionicons name="car-sport" size={32} color={colors.primary} /></View>
          </View>
        ) : <Ionicons name={s === "no_drivers" ? "sad-outline" : "close-circle-outline"} size={80} color={colors.muted} />}
        <StatusChip status={s} />
        <Text variant="title" style={{ textAlign: "center" }}>
          {s === "searching" ? "Finding your driver" : s === "no_drivers" ? "No drivers available" : s === "cancelled" ? "Request cancelled" : "Request ended"}
        </Text>
        <Text style={{ textAlign: "center", maxWidth: 300 }}>
          {s === "searching" ? `We've sent your request to ${status.data?.attempts ?? 0} nearby driver${status.data?.attempts === 1 ? "" : "s"}. Requests expire automatically and move to the next driver.`
            : s === "no_drivers" ? "Every nearby driver is busy or didn't respond. Please try again in a few minutes — you haven't been charged." : "You haven't been charged."}
        </Text>
        {status.error && <Banner tone="danger">{(status.error as Error).message}</Banner>}
      </View>
      <View style={{ gap: 12 }}>
        {DEV_TOOLS && s === "searching" && <DevDriverOffers requestId={requestId} />}
        {s === "searching" ? <Button title="Cancel request" variant="outline" onPress={cancel} />
          : <>
            <Button title="Try again" onPress={() => router.replace("/ride-options")} />
            <Button title="Back to home" variant="ghost" onPress={() => router.replace("/(passenger)")} />
          </>}
      </View>
    </SafeAreaView>
  );
}
