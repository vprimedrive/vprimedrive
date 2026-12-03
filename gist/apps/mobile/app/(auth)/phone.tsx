import { useState } from 'react';
import { KeyboardAvoidingView, Platform, View } from 'react-native';
import { router } from 'expo-router';
import { normalizeNgPhone } from '@gist/shared';
import { api, ApiError } from '@/api/client';
import { Button, Input, Screen, Text } from '@/components/ui';
import { space } from '@/theme';

export default function PhoneScreen() {
  const [phone, setPhone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const valid = !!normalizeNgPhone(phone);

  const submit = async () => {
    setError(null);
    setLoading(true);
    try {
      await api('/v1/auth/otp/request', { method: 'POST', body: { phone }, auth: false });
      router.push({ pathname: '/(auth)/otp', params: { phone: normalizeNgPhone(phone)! } });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Screen>
      <KeyboardAvoidingView style={{ flex: 1, gap: space(5) }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={{ gap: space(2), marginTop: space(8) }}>
          <Text variant="title">What's your number?</Text>
          <Text variant="muted">We'll text you a 6-digit code to confirm it's you.</Text>
        </View>
        <Input
          label="Phone number"
          prefix="+234"
          placeholder="803 123 4567"
          keyboardType="phone-pad"
          autoFocus
          value={phone}
          onChangeText={setPhone}
          error={error}
          maxLength={14}
          accessibilityLabel="Phone number"
        />
        <View style={{ flex: 1 }} />
        <Button title="Send code" onPress={submit} disabled={!valid} loading={loading} />
      </KeyboardAvoidingView>
    </Screen>
  );
}
