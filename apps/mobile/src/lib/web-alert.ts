import { Alert, Platform, type AlertButton } from "react-native";

/**
 * React Native's Alert.alert does nothing in the browser. For the web build,
 * map it to the browser's alert/confirm dialogs so confirmations
 * ("Start trip?", "Cancel ride?", "Log out?") still work.
 */
if (Platform.OS === "web" && typeof window !== "undefined") {
  Alert.alert = (title: string, message?: string, buttons?: AlertButton[]) => {
    const text = [title, message].filter(Boolean).join("\n\n");
    const actions = (buttons ?? []).filter((b) => b.style !== "cancel");
    if (actions.length === 0) {
      window.alert(text);
      buttons?.[0]?.onPress?.();
      return;
    }
    if (actions.length === 1) {
      if (buttons && buttons.length === 1) { window.alert(text); actions[0].onPress?.(); return; }
      if (window.confirm(`${text}\n\nOK = ${actions[0].text}`)) actions[0].onPress?.();
      else buttons?.find((b) => b.style === "cancel")?.onPress?.();
      return;
    }
    // Several choices: offer them one at a time.
    for (const a of actions) {
      if (window.confirm(`${text}\n\n${a.text}?`)) { a.onPress?.(); return; }
    }
  };
}
