import AsyncStorage from "@react-native-async-storage/async-storage";

/** Remembers which intros/tours a visitor has already seen on this device. */
const KEY = (id: string) => `waka.seen.${id}`;
export async function hasSeen(id: string) {
  try { return (await AsyncStorage.getItem(KEY(id))) === "1"; } catch { return false; }
}
export async function markSeen(id: string) {
  try { await AsyncStorage.setItem(KEY(id), "1"); } catch {}
}
/** Replay every intro and tour (Profile → "How WAKA works"). */
export async function resetTours() {
  try {
    const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith("waka.seen."));
    await AsyncStorage.multiRemove(keys);
  } catch {}
}
