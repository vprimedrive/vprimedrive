import { Redirect } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';
import { useAuth } from '@/store/auth';
import { useTheme } from '@/theme';

/** Sends the user to the right place: welcome, finish signup, or the app. */
export default function Index() {
  const { ready, tokens, user } = useAuth();
  const t = useTheme();
  if (!ready) return <View style={{ flex: 1, backgroundColor: t.bg, justifyContent: 'center' }}><ActivityIndicator color={t.primary} /></View>;
  if (!tokens || !user) return <Redirect href="/(auth)/welcome" />;
  if (!user.username) return <Redirect href="/(auth)/username" />;
  if (!user.hasPin) return <Redirect href="/(auth)/pin" />;
  return <Redirect href="/(tabs)/chats" />;
}
