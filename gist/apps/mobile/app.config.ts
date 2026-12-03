import type { ExpoConfig } from 'expo/config';
// App name, scheme and share domain come from packages/shared/src/app-identity.json (one place).
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { APP_NAME, APP_SCHEME, SHARE_DOMAIN } = require('../../packages/shared/src/app-identity.json');

const config: ExpoConfig = {
  name: APP_NAME,
  slug: 'gist',
  scheme: APP_SCHEME,
  version: '0.1.0',
  orientation: 'portrait',
  userInterfaceStyle: 'automatic',
  android: {
    package: 'me.gist.app',
    intentFilters: [
      { action: 'VIEW', autoVerify: true, data: [{ scheme: 'https', host: SHARE_DOMAIN }], category: ['BROWSABLE', 'DEFAULT'] },
    ],
  },
  ios: { bundleIdentifier: 'me.gist.app', supportsTablet: false, associatedDomains: [`applinks:${SHARE_DOMAIN}`] },
  plugins: ['expo-router', 'expo-secure-store'],
  experiments: { typedRoutes: false },
};
export default config;
