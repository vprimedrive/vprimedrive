import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import type { MeUser } from '@gist/shared';
import { api, ApiError } from '@/api/client';
import { useAuth } from '@/store/auth';
import { PinPad } from '@/components/PinPad';
import { Screen, Text } from '@/components/ui';
import { space, useTheme } from '@/theme';

export default function SetPinScreen() {
  const t = useTheme();
  const [first, setFirst] = useState<string | null>(null);
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (value.length !== 6) return;
    if (!first) {
      setFirst(value);
      setValue('');
      return;
    }
    if (value !== first) {
      setError("Those PINs don't match. Start again.");
      setFirst(null);
      setValue('');
      return;
    }
    (async () => {
      try {
        await api('/v1/me/pin', { method: 'PUT', body: { pin: value } });
        const me = await api<{ user: MeUser }>('/v1/me');
        useAuth.getState().setUser(me.user);
        router.replace('/(tabs)/chats');
      } catch (e) {
        setError(e instanceof ApiError ? e.message : 'Could not save your PIN.');
        setFirst(null);
        setValue('');
      }
    })();
  }, [value, first]);

  return (
    <Screen>
      <View style={{ gap: space(2), marginTop: space(8), marginBottom: space(10) }}>
        <Text variant="title">{first ? 'Confirm your PIN' : 'Create a transaction PIN'}</Text>
        <Text variant="muted">You'll enter this 6-digit PIN for every payment. It's different from your login. Never share it, not even with us.</Text>
        {error ? <Text variant="small" style={{ color: t.danger }}>{error}</Text> : null}
      </View>
      <PinPad value={value} onChange={(v) => { setError(null); setValue(v); }} />
    </Screen>
  );
}
