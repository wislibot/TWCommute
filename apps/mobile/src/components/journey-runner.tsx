import type { Itinerary } from "@twc/contracts";
import * as Location from "expo-location";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Vibration } from "react-native";
import { create } from "zustand";
import { ICONS } from "@/components/icon";
import { legDeparture } from "@/lib/departures";
import { formatTime } from "@/lib/format";
import { useDepartures, useLocale, useNow } from "@/lib/hooks";
import {
  advance,
  type Fix,
  type JourneyEvent,
  type JourneyState,
  type PreparedLeg,
  prepare,
  rideLeft,
} from "@/lib/journey";
import { type JourneyView, journeyView } from "@/lib/journey-view";
import { alertLive, liveAvailable, onLiveEnd, onLiveFix, startLive, stopLive, updateLive } from "@/lib/live-journey";
import { legColor } from "@/lib/modes";
import { useJourney } from "@/lib/store";
import { useWalkGuidance } from "@/lib/walk-guidance";
import type { JourneyActivityProps } from "@/widgets/journey-activity";

/** What the journey screen draws, published by the runner so the two never disagree. */
export interface JourneySnapshot {
  legs: PreparedLeg[];
  fix: Fix | null;
  view: JourneyView;
  /** The walk still ahead on the streets, and the dotted way onto it, while on a guided walk. */
  ahead: [number, number][] | null;
  onto: [number, number][] | null;
  departAt?: number;
}

export const useJourneySnapshot = create<{ snap: JourneySnapshot | null }>(() => ({ snap: null }));

/**
 * Runs the trip in progress, whichever screen is open and with the screen off: feeds each GPS
 * fix to the journey engine, buzzes and alerts at the moments that matter, and keeps the
 * notification (Android) or Live Activity (iOS) up to date. Mounted once, at the root.
 */
export function JourneyRunner() {
  const itinerary = useJourney((s) => s.itinerary);
  const state = useJourney((s) => s.state);
  return itinerary && state ? <Runner itinerary={itinerary} /> : null;
}

/** GPS fixes: from the native tracker (keeps going with the screen off), else the foreground GPS. */
function useJourneyFix(): Fix | null {
  const [fix, setFix] = useState<Fix | null>(null);
  useEffect(() => {
    if (liveAvailable) return onLiveFix(setFix);
    let sub: Location.LocationSubscription | undefined;
    let cancelled = false;
    Location.watchPositionAsync(
      { accuracy: Location.Accuracy.BestForNavigation, distanceInterval: 3, timeInterval: 1000 },
      (l) =>
        setFix({
          lat: l.coords.latitude,
          lon: l.coords.longitude,
          accuracy: l.coords.accuracy ?? 0,
          speed: l.coords.speed != null && l.coords.speed >= 0 ? l.coords.speed : null,
          time: l.timestamp,
        }),
    )
      .then((s) => {
        if (cancelled) s.remove();
        else sub = s;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      sub?.remove();
    };
  }, []);
  return fix;
}

function Runner({ itinerary }: { itinerary: Itinerary }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const legs = useMemo(() => prepare(itinerary), [itinerary]);
  const state = useJourney((s) => s.state) as JourneyState;
  const fix = useJourneyFix();
  const now = useNow(5000);
  const p = legs[state.leg];

  // The vehicle being waited for, from the stop's live board.
  const board = useDepartures(state.stage === "wait" ? p?.leg.from.stopId : undefined);
  const departAt = p && state.stage === "wait" ? legDeparture(board.data?.departures, p.leg) : undefined;

  // Turn by turn on a walk.
  const walkTo = state.stage === "walk" && p?.leg.mode === "WALK" ? p.leg.to : null;
  const guide = useWalkGuidance(fix, walkTo && { lat: walkTo.lat, lon: walkTo.lon });

  // The engine: once per new fix, and every few seconds without one (underground, on a timetable).
  const fed = useRef(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on each fix and each tick.
  useEffect(() => {
    const cur = useJourney.getState().state;
    if (!cur) return;
    const fresh = fix && fix.time !== fed.current ? fix : null;
    if (fresh) fed.current = fresh.time;
    const r = advance(legs, cur, fresh, Date.now(), departAt);
    useJourney.getState().setState(r.state);
    for (const e of r.events) react(e, r.state);
  }, [fix, now]);

  function react(e: JourneyEvent, s: JourneyState) {
    const leg = "leg" in e ? legs[e.leg] : undefined;
    const place = leg ? (rideLeft(leg, s.along).last?.name ?? leg.leg.to.name) : "";
    if (e.type === "getOffSoon") {
      Vibration.vibrate([0, 400, 200, 400]);
      alertLive(t("journey.alertSoon", { place }), t("journey.alertSoonText"));
    } else if (e.type === "getOffNow") {
      Vibration.vibrate([0, 600, 200, 600]);
      alertLive(t("journey.getOffNow"), place);
    } else if (e.type === "board" || e.type === "missed") {
      Vibration.vibrate(300);
    } else if (e.type === "arrived") {
      Vibration.vibrate([0, 250, 150, 250]);
    }
  }

  const view = journeyView({ t, locale, legs, state, guide: walkTo ? guide : null, departAt, now: Date.now() });
  const total = legs.reduce((n, l) => n + l.path.distance, 0) || 1;
  const content = {
    title: view.meters !== undefined && view.icon !== "flag" ? `${view.chip} · ${view.title}` : view.title,
    text: [
      view.detail,
      view.tone !== "done" && t("walk.eta", { time: formatTime(new Date(view.arriveAt).toISOString(), locale) }),
    ]
      .filter(Boolean)
      .join(" · "),
    chip: view.chip,
    progress: view.progress,
    segments: legs.map((l) => ({ weight: l.path.distance, color: legColor(l.leg.mode, l.leg.route?.color) })),
    points: legs.slice(1).map((l) => l.offset / total),
    color: view.tone === "warn" ? "#E8710A" : view.color,
    url: "twcommute://journey",
    endLabel: t("journey.end"),
  };
  const props: JourneyActivityProps = {
    title: view.title,
    text: content.text,
    chip: view.chip,
    progress: view.progress,
    // White on the activity's dark ink, except for a ride's own colour or a warning.
    color: p?.leg.mode === "WALK" && view.tone === "go" ? "#FFFFFF" : content.color,
    symbol: ICONS[view.icon][0],
  };

  // The trip outside the app: started once, kept up to date, ended on arrival or when the rider ends it.
  const arrived = state.stage === "arrived";
  const final = useRef(props);
  final.current = props;
  // biome-ignore lint/correctness/useExhaustiveDependencies: started once per trip, with what it says then.
  useEffect(() => {
    if (arrived) return;
    let off = () => {};
    Location.requestForegroundPermissionsAsync()
      .then(({ status }) => {
        if (status !== "granted") return;
        startLive(content, props);
        off = onLiveEnd(() => useJourney.getState().end());
      })
      .catch(() => {});
    return () => {
      off();
      // The final words stay on the lock screen only when the rider got there.
      stopLive(useJourney.getState().state?.stage === "arrived" ? final.current : undefined);
    };
  }, [arrived]);
  useEffect(() => {
    if (!arrived) updateLive(content, props);
  });

  // Published each render; the screen reads it.
  useEffect(() => {
    useJourneySnapshot.setState({
      snap: { legs, fix, view, ahead: walkTo ? guide.ahead : null, onto: walkTo ? guide.onto : null, departAt },
    });
  });
  useEffect(() => () => useJourneySnapshot.setState({ snap: null }), []);
  return null;
}
