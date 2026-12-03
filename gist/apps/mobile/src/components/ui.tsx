import React from 'react';
import {
  ActivityIndicator, Platform, Pressable, StyleSheet, Text as RNText, TextInput, View,
  type PressableProps, type TextInputProps, type TextProps, type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { formatNaira } from '@gist/shared';
import { radius, space, TAP, useTheme } from '../theme';

export function Screen({ children, padded = true, style }: { children: React.ReactNode; padded?: boolean; style?: ViewStyle }) {
  const t = useTheme();
  return (
    <SafeAreaView style={[{ flex: 1, backgroundColor: t.bg }, padded && { padding: space(5) }, style]} edges={['top', 'left', 'right']}>
      {children}
    </SafeAreaView>
  );
}

type Variant = 'title' | 'heading' | 'body' | 'muted' | 'small' | 'label';
export function Text({ variant = 'body', style, ...rest }: TextProps & { variant?: Variant }) {
  const t = useTheme();
  const v = {
    title: { fontSize: 28, fontWeight: '700' as const, color: t.text },
    heading: { fontSize: 20, fontWeight: '600' as const, color: t.text },
    body: { fontSize: 16, color: t.text },
    muted: { fontSize: 15, color: t.textMuted },
    small: { fontSize: 13, color: t.textMuted },
    label: { fontSize: 14, fontWeight: '600' as const, color: t.textMuted },
  }[variant];
  return <RNText style={[v, style]} {...rest} />;
}

export function Button({
  title, onPress, loading, disabled, variant = 'primary', style, ...rest
}: PressableProps & { title: string; loading?: boolean; variant?: 'primary' | 'secondary' | 'danger' | 'ghost'; style?: ViewStyle }) {
  const t = useTheme();
  const bg = { primary: t.primary, secondary: t.surface, danger: t.danger, ghost: 'transparent' }[variant];
  const fg = { primary: t.onPrimary, secondary: t.text, danger: t.mode === 'dark' ? '#2A0606' : '#FFFFFF', ghost: t.primary }[variant];
  const off = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: !!loading }}
      onPress={onPress}
      disabled={off}
      style={({ pressed }) => [
        { minHeight: TAP, borderRadius: radius.md, backgroundColor: bg, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space(5) },
        (pressed || off) && { opacity: off ? 0.5 : 0.8 },
        style,
      ]}
      {...rest}
    >
      {loading ? <ActivityIndicator color={fg} /> : <RNText style={{ color: fg, fontSize: 16, fontWeight: '600' }}>{title}</RNText>}
    </Pressable>
  );
}

export const Input = React.forwardRef<React.ComponentRef<typeof TextInput>, TextInputProps & { label?: string; error?: string | null; hint?: string | null; prefix?: string }>(
  function Input({ label, error, hint, prefix, style, ...rest }, ref) {
    const t = useTheme();
    return (
      <View style={{ gap: space(1.5) }}>
        {label ? <Text variant="label">{label}</Text> : null}
        <View style={[styles.inputWrap, { borderColor: error ? t.danger : t.border, backgroundColor: t.surface }]}>
          {prefix ? <RNText style={{ color: t.textMuted, fontSize: 17, marginRight: 4 }}>{prefix}</RNText> : null}
          <TextInput ref={ref} placeholderTextColor={t.textMuted} style={[{ flex: 1, fontSize: 17, color: t.text, minHeight: TAP }, Platform.OS === 'web' && ({ outlineStyle: 'none' } as object), style]} {...rest} />
        </View>
        {error ? <Text variant="small" style={{ color: t.danger }}>{error}</Text> : hint ? <Text variant="small">{hint}</Text> : null}
      </View>
    );
  },
);

/** Money is always unmistakable: big, ₦, thousand separators. */
export function Money({ kobo, size = 32, hidden, color }: { kobo: number; size?: number; hidden?: boolean; color?: string }) {
  const t = useTheme();
  return (
    <RNText accessibilityLabel={hidden ? 'Balance hidden' : formatNaira(kobo)} style={{ fontSize: size, fontWeight: '700', color: color ?? t.text, fontVariant: ['tabular-nums'] }}>
      {hidden ? '₦ ••••••' : formatNaira(kobo)}
    </RNText>
  );
}

export function Card({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  const t = useTheme();
  return <View style={[{ backgroundColor: t.card, borderRadius: radius.lg, padding: space(4), borderWidth: 1, borderColor: t.border }, style]}>{children}</View>;
}

export function Row({ children, style, onPress }: { children: React.ReactNode; style?: ViewStyle; onPress?: () => void }) {
  const t = useTheme();
  const inner = <View style={[{ flexDirection: 'row', alignItems: 'center', minHeight: TAP + 8, paddingVertical: space(2), gap: space(3) }, style]}>{children}</View>;
  return onPress ? <Pressable onPress={onPress} android_ripple={{ color: t.border }} accessibilityRole="button">{inner}</Pressable> : inner;
}

export function Avatar({ name, size = 44 }: { name: string; size?: number }) {
  const t = useTheme();
  const initials = name.replace(/^@/, '').split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase();
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: t.primary + '22', alignItems: 'center', justifyContent: 'center' }}>
      <RNText style={{ color: t.primary, fontWeight: '700', fontSize: size * 0.38 }}>{initials || '?'}</RNText>
    </View>
  );
}

export function EmptyState({ title, body, action }: { title: string; body?: string; action?: React.ReactNode }) {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: space(8), gap: space(3) }}>
      <Text variant="heading" style={{ textAlign: 'center' }}>{title}</Text>
      {body ? <Text variant="muted" style={{ textAlign: 'center' }}>{body}</Text> : null}
      {action}
    </View>
  );
}

const styles = StyleSheet.create({
  inputWrap: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: radius.md, paddingHorizontal: space(4) },
});
