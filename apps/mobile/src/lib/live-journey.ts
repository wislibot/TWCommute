import { PermissionsAndroid, Platform } from "react-native";
import JourneyLive, { type LiveContent, type LiveFix } from "../../modules/journey-live";
import type { JourneyActivityProps } from "../widgets/journey-activity";

// The dismissal policy helper, loaded with the rest of expo-widgets on iOS only.
const after = (date: Date) => ({ after: date });

/**
 * The trip outside the app: GPS that keeps going with the screen off, and the trip in the
 * notification bar (Android: an ongoing notification, a Live Update chip on Android 16) or on the
 * lock screen and Dynamic Island (iOS: a Live Activity). Without the native module (an old build)
 * every call does nothing, and the journey screen tracks with the foreground GPS instead.
 */

type Activity = ReturnType<NonNullable<typeof factory>["start"]>;
// Loaded on iOS only: expo-widgets has no Android side.
const factory =
  Platform.OS === "ios"
    ? (require("../widgets/journey-activity") as typeof import("../widgets/journey-activity")).JourneyLiveActivity
    : null;
let activity: Activity | null = null;
let lastSent = "";
/** Bumped by each start and stop, so a start still waiting on a permission gives way to a later call. */
let generation = 0;

export const liveAvailable = JourneyLive !== null;

export async function startLive(content: LiveContent, props: JourneyActivityProps) {
  if (!JourneyLive) return;
  const mine = ++generation;
  if (Platform.OS === "android" && Platform.Version >= 33) {
    await PermissionsAndroid.request("android.permission.POST_NOTIFICATIONS").catch(() => undefined);
  }
  if (mine !== generation) return;
  JourneyLive.start(content);
  lastSent = JSON.stringify(content);
  if (factory) {
    await JourneyLive.requestAlerts?.().catch(() => false);
    if (mine !== generation) return;
    try {
      // One trip at a time: activities left from an earlier run (the app was closed) go first,
      // or the lock screen would show a stale one on top of the trip in progress.
      await Promise.all(factory.getInstances().map((a) => a.end("immediate").catch(() => {})));
      if (mine !== generation) return;
      activity = factory.start(props, content.url);
    } catch {
      activity = null;
    }
  }
}

export function updateLive(content: LiveContent, props: JourneyActivityProps) {
  if (!JourneyLive) return;
  const sent = JSON.stringify(content);
  if (sent === lastSent) return;
  lastSent = sent;
  JourneyLive.update(content);
  activity?.update(props).catch(() => {});
}

/**
 * Ends the trip outside the app. With `final` (the rider arrived) the lock screen keeps saying so
 * for two minutes; otherwise it goes at once: iOS would keep an ended activity for up to 4 hours.
 */
export function stopLive(final?: JourneyActivityProps) {
  const mine = ++generation;
  lastSent = "";
  const a = activity;
  activity = null;
  const ended = a
    ? a.end(final ? after(new Date(Date.now() + 2 * 60_000)) : "immediate", final).catch(() => {})
    : Promise.resolve();
  // GPS last: on iOS it is what keeps a locked phone's app running, and the activity's last words
  // would not reach the lock screen if the app were suspended first.
  // A trip started again meanwhile keeps its GPS.
  ended.finally(() => mine === generation && JourneyLive?.stop());
}

/**
 * A buzzing heads-up for what must not be missed, even with the phone in a pocket. `cue`: the
 * moment's own sound (lib/feedback) instead of the default notification sound.
 */
export function alertLive(title: string, text: string, cue?: string) {
  JourneyLive?.alert(title, text, cue ?? null);
}

export function onLiveFix(listener: (fix: LiveFix) => void) {
  const sub = JourneyLive?.addListener("onFix", listener);
  return () => sub?.remove();
}

/** The rider ended the trip from the notification. */
export function onLiveEnd(listener: () => void) {
  const sub = JourneyLive?.addListener("onAction", (e) => e.action === "end" && listener());
  return () => sub?.remove();
}

export function liveRunning() {
  return JourneyLive?.isRunning() ?? false;
}

export function canShowChip() {
  return JourneyLive?.canPostPromoted() ?? false;
}
