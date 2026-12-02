// @ts-ignore Node built-in; app.config.ts is evaluated by Expo in Node.
import { existsSync } from "fs";
import type { ExpoConfig } from "expo/config";

// Build-time config. Public values only — never put secrets here.
// EAS project (public identifier): https://expo.dev/accounts/vprimedigitalz/projects/waka
const EAS_PROJECT_ID = process.env.EAS_PROJECT_ID ?? "eb134477-ee04-4ae0-af76-2327b07a8389";

const config: ExpoConfig = {
  owner: "vprimedigitalz",
  name: "WAKA",
  slug: "waka",
  version: "1.0.0",
  orientation: "portrait",
  icon: "./assets/images/icon.png",
  scheme: "waka",
  userInterfaceStyle: "light",
  ios: {
    bundleIdentifier: "app.waka.mobile",
    supportsTablet: false,
    infoPlist: {
      NSLocationWhenInUseUsageDescription: "WAKA uses your location to find nearby drivers, set your pickup point and run the GPS fare meter during trips.",
      NSLocationAlwaysAndWhenInUseUsageDescription: "Drivers share location during trips so passengers can track the ride and the fare meter stays accurate.",
      NSCameraUsageDescription: "Take photos of your driving documents and vehicle.",
      NSPhotoLibraryUsageDescription: "Upload your profile photo, documents and vehicle photos.",
      UIBackgroundModes: ["location", "fetch"],
    },
    config: { googleMapsApiKey: process.env.GOOGLE_MAPS_IOS_KEY },
  },
  android: {
    package: "app.waka.mobile",
    // Firebase config for push (FCM). On EAS it comes from the GOOGLE_SERVICES_JSON file variable;
    // locally from ./google-services.json if present (it's git-ignored).
    ...(process.env.GOOGLE_SERVICES_JSON || existsSync("./google-services.json")
      ? { googleServicesFile: process.env.GOOGLE_SERVICES_JSON ?? "./google-services.json" } : {}),
    adaptiveIcon: {
      backgroundColor: "#FFFFFF",
      foregroundImage: "./assets/images/android-icon-foreground.png",
      backgroundImage: "./assets/images/android-icon-background.png",
      monochromeImage: "./assets/images/android-icon-monochrome.png",
    },
    permissions: ["ACCESS_FINE_LOCATION", "ACCESS_COARSE_LOCATION", "ACCESS_BACKGROUND_LOCATION", "FOREGROUND_SERVICE", "FOREGROUND_SERVICE_LOCATION", "CAMERA"],
    config: { googleMaps: { apiKey: process.env.GOOGLE_MAPS_ANDROID_KEY } },
  },
  web: { output: "single", favicon: "./assets/images/favicon.png" },
  plugins: [
    "expo-router",
    ["expo-splash-screen", { backgroundColor: "#FFFFFF", image: "./assets/images/splash-icon.png", imageWidth: 220 }],
    ["expo-location", {
      locationWhenInUsePermission: "WAKA uses your location to find nearby drivers and run the GPS fare meter.",
      locationAlwaysAndWhenInUsePermission: "Drivers: WAKA keeps sharing your location while you're online or on a trip, even when the app is in the background, so passengers can track you and the fare meter stays accurate.",
      isIosBackgroundLocationEnabled: true, isAndroidBackgroundLocationEnabled: true, isAndroidForegroundServiceEnabled: true,
    }],
    "expo-dev-client",
    ["expo-notifications", { color: "#06CF9C" }],
    ["expo-image-picker", { photosPermission: "Upload your profile photo, documents and vehicle photos.", cameraPermission: "Take photos of your documents and vehicle." }],
  ],
  experiments: { typedRoutes: false, reactCompiler: true },
  // Expo Go and EAS Update: the runtime is the Expo SDK version.
  runtimeVersion: { policy: "sdkVersion" },
  updates: { url: `https://u.expo.dev/${EAS_PROJECT_ID}` },
  extra: { eas: { projectId: EAS_PROJECT_ID } },
};

export default config;
