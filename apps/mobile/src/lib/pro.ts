import { router } from "expo-router";
import { Platform } from "react-native";
import { api } from "./api";
import i18n from "./i18n";
import { FREE_STOPS, type ProEvent, useDraft, useSettings } from "./store";

/** Where the Pro sheet was opened from: Settings, a stop or saved place past the free ones, or a link. */
export type ProSource = "settings" | "stops" | "places" | "link";

/** Add a stop to the day; past the free stops, open the Pro sheet instead. Returns whether one was added. */
export function addStopOrPro(): boolean {
  const draft = useDraft.getState();
  if (draft.vias.length >= FREE_STOPS) {
    router.push({ pathname: "/pro", params: { from: "stops" } });
    return false;
  }
  draft.addVia();
  return true;
}

/**
 * Count one step on the Pro test sheet. `first` marks this install's first time at the step, so the
 * server can count people without an id. Fire and forget: a lost count never bothers the rider.
 */
export function logPro(event: ProEvent, source: ProSource, extra: Record<string, string> = {}) {
  const { pro, setPro } = useSettings.getState();
  const first = !pro.done.includes(event);
  if (first) setPro({ done: [...pro.done, event] });
  api
    .interest({
      event,
      source,
      locale: i18n.language,
      platform: Platform.OS === "ios" ? "ios" : "android",
      first,
      ...extra,
    })
    .catch(() => {});
}
