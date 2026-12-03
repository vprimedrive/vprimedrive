import { Alert, ScrollView, Share, Switch, View } from 'react-native';
import { router } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import type { MeUser } from '@gist/shared';
import { api } from '@/api/client';
import { useAuth } from '@/store/auth';
import { useSettings } from '@/store/settings';
import { Avatar, Button, Card, Row, Screen, Text } from '@/components/ui';
import { space, useTheme } from '@/theme';

const tierLabel = ['Tier 0 · phone only', 'Tier 1 · basic', 'Tier 2 · verified ID', 'Tier 3 · fully verified'];

export default function MeScreen() {
  const t = useTheme();
  const cached = useAuth((s) => s.user);
  const theme = useSettings((s) => s.theme);
  const me = useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      const r = await api<{ user: MeUser }>('/v1/me');
      useAuth.getState().setUser(r.user);
      return r.user;
    },
    initialData: cached ?? undefined,
  });
  const u = me.data;
  if (!u) return null;

  const logout = () =>
    Alert.alert('Log out?', 'You will need your phone number and a code to log back in.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Log out', style: 'destructive',
        onPress: async () => {
          await api('/v1/auth/logout', { method: 'POST' }).catch(() => {});
          await useAuth.getState().clear();
          router.replace('/');
        },
      },
    ]);

  return (
    <Screen padded={false}>
      <ScrollView contentContainerStyle={{ padding: space(5), gap: space(4) }}>
        <Text variant="title">Me</Text>
        <Card>
          <Row>
            <Avatar name={u.displayName} size={56} />
            <View style={{ flex: 1 }}>
              <Text variant="heading">{u.displayName}</Text>
              <Text variant="muted">@{u.username}</Text>
              <Text variant="small">{tierLabel[u.kycTier]}</Text>
            </View>
          </Row>
          {u.shareLink ? (
            <View style={{ flexDirection: 'row', gap: space(2), marginTop: space(2) }}>
              <Button title="Copy link" variant="secondary" style={{ flex: 1 }} onPress={() => Clipboard.setStringAsync(u.shareLink!)} />
              <Button title="Share" variant="secondary" style={{ flex: 1 }} onPress={() => Share.share({ message: `Chat or pay me on Gist: ${u.shareLink}` })} />
            </View>
          ) : null}
        </Card>

        <Card>
          <Row onPress={() => router.push('/settings/profile')}>
            <Ionicons name="create-outline" size={22} color={t.text} />
            <Text style={{ flex: 1 }}>Edit profile & privacy</Text>
            <Ionicons name="chevron-forward" size={18} color={t.textMuted} />
          </Row>
          <Row onPress={() => router.push('/settings/sessions')}>
            <Ionicons name="phone-portrait-outline" size={22} color={t.text} />
            <Text style={{ flex: 1 }}>Logged-in devices</Text>
            <Ionicons name="chevron-forward" size={18} color={t.textMuted} />
          </Row>
          <Row>
            <Ionicons name="moon-outline" size={22} color={t.text} />
            <Text style={{ flex: 1 }}>Dark mode</Text>
            <Switch
              value={theme === 'dark' || (theme === 'system' && t.mode === 'dark')}
              onValueChange={(on) => useSettings.getState().setTheme(on ? 'dark' : 'light')}
              accessibilityLabel="Dark mode"
            />
          </Row>
        </Card>
        <Button title="Log out" variant="danger" onPress={logout} />
        <Text variant="small" style={{ textAlign: 'center' }}>Prototype · test mode · no real money</Text>
      </ScrollView>
    </Screen>
  );
}
