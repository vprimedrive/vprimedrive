import { Ionicons } from "@expo/vector-icons";
import { colors } from "@vprime/core";
import { Redirect, Tabs } from "expo-router";
import { LoadingState } from "@/components/ui";
import { useAppContext } from "@/providers/session";

export default function DriverTabs() {
  const { data: ctx, isLoading } = useAppContext();
  if (isLoading) return <LoadingState />;
  // Client-side guard for UX; every driver action is also enforced by the server.
  if (ctx?.driver?.status !== "approved") return <Redirect href="/driver-status" />;
  return (
    <Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: colors.dark, tabBarInactiveTintColor: colors.muted, tabBarStyle: { borderTopColor: colors.line, height: 64, paddingTop: 6 }, tabBarLabelStyle: { fontWeight: "600", fontSize: 11.5 } }}>
      <Tabs.Screen name="index" options={{ title: "Home", tabBarIcon: ({ color, focused }) => <Ionicons name={focused ? "speedometer" : "speedometer-outline"} size={22} color={focused ? colors.primaryDeep : (color as string)} /> }} />
      <Tabs.Screen name="earnings" options={{ title: "Earnings", tabBarIcon: ({ color, focused }) => <Ionicons name={focused ? "cash" : "cash-outline"} size={22} color={focused ? colors.primaryDeep : (color as string)} /> }} />
      <Tabs.Screen name="trips" options={{ title: "Trips", tabBarIcon: ({ color, focused }) => <Ionicons name={focused ? "time" : "time-outline"} size={22} color={focused ? colors.primaryDeep : (color as string)} /> }} />
      <Tabs.Screen name="profile" options={{ title: "Profile", tabBarIcon: ({ color, focused }) => <Ionicons name={focused ? "person" : "person-outline"} size={22} color={focused ? colors.primaryDeep : (color as string)} /> }} />
    </Tabs>
  );
}
