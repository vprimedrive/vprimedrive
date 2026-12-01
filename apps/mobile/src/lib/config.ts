export const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? "";
export const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? "";
export const isConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

/** Developer tools are compiled in only for dev builds or when explicitly enabled. */
export const DEV_TOOLS = __DEV__ || process.env.EXPO_PUBLIC_ENABLE_DEV_TOOLS === "true";

/** Demo location: Eko Hotel, Victoria Island, Lagos. */
export const DEMO_LOCATION = { lat: 6.4281, lng: 3.4216 };
export const DEMO_ACCOUNTS = [
  { email: "chioma@vprime.test", label: "Chioma (passenger)" },
  { email: "tunde@vprime.test", label: "Tunde (passenger)" },
  { email: "musa@vprime.test", label: "Musa (approved driver)" },
  { email: "ngozi@vprime.test", label: "Ngozi (approved driver)" },
  { email: "dayo@vprime.test", label: "Dayo (passenger + driver)" },
  { email: "kelechi@vprime.test", label: "Kelechi (pending driver)" },
];
export const DEMO_PASSWORD = "VPrime123!";
