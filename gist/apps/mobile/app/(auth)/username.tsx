import { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { normalizeUsername, shareLink, validateUsername, type MeUser } from '@gist/shared';
import { api, ApiError } from '@/api/client';
import { useAuth } from '@/store/auth';
import { useDebounced } from '@/lib/useDebounced';
import { Button, Input, Screen, Text } from '@/components/ui';
import { space, useTheme } from '@/theme';

export default function UsernameScreen() {
  const t = useTheme();
  const [raw, setRaw] = useState('');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const username = normalizeUsername(raw);
  const local = validateUsername(username);
  const debounced = useDebounced(username);

  // Live availability check, only once the local rules pass.
  const check = useQuery({
    queryKey: ['username-check', debounced],
    queryFn: () => api<{ available: boolean; message?: string }>('/v1/usernames/check', { query: { username: debounced }, auth: false }),
    enabled: local.ok && debounced === username,
  });

  const status: { text: string; color: string } | null = !username
    ? null
    : !local.ok
      ? { text: local.message, color: t.danger }
      : check.isFetching || debounced !== username
        ? { text: 'Checking…', color: t.textMuted }
        : check.data?.available
          ? { text: `@${username} is available`, color: t.success }
          : check.data
            ? { text: check.data.message ?? 'Not available', color: t.danger }
            : null;

  const save = async () => {
    setSaving(true);
    setSubmitError(null);
    try {
      const r = await api<{ user: MeUser }>('/v1/me/username', { method: 'PUT', body: { username } });
      useAuth.getState().setUser(r.user);
      router.replace(r.user.hasPin ? '/(tabs)/chats' : '/(auth)/pin');
    } catch (e) {
      setSubmitError(e instanceof ApiError ? e.message : 'Could not save.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen>
      <View style={{ gap: space(5), marginTop: space(8), flex: 1 }}>
        <View style={{ gap: space(2) }}>
          <Text variant="title">Pick your @username</Text>
          <Text variant="muted">One handle to chat, pay and get paid. People find you with it.</Text>
        </View>
        <Input
          prefix="@"
          placeholder="victor"
          autoCapitalize="none"
          autoCorrect={false}
          autoFocus
          maxLength={21}
          value={raw}
          onChangeText={setRaw}
          accessibilityLabel="Username"
        />
        {status ? <Text variant="small" style={{ color: status.color }} accessibilityLiveRegion="polite">{status.text}</Text> : null}
        {submitError ? <Text variant="small" style={{ color: t.danger }}>{submitError}</Text> : null}
        <Text variant="small">3–20 characters: letters, numbers and _. Start with a letter.</Text>
        {local.ok && check.data?.available ? <Text variant="small">Your link: {shareLink(username)}</Text> : null}
        <View style={{ flex: 1 }} />
        <Button title="Continue" onPress={save} disabled={!local.ok || !check.data?.available} loading={saving} />
      </View>
    </Screen>
  );
}
