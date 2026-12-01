import * as Notifications from "expo-notifications";
import Constants from "expo-constants";
import { Platform } from "react-native";
import { rpc } from "./supabase";

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

/** Registers for Expo push and stores the token. Silently skipped where unsupported. */
export async function registerForPush(): Promise<string | null> {
  try {
    if (Platform.OS === "web") return null;
    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("default", { name: "General", importance: Notifications.AndroidImportance.DEFAULT });
      await Notifications.setNotificationChannelAsync("ride-requests", { name: "Ride requests", importance: Notifications.AndroidImportance.MAX, sound: "default" });
    }
    const { status } = await Notifications.requestPermissionsAsync();
    if (status !== "granted") return null;
    const projectId = Constants.expoConfig?.extra?.eas?.projectId;
    if (!projectId) return null; // push needs an EAS project id; in-app notifications still work
    const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
    await rpc("register_push_token", { p_token: token });
    return token;
  } catch {
    return null;
  }
}

/** Show a local banner for in-app (realtime) notifications. */
export async function showLocal(title: string, body: string, data?: Record<string, unknown>) {
  try {
    if (Platform.OS === "web") return;
    await Notifications.scheduleNotificationAsync({ content: { title, body, data: data ?? {} }, trigger: null });
  } catch {}
}
