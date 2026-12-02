import { Ionicons } from "@expo/vector-icons";
import { colors, radii } from "@waka/core";
import * as Haptics from "expo-haptics";
import type { ComponentProps, ReactNode } from "react";
import {
  ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text as RNText, TextInput, View,
  type PressableProps, type StyleProp, type TextProps, type TextStyle, type ViewStyle,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export { colors };
export type IconName = ComponentProps<typeof Ionicons>["name"];

// ---------------------------------------------------------------- Typography
type Variant = "display" | "title" | "heading" | "body" | "label" | "caption" | "mono";
const variants: Record<Variant, TextStyle> = {
  display: { fontSize: 40, fontWeight: "800", letterSpacing: -1, color: colors.dark },
  title: { fontSize: 26, fontWeight: "700", letterSpacing: -0.5, color: colors.dark },
  heading: { fontSize: 18, fontWeight: "700", color: colors.dark },
  body: { fontSize: 15, lineHeight: 21, color: colors.ink2 },
  label: { fontSize: 14, fontWeight: "600", color: colors.dark },
  caption: { fontSize: 12.5, lineHeight: 17, color: colors.muted },
  mono: { fontSize: 13, fontFamily: Platform.select({ ios: "Menlo", default: "monospace" }), color: colors.ink2 },
};
export function Text({ variant = "body", style, ...rest }: TextProps & { variant?: Variant }) {
  return <RNText style={[variants[variant], { fontVariant: ["tabular-nums"] }, style]} {...rest} />;
}

// ---------------------------------------------------------------- Layout
export function Screen({ children, scroll = true, padded = true, style, edges }: {
  children: ReactNode; scroll?: boolean; padded?: boolean; style?: StyleProp<ViewStyle>; edges?: Array<"top" | "bottom" | "left" | "right">;
}) {
  const inner = padded ? { padding: 20, paddingBottom: 40, gap: 16 } : undefined;
  return (
    <SafeAreaView edges={edges ?? ["top"]} style={[{ flex: 1, backgroundColor: colors.background }, style]}>
      {scroll ? <ScrollView contentContainerStyle={inner} keyboardShouldPersistTaps="handled">{children}</ScrollView> : <View style={[{ flex: 1 }, inner]}>{children}</View>}
    </SafeAreaView>
  );
}

export function Card({ children, style, onPress, tone = "white" }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; tone?: "white" | "mint" | "dark" }) {
  const bg = tone === "mint" ? colors.mint : tone === "dark" ? colors.dark : colors.white;
  const body = <View style={[styles.card, { backgroundColor: bg, borderColor: tone === "white" ? colors.line : "transparent" }, style]}>{children}</View>;
  if (!onPress) return body;
  return <Pressable onPress={onPress} style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}>{body}</Pressable>;
}

export function Row({ children, style, gap = 12 }: { children: ReactNode; style?: StyleProp<ViewStyle>; gap?: number }) {
  return <View style={[{ flexDirection: "row", alignItems: "center", gap }, style]}>{children}</View>;
}

export function Divider() {
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.line, marginVertical: 4 }} />;
}

