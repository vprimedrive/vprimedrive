import { storage } from './storage';
import * as Crypto from 'expo-crypto';
import * as Device from 'expo-device';
import { Platform } from 'react-native';

const KEY = 'gist.deviceId';
let cached: string | null = null;

/** A stable per-install id. The server uses it for device sessions and the new-device payment cap. */
export async function getDevice() {
  if (!cached) {
    cached = await storage.get(KEY);
    if (!cached) {
      cached = Crypto.randomUUID();
      await storage.set(KEY, cached);
    }
  }
  const platform = Platform.OS === 'android' || Platform.OS === 'ios' || Platform.OS === 'web' ? Platform.OS : 'other';
  return {
    deviceId: cached,
    deviceName: [Device.manufacturer, Device.modelName].filter(Boolean).join(' ') || 'Phone',
    platform,
  };
}
