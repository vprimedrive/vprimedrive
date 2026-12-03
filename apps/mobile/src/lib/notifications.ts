import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Notifications from "expo-notifications";
import Constants from "expo-constants";
import { Platform } from "react-native";
import { rpc } from "./supabase";

export const PUSH_OK_KEY = "waka.push.ok";

// While the app is open, realtime already shows each notification (showOnce), so a remote push
// arriving at the same time is not shown again.
Notifications.setNotificationHandler({
  handleNotification: async (n) => {
    const remote = (n.request.trigger as { type?: string } | null)?.type === "push";
    return { shouldShowBanner: !remote, shouldShowList: !remote, shouldPlaySound: !remote, shouldSetBadge: false };
  },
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
    await AsyncStorage.setItem(PUSH_OK_KEY, "1").catch(() => {});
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

const SHOWN_KEY = "waka.notifications.shown";

/**
 * Show a server notification as a phone notification exactly once, whether it arrived
 * through realtime (app open) or the driver's background service poll (app minimised).
 */
export async function showOnce(n: { id: string; type?: string; title: string; body: string; data?: Record<string, unknown> }) {
  try {
    if (Platform.OS === "web") return;
    const shown: string[] = JSON.parse((await AsyncStorage.getItem(SHOWN_KEY)) ?? "[]");
    if (shown.includes(n.id)) return;
    await AsyncStorage.setItem(SHOWN_KEY, JSON.stringify([...shown, n.id].slice(-100)));
    const urgent = ["ride_request", "driver_near", "driver_arrived", "driver_accepted"].includes(n.type ?? "");
    await Notifications.scheduleNotificationAsync({
      content: { title: n.title, body: n.body, data: { ...(n.data ?? {}), notification_id: n.id }, sound: "default",
        ...(urgent ? { priority: Notifications.AndroidNotificationPriority.MAX } : {}) },
      trigger: urgent && Platform.OS === "android" ? { channelId: "ride-requests" } : null,
    });
  } catch {}
}
