import AsyncStorage from "@react-native-async-storage/async-storage";
import { AppState } from "react-native";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { type AccountDoc, readDoc, resolve } from "./account-sync";
import { FREE_PLACES, settingsLoaded, useSettings } from "./store";
import { supabase } from "./supabase";

interface AccountState {
  /** The signed-in rider, or null. */
  userId: string | null;
  email: string | null;
  /** When the synced settings last changed on this phone (epoch ms). */
  changedAt: number;
  /** The account this phone has already merged with; a different one merges afresh. */
  linkedTo: string | null;
  syncedAt: number | null;
  /** Places that didn't fit under the free limit at the last first-time merge. */
  dropped: number;
}

export const useAccount = create<AccountState>()(
  persist(
    (): AccountState => ({ userId: null, email: null, changedAt: 0, linkedTo: null, syncedAt: null, dropped: 0 }),
    {
      name: "twc-account",
      storage: createJSONStorage(() => AsyncStorage),
    },
  ),
);

/** This phone's copy of what an account keeps (lib/account-sync). */
function localDoc(): AccountDoc {
  const s = useSettings.getState();
  return {
    v: 1,
    places: s.savedPlaces,
    trips: s.placeTrips,
    prefs: { locale: s.locale, tpassId: s.tpassId, pinyin: s.pinyin, homeLayout: s.homeLayout },
  };
}

let applying = false;
function apply(doc: AccountDoc) {
  applying = true;
  useSettings.setState({ savedPlaces: doc.places, placeTrips: doc.trips, ...doc.prefs });
  applying = false;
}

let running: Promise<void> | null = null;
/** Pulls the account's copy, keeps whichever is right (lib/account-sync), and pushes if this phone's is. */
export function sync(): Promise<void> {
  running ??= (async () => {
    const client = supabase;
    const { userId, changedAt, linkedTo } = useAccount.getState();
    if (!client || !userId) return;
    await settingsLoaded();
    const { data, error } = await client.from("profiles").select("data, changed_at").eq("id", userId).maybeSingle();
    if (error) throw error;
    const stored = data && readDoc(data.data);
    const cloud = stored ? { doc: stored, changedAt: Date.parse(data.changed_at) } : null;
    const local = localDoc();
    const r = resolve(local, changedAt, cloud, linkedTo !== userId, FREE_PLACES);
    if (r.doc !== local) apply(r.doc);
    const at = r.push ? Math.max(Date.now(), changedAt) : (cloud?.changedAt ?? changedAt);
    if (r.push) {
      const { error: put } = await client
        .from("profiles")
        .upsert({ id: userId, data: r.doc, changed_at: new Date(at).toISOString() });
      if (put) throw put;
    }
    useAccount.setState({
      changedAt: at,
      linkedTo: userId,
      syncedAt: Date.now(),
      ...(linkedTo !== userId && { dropped: r.dropped }),
    });
  })().finally(() => {
    running = null;
  });
  return running;
}

const quietly = () => sync().catch(() => {});

let started = false;
/** Keeps the signed-in rider's places in step with the account. Mounted once, at the root. */
export function startAccountSync() {
  const client = supabase;
  if (started || !client) return;
  started = true;
  client.auth.onAuthStateChange((event, session) => {
    const user = session?.user;
    useAccount.setState({ userId: user?.id ?? null, email: user?.email ?? null });
    // Not inside the callback itself: Supabase holds a lock there, and sync() calls back into it.
    if (user && (event === "INITIAL_SESSION" || event === "SIGNED_IN")) setTimeout(quietly, 0);
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  useSettings.subscribe((s, prev) => {
    if (applying) return;
    const changed =
      s.savedPlaces !== prev.savedPlaces ||
      s.placeTrips !== prev.placeTrips ||
      s.locale !== prev.locale ||
      s.tpassId !== prev.tpassId ||
      s.pinyin !== prev.pinyin ||
      s.homeLayout !== prev.homeLayout;
    if (!changed) return;
    useAccount.setState({ changedAt: Date.now() });
    clearTimeout(timer);
    timer = setTimeout(quietly, 1500);
  });
  AppState.addEventListener("change", (state) => {
    if (state === "active") quietly();
  });
}

export async function signOut() {
  // This phone only: other phones stay signed in, and it works after the account is deleted.
  await supabase?.auth.signOut({ scope: "local" });
  // The places stay on this phone; the next account to sign in here merges with them afresh.
  useAccount.setState({ userId: null, email: null, linkedTo: null, syncedAt: null, dropped: 0 });
}

/** Deletes the account and its synced copy (supabase `delete_my_account`); this phone keeps its places. */
export async function deleteAccount() {
  const client = supabase;
  if (!client) return;
  const { error } = await client.rpc("delete_my_account");
  if (error) throw error;
  await signOut();
}
