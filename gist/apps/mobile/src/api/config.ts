import Constants from 'expo-constants';

/**
 * Where the API lives. Set EXPO_PUBLIC_API_URL (e.g. http://192.168.1.10:4000) to override.
 * Otherwise, in development we use the same LAN IP that Expo Go loaded the app from, on port 4000,
 * so a phone on the same Wi-Fi reaches the API on your computer with no setup.
 */
export function apiBaseUrl(): string {
  const env = process.env.EXPO_PUBLIC_API_URL;
  if (env) return env.replace(/\/$/, '');
  const hostUri = Constants.expoConfig?.hostUri; // "192.168.1.10:8081"
  const host = hostUri?.split(':')[0];
  return host ? `http://${host}:4000` : 'http://localhost:4000';
}
