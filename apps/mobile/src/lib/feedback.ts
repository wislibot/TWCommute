import type { LegMode } from "@twc/contracts";
import { AppState, Platform, Vibration } from "react-native";
import Feedback from "../../modules/feedback";
import { alertLive } from "./live-journey";
import { rideKind } from "./modes";
import { useSettings } from "./store";

/**
 * The trip's cues (docs/design/feedback): one sound and one buzz per moment, the same everywhere so
 * riders learn them. Each vehicle voices "one stop away" and "here" in its own material.
 */
export type Ride = "bus" | "mrt" | "tra" | "hsr";
export type Cue =
  | "tapin"
  | `approach_${Ride}`
  | `arrive_${Ride}`
  | "board"
  | "missed"
  | "arrived"
  | "bike_rent"
  | "bike_nudge"
  | "bike_return";

/** A ride's own cue for "one stop away" or "at the stop". Ferries and the like sound like the MRT. */
export function rideCue(moment: "approach" | "arrive", mode: LegMode, routeId?: string): Cue {
  return `${moment}_${rideKind(mode, routeId) ?? "mrt"}`;
}

/** Without the native module (Expo Go, tests): a plain buzz for what must not be missed. */
const PLAIN: Partial<Record<Cue, number[]>> = {
  board: [0, 60],
  missed: [0, 200],
  arrived: [0, 80, 100, 80],
};

/** Play a cue now, as the rider's Settings allow. */
export function cue(name: Cue) {
  const { feedbackSound, feedbackHaptics } = useSettings.getState();
  if (!feedbackSound && !feedbackHaptics) return;
  if (Feedback) Feedback.play(name, feedbackSound, feedbackHaptics);
  else if (feedbackHaptics && (PLAIN[name] || name.startsWith("approach") || name.startsWith("arrive")))
    Vibration.vibrate(PLAIN[name] ?? [0, 300, 150, 300]);
}

/**
 * A moment that must reach a rider whose phone is in a pocket: on screen, just the cue; otherwise
 * a notification too. iOS cannot play custom haptics in the background, so there the notification
 * carries the cue's sound; Android plays the cue itself and posts quietly.
 */
export function alertCue(name: Cue, title: string, text: string) {
  const front = AppState.currentState === "active";
  if (front || Platform.OS === "android") cue(name);
  if (!front) {
    // Android: our cue played, so the notification must not buzz again. iOS: it carries our sound.
    const { feedbackSound, feedbackHaptics } = useSettings.getState();
    const ours = Platform.OS === "android" ? feedbackSound || feedbackHaptics : feedbackSound;
    alertLive(title, text, ours ? name : undefined);
  }
}

/** Load the sounds and wake the haptic engine before the first cue (at a trip's start). */
export function prepareCues() {
  Feedback?.prepare();
}
