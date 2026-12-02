import "react-native-url-polyfill/auto";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createClient } from "@supabase/supabase-js";
import { AppState, Platform } from "react-native";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "./config";

export const supabase = createClient(SUPABASE_URL || "http://localhost:54321", SUPABASE_ANON_KEY || "missing-key", {
  auth: {
    storage: Platform.OS === "web" && typeof window === "undefined" ? undefined : AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

// Refresh tokens only while the app is in the foreground.
AppState.addEventListener("change", (state) => {
  if (state === "active") supabase.auth.startAutoRefresh();
  else supabase.auth.stopAutoRefresh();
});

/** Call an RPC and throw a readable Error on failure. */
export async function rpc<T = any>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

/** Payment actions are served by the single `payments` edge function. */
const PAYMENT_ACTIONS = new Set(["payments-initialize", "payments-verify", "payments-add-card", "payments-refund", "wallet-topup", "payout-account", "payouts-process"]);

export async function invoke<T = any>(fn: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(PAYMENT_ACTIONS.has(fn) ? `payments/${fn}` : fn, { body });
  if (error) {
    let message = error.message;
    try {
      const ctx = (error as { context?: Response }).context;
      if (ctx?.json) message = (await ctx.json()).error ?? message;
    } catch {}
    const e = new Error(message) as Error & { status?: number };
    e.status = (error as { context?: Response }).context?.status;
    throw e;
  }
  return data as T;
}
