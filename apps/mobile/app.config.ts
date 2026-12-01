import type { ExpoConfig } from "expo/config";

// Build-time config. Public values only — never put secrets here.
const config: ExpoConfig = {
  name: "VPrime Drive",
  slug: "vprimedrive",
  version: "1.0.0",
  orientation: "portrait",
  icon: "./assets/images/icon.png",
  scheme: "vprimedrive",
  userInterfaceStyle: "light",
  ios: {
    bundleIdentifier: "app.vprime.drive",
    supportsTablet: false,
    infoPlist: {
      NSLocationWhenInUseUsageDescription: "VPrime Drive uses your location to find nearby drivers, set your pickup point and run the GPS fare meter during trips.",
      NSLocationAlwaysAndWhenInUseUsageDescription: "Drivers share location during trips so passengers can track the ride and the fare meter stays accurate.",
      NSCameraUsageDescription: "Take photos of your driving documents and vehicle.",
      NSPhotoLibraryUsageDescription: "Upload your profile photo, documents and vehicle photos.",
    },
    config: { googleMapsApiKey: process.env.GOOGLE_MAPS_IOS_KEY },
  },
  android: {
    package: "app.vprime.drive",
    adaptiveIcon: {
      backgroundColor: "#06CF9C",
      foregroundImage: "./assets/images/android-icon-foreground.png",
      backgroundImage: "./assets/images/android-icon-background.png",
      monochromeImage: "./assets/images/android-icon-monochrome.png",
    },
    permissions: ["ACCESS_FINE_LOCATION", "ACCESS_COARSE_LOCATION", "CAMERA"],
    config: { googleMaps: { apiKey: process.env.GOOGLE_MAPS_ANDROID_KEY } },
  },
  web: { output: "single", favicon: "./assets/images/favicon.png" },
  plugins: [
    "expo-router",
    ["expo-splash-screen", { backgroundColor: "#06CF9C", image: "./assets/images/splash-icon.png", imageWidth: 96 }],
    ["expo-location", { locationWhenInUsePermission: "VPrime Drive uses your location to find nearby drivers and run the GPS fare meter." }],
    ["expo-notifications", { color: "#06CF9C" }],
    ["expo-image-picker", { photosPermission: "Upload your profile photo, documents and vehicle photos.", cameraPermission: "Take photos of your documents and vehicle." }],
  ],
  experiments: { typedRoutes: false, reactCompiler: true },
  extra: { eas: { projectId: process.env.EAS_PROJECT_ID } },
};

export default config;