// ---------------------------------------------------------------- Buttons
type BtnVariant = "primary" | "dark" | "outline" | "ghost" | "danger" | "onDark";
export function Button({ title, onPress, variant = "primary", loading, disabled, icon, style, size = "lg" }: {
  title: string; onPress?: () => unknown; variant?: BtnVariant; loading?: boolean; disabled?: boolean;
  icon?: IconName; style?: StyleProp<ViewStyle>; size?: "lg" | "md" | "sm";
}) {
  const bg = { primary: colors.primary, dark: colors.dark, outline: colors.white, ghost: "transparent", danger: colors.danger, onDark: "transparent" }[variant];
  const fg = { primary: colors.dark, dark: colors.white, outline: colors.dark, ghost: colors.dark, danger: colors.white, onDark: colors.white }[variant];
  const h = { lg: 54, md: 44, sm: 36 }[size];
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled || loading}
      onPress={() => { if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {}); onPress?.(); }}
      style={({ pressed }) => [{
        height: h, borderRadius: size === "sm" ? 10 : 16, backgroundColor: bg, alignItems: "center", justifyContent: "center",
        flexDirection: "row", gap: 8, paddingHorizontal: 18, opacity: disabled ? 0.45 : pressed ? 0.85 : 1,
        borderWidth: variant === "outline" || variant === "onDark" ? 1 : 0, borderColor: variant === "onDark" ? "rgba(255,255,255,0.3)" : colors.line, transform: [{ scale: pressed ? 0.985 : 1 }],
      }, style]}>
      {loading ? <ActivityIndicator color={fg} /> : <>
        {icon && <Ionicons name={icon} size={size === "sm" ? 16 : 19} color={fg} />}
        <RNText style={{ color: fg, fontWeight: "700", fontSize: size === "sm" ? 13 : 16 }}>{title}</RNText>
      </>}
    </Pressable>
  );
}

export function IconButton({ icon, onPress, label, tone = "white", badge }: { icon: IconName; onPress?: () => void; label: string; tone?: "white" | "dark" | "mint"; badge?: number }) {
  const bg = tone === "dark" ? colors.dark : tone === "mint" ? colors.mint : colors.white;
  return (
    <Pressable accessibilityLabel={label} onPress={onPress} hitSlop={8}
      style={({ pressed }) => [styles.iconBtn, { backgroundColor: bg, opacity: pressed ? 0.8 : 1 }]}>
      <Ionicons name={icon} size={20} color={tone === "dark" ? colors.white : colors.dark} />
      {badge ? <View style={styles.badgeDot}><RNText style={{ color: colors.white, fontSize: 10, fontWeight: "800" }}>{badge > 9 ? "9+" : badge}</RNText></View> : null}
    </Pressable>
  );
}

// ---------------------------------------------------------------- Forms
export function Field({ label, error, hint, ...rest }: ComponentProps<typeof TextInput> & { label: string; error?: string | null; hint?: string }) {
  return (
    <View style={{ gap: 6 }}>
      <Text variant="label">{label}</Text>
      <TextInput placeholderTextColor={colors.muted} style={[styles.input, error ? { borderColor: colors.danger } : null]} {...rest} />
      {error ? <Text variant="caption" style={{ color: colors.danger }}>{error}</Text> : hint ? <Text variant="caption">{hint}</Text> : null}
    </View>
  );
}

export function Chip({ label, selected, onPress, icon }: { label: string; selected?: boolean; onPress?: () => void; icon?: IconName }) {
  return (
    <Pressable onPress={onPress} style={[styles.chip, selected && { backgroundColor: colors.dark, borderColor: colors.dark }]}>
      {icon && <Ionicons name={icon} size={15} color={selected ? colors.white : colors.dark} />}
      <RNText style={{ color: selected ? colors.white : colors.dark, fontWeight: "600", fontSize: 13.5 }}>{label}</RNText>
    </Pressable>
  );
}

