import { colors } from "@waka/core";
import { DefaultTheme, Stack, ThemeProvider } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { SessionProvider } from "@/providers/session";
// Registers the background location task at startup (required by TaskManager).
import "@/lib/background-location";
import "@/lib/web-alert";

SplashScreen.preventAutoHideAsync().catch(() => {});

const theme = { ...DefaultTheme, colors: { ...DefaultTheme.colors, background: colors.background, primary: colors.primary, text: colors.dark, card: colors.white } };

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <SessionProvider>
          <ThemeProvider value={theme}>
            <StatusBar style="dark" />
            <Stack screenOptions={{ headerShadowVisible: false, headerTitleStyle: { fontWeight: "700" }, headerTintColor: colors.dark, headerBackButtonDisplayMode: "minimal", contentStyle: { backgroundColor: colors.background } }}>
              <Stack.Screen name="index" options={{ headerShown: false }} />
              <Stack.Screen name="(auth)" options={{ headerShown: false }} />
              <Stack.Screen name="(passenger)" options={{ headerShown: false }} />
              <Stack.Screen name="(driver)" options={{ headerShown: false }} />
              <Stack.Screen name="book" options={{ title: "Where to?", presentation: "modal" }} />
              <Stack.Screen name="ride-options" options={{ title: "Choose your ride" }} />
              <Stack.Screen name="ride/[requestId]" options={{ headerShown: false, gestureEnabled: false }} />
              <Stack.Screen name="trip/[id]" options={{ headerShown: false, gestureEnabled: false }} />
              <Stack.Screen name="pay/[tripId]" options={{ title: "Payment" }} />
              <Stack.Screen name="trip-details/[id]" options={{ title: "Trip details" }} />
              <Stack.Screen name="driver-register" options={{ title: "Become a driver" }} />
              <Stack.Screen name="driver-status" options={{ title: "Verification" }} />
              <Stack.Screen name="vehicle" options={{ title: "Vehicle" }} />
              <Stack.Screen name="withdraw" options={{ title: "Withdraw earnings" }} />
              <Stack.Screen name="saved-places" options={{ title: "Saved places" }} />
              <Stack.Screen name="family" options={{ title: "Family & friends" }} />
              <Stack.Screen name="my-drivers" options={{ title: "My drivers" }} />
              <Stack.Screen name="messages" options={{ title: "Messages" }} />
              <Stack.Screen name="chat/[id]" options={{ title: "Chat" }} />
              <Stack.Screen name="payment-methods" options={{ title: "Payment methods" }} />
              <Stack.Screen name="ratings" options={{ title: "Ratings & reviews" }} />
              <Stack.Screen name="support" options={{ title: "Help & support" }} />
              <Stack.Screen name="notifications" options={{ title: "Notifications" }} />
              <Stack.Screen name="edit-profile" options={{ title: "Edit profile" }} />
              <Stack.Screen name="dev" options={{ title: "Developer tools", presentation: "modal" }} />
            </Stack>
          </ThemeProvider>
        </SessionProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
