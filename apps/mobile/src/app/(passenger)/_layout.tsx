import { Ionicons } from "@expo/vector-icons";
import { colors } from "@vprime/core";
import { Tabs } from "expo-router";

export default function PassengerTabs() {
  return (
    <Tabs screenOptions={{
      headerShown: false, tabBarActiveTintColor: colors.dark, tabBarInactiveTintColor: colors.muted,
      tabBarStyle: { borderTopColor: colors.line, height: 64, paddingTop: 6 }, tabBarLabelStyle: { fontWeight: "600", fontSize: 11.5 },
    }}>
      <Tabs.Screen name="index" options={{ title: "Home", tabBarIcon: ({ color, focused }) => <Ionicons name={focused ? "home" : "home-outline"} size={22} color={focused ? colors.primaryDeep : (color as string)} /> }} />
      <Tabs.Screen name="trips" options={{ title: "Trips", tabBarIcon: ({ color, focused }) => <Ionicons name={focused ? "time" : "time-outline"} size={22} color={focused ? colors.primaryDeep : (color as string)} /> }} />
      <Tabs.Screen name="payments" options={{ title: "Payments", tabBarIcon: ({ color, focused }) => <Ionicons name={focused ? "wallet" : "wallet-outline"} size={22} color={focused ? colors.primaryDeep : (color as string)} /> }} />
      <Tabs.Screen name="profile" options={{ title: "Profile", tabBarIcon: ({ color, focused }) => <Ionicons name={focused ? "person" : "person-outline"} size={22} color={focused ? colors.primaryDeep : (color as string)} /> }} />
    </Tabs>
  );
}