// ---------------------------------------------------------------- Status
const STATUS: Record<string, { bg: string; fg: string; label?: string }> = {
  offline: { bg: "#EEF1F0", fg: colors.ink2 }, online: { bg: colors.mint, fg: colors.primaryDeep },
  searching: { bg: colors.warningBg, fg: "#8A5D00" }, driver_assigned: { bg: colors.infoBg, fg: colors.info }, accepted: { bg: colors.infoBg, fg: colors.info, label: "Driver assigned" },
  approaching: { bg: colors.infoBg, fg: colors.info }, arrived: { bg: colors.mint, fg: colors.primaryDeep, label: "Driver arrived" },
  in_progress: { bg: colors.dark, fg: colors.primary }, awaiting_payment: { bg: colors.warningBg, fg: "#8A5D00" },
  completed: { bg: colors.mint, fg: colors.primaryDeep }, cancelled: { bg: "#EEF1F0", fg: colors.muted },
  pending: { bg: colors.warningBg, fg: "#8A5D00" }, success: { bg: colors.mint, fg: colors.primaryDeep, label: "Paid" },
  failed: { bg: colors.dangerBg, fg: colors.danger }, approved: { bg: colors.mint, fg: colors.primaryDeep },
  pending_review: { bg: colors.warningBg, fg: "#8A5D00" }, rejected: { bg: colors.dangerBg, fg: colors.danger },
  suspended: { bg: colors.dangerBg, fg: colors.danger }, incomplete: { bg: "#EEF1F0", fg: colors.ink2 }, paid: { bg: colors.mint, fg: colors.primaryDeep },
  moving: { bg: colors.mint, fg: colors.primaryDeep, label: "Moving · meter running" }, grace: { bg: colors.warningBg, fg: "#8A5D00", label: "Brief stop · meter running" },
  paused: { bg: "#EEF1F0", fg: colors.ink2, label: "Stationary · meter paused" }, idle: { bg: "#EEF1F0", fg: colors.ink2, label: "Waiting for GPS" },
  no_drivers: { bg: colors.dangerBg, fg: colors.danger, label: "No drivers" }, refunded: { bg: colors.infoBg, fg: colors.info },
  processing: { bg: colors.infoBg, fg: colors.info }, approved_payout: { bg: colors.infoBg, fg: colors.info },
  open: { bg: colors.warningBg, fg: "#8A5D00" }, resolved: { bg: colors.mint, fg: colors.primaryDeep },
};
export function StatusChip({ status, label }: { status: string; label?: string }) {
  const s = STATUS[status] ?? { bg: "#EEF1F0", fg: colors.ink2 };
  return (
    <View style={{ alignSelf: "flex-start", backgroundColor: s.bg, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, flexDirection: "row", alignItems: "center", gap: 6 }}>
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: s.fg }} />
      <RNText style={{ color: s.fg, fontSize: 12, fontWeight: "700" }}>{label ?? s.label ?? status.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase())}</RNText>
    </View>
  );
}

export function Banner({ tone = "info", title, children, icon }: { tone?: "info" | "warning" | "danger" | "success"; title?: string; children?: ReactNode; icon?: IconName }) {
  const t = { info: [colors.infoBg, colors.info], warning: [colors.warningBg, "#8A5D00"], danger: [colors.dangerBg, colors.danger], success: [colors.mint, colors.primaryDeep] }[tone];
  return (
    <View style={{ backgroundColor: t[0], borderRadius: radii.md, padding: 14, flexDirection: "row", gap: 10 }}>
      <Ionicons name={icon ?? (tone === "danger" ? "alert-circle" : tone === "success" ? "checkmark-circle" : "information-circle")} size={20} color={t[1]} />
      <View style={{ flex: 1, gap: 2 }}>
        {title && <RNText style={{ color: t[1], fontWeight: "700", fontSize: 14 }}>{title}</RNText>}
        {typeof children === "string" ? <RNText style={{ color: t[1], fontSize: 13.5, lineHeight: 19 }}>{children}</RNText> : children}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------- States
export function LoadingState({ label = "Loading…" }: { label?: string }) {
  return <View style={styles.center}><ActivityIndicator color={colors.primary} size="large" /><Text variant="caption" style={{ marginTop: 12 }}>{label}</Text></View>;
}
export function EmptyState({ icon = "leaf-outline", title, body, action }: { icon?: IconName; title: string; body?: string; action?: ReactNode }) {
  return (
    <View style={[styles.center, { paddingVertical: 48 }]}>
      <View style={styles.emptyIcon}><Ionicons name={icon} size={28} color={colors.primaryDeep} /></View>
      <Text variant="heading" style={{ marginTop: 14, textAlign: "center" }}>{title}</Text>
      {body && <Text style={{ textAlign: "center", marginTop: 6, maxWidth: 300 }}>{body}</Text>}
      {action && <View style={{ marginTop: 18, alignSelf: "stretch" }}>{action}</View>}
    </View>
  );
}
export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <View style={[styles.center, { paddingVertical: 40 }]}>
      <Ionicons name="cloud-offline-outline" size={32} color={colors.danger} />
      <Text variant="heading" style={{ marginTop: 10 }}>Something went wrong</Text>
      <Text style={{ textAlign: "center", marginTop: 4 }}>{error instanceof Error ? error.message : String(error)}</Text>
      {onRetry && <Button title="Try again" variant="outline" size="md" style={{ marginTop: 16 }} onPress={onRetry} />}
    </View>
  );
}

