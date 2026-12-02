import { colors } from "@waka/core";
import { Image } from "expo-image";
import { Redirect } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { Banner, Button, Screen, Text } from "@/components/ui";
import { isConfigured } from "@/lib/config";
import { hasSeen } from "@/lib/first-run";
import { useAppContext, useSession } from "@/providers/session";
import { supabase } from "@/lib/supabase";

/** Splash → decides where the user belongs. */
export default function Entry() {
  const { session, ready } = useSession();
  const ctx = useAppContext();
  const [introSeen, setIntroSeen] = useState<boolean | null>(null);
  useEffect(() => { hasSeen("intro").then(setIntroSeen); }, []);
  const loading = !ready || introSeen === null || (session && ctx.isLoading);
  useEffect(() => { if (!loading) SplashScreen.hideAsync().catch(() => {}); }, [loading]);

  if (!isConfigured) {
    return (
      <Screen>
        <Text variant="title">WAKA</Text>
        <Banner tone="warning" title="Backend not configured">Copy apps/mobile/.env.example to .env and set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY, then restart Expo.</Banner>
      </Screen>
    );
  }
  if (loading) return <Splash />;
  if (!session) return <Redirect href={introSeen ? "/welcome" : "/intro"} />;
  if (ctx.error) {
    return (
      <Screen>
        <Banner tone="danger" title="Could not reach WAKA">{ctx.error.message}</Banner>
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
    <View style={{ flex: 1, backgroundColor: colors.white, alignItems: "center", justifyContent: "center" }}>
      <Image source={require("../../assets/images/logo.png")} style={{ width: 220, height: 175 }} contentFit="contain" accessibilityLabel="WAKA" />
      <Text style={{ color: colors.muted, marginTop: 12 }}>Move smarter. Pay fairly.</Text>
    </View>
  );
}
