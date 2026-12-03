import { useState } from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { maskPhone, type AuthTokens, type MeUser } from '@gist/shared';
import { api, ApiError } from '@/api/client';
import { useAuth } from '@/store/auth';
import { getDevice } from '@/lib/device';
import { Button, Input, Screen, Text } from '@/components/ui';
import { space } from '@/theme';

export default function OtpScreen() {
  const { phone } = useLocalSearchParams<{ phone: string }>();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const verify = async (value = code) => {
    setError(null);
    setLoading(true);
    try {
      const device = await getDevice();
      const r = await api<{ tokens: AuthTokens; user: MeUser; needsUsername: boolean; needsPin: boolean }>(
        '/v1/auth/otp/verify', { method: 'POST', body: { phone, code: value, device }, auth: false },
      );
      await useAuth.getState().setSession(r.tokens, r.user);
      router.replace(r.needsUsername ? '/(auth)/username' : r.needsPin ? '/(auth)/pin' : '/(tabs)/chats');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong.');
      setCode('');
    } finally {
      setLoading(false);
    }
  };

  const resend = async () => {
    try {
      await api('/v1/auth/otp/request', { method: 'POST', body: { phone }, auth: false });
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not resend.');
    }
  };

  return (
    <Screen>
      <View style={{ gap: space(5), marginTop: space(8), flex: 1 }}>
        <View style={{ gap: space(2) }}>
          <Text variant="title">Enter the code</Text>
          <Text variant="muted">Sent to {phone ? maskPhone(phone) : 'your phone'}. In test mode the code is 123456.</Text>
        </View>
        <Input
          placeholder="••••••"
          keyboardType="number-pad"
          autoFocus
          maxLength={6}
          value={code}
          textContentType="oneTimeCode"
          autoComplete="sms-otp"
          onChangeText={(v) => {
            const digits = v.replace(/\D/g, '');
            setCode(digits);
            if (digits.length === 6) void verify(digits);
          }}
          style={{ fontSize: 28, letterSpacing: 10, textAlign: 'center' }}
          error={error}
          accessibilityLabel="6-digit code"
        />
        <Button title="Resend code" variant="ghost" onPress={resend} />
        <View style={{ flex: 1 }} />
        <Button title="Continue" onPress={() => verify()} disabled={code.length !== 6} loading={loading} />
      </View>
    </Screen>
  );
}