// ---------------------------------------------------------------- Lists
export function ListItem({ icon, title, subtitle, right, onPress, danger }: { icon?: IconName; title: string; subtitle?: string; right?: ReactNode; onPress?: () => void; danger?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={({ pressed }) => [styles.listItem, pressed && { backgroundColor: colors.background }]}>
      {icon && <View style={[styles.listIcon, danger && { backgroundColor: colors.dangerBg }]}><Ionicons name={icon} size={19} color={danger ? colors.danger : colors.dark} /></View>}
      <View style={{ flex: 1 }}>
        <Text variant="label" style={danger ? { color: colors.danger } : undefined}>{title}</Text>
        {subtitle && <Text variant="caption" numberOfLines={2}>{subtitle}</Text>}
      </View>
      {right ?? (onPress ? <Ionicons name="chevron-forward" size={18} color={colors.muted} /> : null)}
    </Pressable>
  );
}

export function SectionTitle({ children, action }: { children: string; action?: ReactNode }) {
  return <Row style={{ justifyContent: "space-between", marginTop: 8 }}><Text variant="caption" style={{ fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.8 }}>{children}</Text>{action}</Row>;
}

export function Avatar({ name, uri, size = 44 }: { name?: string | null; uri?: string | null; size?: number }) {
  const initials = (name ?? "?").split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase();
  if (uri) {
    const { Image } = require("expo-image");
    return <Image source={{ uri }} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.mint }} contentFit="cover" />;
  }
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.mint, alignItems: "center", justifyContent: "center" }}>
      <RNText style={{ color: colors.primaryDeep, fontWeight: "800", fontSize: size * 0.36 }}>{initials}</RNText>
    </View>
  );
}

export function Stars({ value, size = 14 }: { value: number; size?: number }) {
  return <Row gap={3}><Ionicons name="star" size={size} color="#F5B400" /><Text variant="label" style={{ fontSize: size }}>{Number(value ?? 5).toFixed(1)}</Text></Row>;
}

export function KeyValue({ k, v, strong }: { k: string; v: ReactNode; strong?: boolean }) {
  return (
    <Row style={{ justifyContent: "space-between", paddingVertical: 6 }}>
      <Text style={strong ? { fontWeight: "700", color: colors.dark } : undefined}>{k}</Text>
      {typeof v === "string" ? <Text style={{ color: colors.dark, fontWeight: strong ? "800" : "600" }}>{v}</Text> : v}
    </Row>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radii.lg, padding: 16, borderWidth: 1, gap: 10 },
  input: { height: 52, borderRadius: 14, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white, paddingHorizontal: 14, fontSize: 16, color: colors.dark },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 14, height: 36, borderRadius: 999, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white },
  iconBtn: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", shadowColor: "#000", shadowOpacity: 0.08, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 3 },
  badgeDot: { position: "absolute", top: -2, right: -2, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: colors.danger, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  emptyIcon: { width: 64, height: 64, borderRadius: 32, backgroundColor: colors.mint, alignItems: "center", justifyContent: "center" },
  listItem: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 12, paddingHorizontal: 4, borderRadius: 12 },
  listIcon: { width: 38, height: 38, borderRadius: 12, backgroundColor: colors.background, alignItems: "center", justifyContent: "center" },
});
