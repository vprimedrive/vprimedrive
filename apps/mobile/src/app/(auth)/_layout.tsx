import { Stack } from "expo-router";
export default function AuthLayout() {
  return <Stack screenOptions={{ headerShadowVisible: false, headerTitle: "", headerBackButtonDisplayMode: "minimal" }}><Stack.Screen name="intro" options={{ headerShown: false, animation: "fade" }} /><Stack.Screen name="welcome" options={{ headerShown: false }} /></Stack>;
}
