import { Alert, FlatList, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { DeviceSession } from '@gist/shared';
import { api } from '@/api/client';
import { Button, EmptyState, Row, Text } from '@/components/ui';
import { space, useTheme } from '@/theme';

export default function SessionsScreen() {
  const t = useTheme();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['sessions'], queryFn: () => api<{ sessions: DeviceSession[] }>('/v1/me/sessions').then((r) => r.sessions) });
  const revoke = useMutation({
    mutationFn: (id: string) => api(`/v1/me/sessions/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['sessions'] }),
  });
  const confirm = (s: DeviceSession) =>
    Alert.alert('Log out this device?', s.deviceName ?? 'Unknown device', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Log out', style: 'destructive', onPress: () => revoke.mutate(s.id) },
    ]);

  return (
    <FlatList
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={{ padding: space(5) }}
      data={q.data ?? []}
      keyExtractor={(s) => s.id}
      ListEmptyComponent={q.isLoading ? undefined : <EmptyState title="No devices" />}
      ItemSeparatorComponent={() => <View style={{ height: 1, backgroundColor: t.border }} />}
      renderItem={({ item: s }) => (
        <Row>
          <View style={{ flex: 1, gap: 2 }}>
            <Text>{s.deviceName ?? 'Unknown device'}{s.current ? '  · this phone' : ''}</Text>
            <Text variant="small">{s.platform} · last active {new Date(s.lastSeenAt).toLocaleString()}</Text>
            {s.newDeviceUntil ? <Text variant="small" style={{ color: t.warning }}>New device: payments capped at ₦20,000 until {new Date(s.newDeviceUntil).toLocaleString()}</Text> : null}
          </View>
          {!s.current ? <Button title="Log out" variant="secondary" onPress={() => confirm(s)} /> : null}
        </Row>
      )}
    />
  );
}
