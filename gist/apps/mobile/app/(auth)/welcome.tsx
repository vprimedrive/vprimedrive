import { View } from 'react-native';
import { router } from 'expo-router';
import { APP_NAME, APP_TAGLINE } from '@gist/shared';
import { Button, Screen, Text } from '@/components/ui';
import { space, useTheme } from '@/theme';

export default function Welcome() {
  const t = useTheme();
  return (
    <Screen>
      <View style={{ flex: 1, justifyContent: 'center', gap: space(4) }}>
        <Text style={{ fontSize: 48, fontWeight: '800', color: t.primary }}>{APP_NAME}</Text>
        <Text variant="heading">{APP_TAGLINE}</Text>
        <Text variant="muted">
          Chat with your people and send money to anyone by @username. Free, instant, right inside the chat.
        </Text>
      </View>
      <View style={{ gap: space(3) }}>
        <Button title="Get started" onPress={() => router.push('/(auth)/phone')} />
        <Text variant="small" style={{ textAlign: 'center' }}>
          Test mode: no real money moves in this prototype.
        </Text>
      </View>
    </Screen>
  );
}
