import { colors } from "@vprime/core";
import { Redirect } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { useEffect } from "react";
import { View } from "react-native";
import { Banner, Button, Screen, Text } from "@/components/ui";
import { isConfigured } from "@/lib/config";
import { useAppContext, useSession } from "@/providers/session";
import { supabase } from "@/lib/supabase";

/** Splash → decides where the user belongs. */
export default function Entry() {
  const { session, ready } = useSession();
  const ctx = useAppContext();
  const loading = !ready || (session && ctx.isLoading);
  useEffect(() => { if (!loading) SplashScreen.hideAsync().catch(() => {}); }, [loading]);

  if (!isConfigured) {
    return (
      <Screen>
        <Text variant="title">VPrime Drive</Text>
        <Banner tone="warning" title="Backend not configured">Copy apps/mobile/.env.example to .env and set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY, then restart Expo.</Banner>
      </Screen>
    );
  }
  if (loading) return <Splash />;
  if (!session) return <Redirect href="/welcome" />;
  if (ctx.error) {
    return (
      <Screen>
        <Banner tone="danger" title="Could not reach VPrime">{ctx.error.message}</Banner>
        <Button title="Try again" onPress={() => ctx.refetch()} />
        <Button title="Sign out" variant="ghost" onPress={() => supabase.auth.signOut()} />
      </Screen>
    );
  }
  const c = ctx.data!;
  if (!c.profile.onboarding_completed) return <Redirect href="/onboarding" />;
  if (c.active_trip_id) return <Redirect href={`/trip/${c.active_trip_id}`} />;
  if (c.active_request_id) return <Redirect href={`/ride/${c.active_request_id}`} />;
  if (c.profile.active_mode === "driver" && c.driver?.status === "approved") return <Redirect href="/(driver)" />;
  return <Redirect href="/(passenger)" />;
}

export function Splash() {
  return (
    <View style={{ flex: 1, backgroundColor: colors.primary, alignItems: "center", justifyContent: "center" }}>
      <View style={{ width: 84, height: 84, borderRadius: 26, backgroundColor: colors.dark, alignItems: "center", justifyContent: "center" }}>
        <Text style={{ color: colors.primary, fontSize: 44, fontWeight: "900" }}>V</Text>
      </View>
      <Text style={{ color: colors.dark, fontSize: 24, fontWeight: "800", marginTop: 18 }}>VPrime Drive</Text>
      <Text style={{ color: colors.dark, opacity: 0.7, marginTop: 4 }}>Move smarter. Pay fairly.</Text>
    </View>
  );
}
