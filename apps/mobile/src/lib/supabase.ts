import AsyncStorage from "@react-native-async-storage/async-storage";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { AppState, Platform } from "react-native";

/**
 * Accounts only (docs/PRODUCT.md, "Accounts"): sign-in and the rider's synced places. Transit data
 * never goes through Supabase; it comes from our own API. The publishable key is meant to ship in
 * apps: what a rider can read or write is decided by row-level security in supabase/migrations.
 */
const URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? "https://uorkjocxpidvafkpksko.supabase.co";
const KEY = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "sb_publishable_4GcVRI6-76MNMGGwu4ApvQ_8CB2BGcu";

/**
 * Null when a build sets an empty key (the app then works as before, with no account option), and
 * while the web app is rendered on the server: AsyncStorage needs `window`, and its throw there
 * stopped Metro altogether.
 */
const serverRender = Platform.OS === "web" && typeof window === "undefined";
export const supabase: SupabaseClient | null =
  KEY && !serverRender
    ? createClient(URL, KEY, {
        auth: {
          storage: AsyncStorage,
          autoRefreshToken: true,
          persistSession: true,
          detectSessionInUrl: false,
          // The email's sign-in link only works on the phone that asked for it (app/auth.tsx).
          flowType: "pkce",
        },
      })
    : null;

// Refresh the sign-in only while the app is open (Supabase's React Native guidance).
if (supabase) {
  AppState.addEventListener("change", (state) => {
    if (state === "active") supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}
