import type { ViewStateChangeEvent } from "@maplibre/maplibre-react-native";
import { keepPreviousData, useQueries, useQuery } from "@tanstack/react-query";
import type { BBox, Locale, PlanRequestInput } from "@twc/contracts";
import * as Location from "expo-location";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AppState, type NativeSyntheticEvent } from "react-native";
import { api } from "./api";
import { stopArea, viewCells } from "./geo";
import { useDraft, useSettings } from "./store";
import { savedFor } from "./trip";
import { orderRoutes, usualFor, withUsual } from "./usual";

export function useLocale(): Locale {
  return useTranslation().i18n.language as Locale;
}

/**
 * Whether Chinese text carries pinyin. Until the user chooses, it is on for visitors (any language
 * but Chinese), who need to say a stop's name, and off for people reading the app in Chinese.
 */
export function usePinyin(): boolean {
  const chosen = useSettings((s) => s.pinyin);
  const locale = useLocale();
  return chosen ?? locale !== "zh-TW";
}

/** A plan answer; `usualFurther` is the id of a usual-way run taken from the planner's next page. */
type Planned = Awaited<ReturnType<typeof api.plan>> & { usualFurther?: string };

export function usePlan(req: PlanRequestInput | null) {
  // "The last way there tonight" is an arrive-by at the end of the night (lib/when), asked as lastRide does.
  const last = useDraft((s) => s.last) && !!req?.time && !!req.arriveBy && !req.cursor;
  // A trip to a saved place the rider has a usual way to from here: its run is looked for one page further.
  const usualWay = useSettings((s) => {
    const place = req ? savedFor(req.to, s.savedPlaces) : undefined;
    return place && req ? usualFor(s.usuals, place.id, req.from)?.way : undefined;
  });
  const further = !last && !req?.cursor ? usualWay : undefined;
  return useQuery<Planned>({
    queryKey: ["plan", req, last, further ?? null],
    queryFn: () =>
      last
        ? lastRide(req as PlanRequestInput)
        : further
          ? withUsualRun(req as PlanRequestInput, further)
          : api.plan(req as PlanRequestInput),
    enabled: req !== null,
    staleTime: 30_000,
  });
}

/**
 * The plan, with the usual way's run from the planner's next page when the first page leaves it out
 * (the earlier page for an arrive-by trip). One more call, only then; if it fails, the first page stands.
 */
async function withUsualRun(req: PlanRequestInput, usualWay: string): Promise<Planned> {
  const answer = await api.plan(req);
  const arriveBy = !!req.time && !!req.arriveBy;
  if (!orderRoutes(answer.itineraries, { now: Date.now(), arriveBy, usualWay }).usualMissing) return answer;
  const cursor = arriveBy ? answer.previousCursor : answer.nextCursor;
  const more = cursor ? await api.plan({ ...req, cursor }).catch(() => null) : null;
  if (!more) return answer;
  const itineraries = withUsual(answer.itineraries, more.itineraries, usualWay, arriveBy);
  const added = itineraries.length > answer.itineraries.length ? itineraries.at(-1) : undefined;
  return { ...answer, itineraries, usualFurther: added?.id };
}

/** How many times the search for the night's last ride steps back before it settles for what it has. */
const LAST_STEPS = 6;

/**
 * The last way there tonight. Asked to arrive by the end of the night, the planner answers with a
 * walk through the small hours when the place is near enough to walk to. So step back, a page of the
 * planner's answers at a time, until one has a ride.
 */
async function lastRide(req: PlanRequestInput) {
  const walksOnly = (answer: Awaited<ReturnType<typeof api.plan>>) =>
    answer.itineraries.every((it) => it.legs.every((leg) => leg.mode === "WALK"));
  let answer = await api.plan(req);
  for (let step = 0; step < LAST_STEPS && walksOnly(answer) && answer.previousCursor; step++)
    answer = await api.plan({ ...req, cursor: answer.previousCursor });
  return answer;
}

/** Search stops, stations and places; `near` (where the rider was last seen) ranks a chain's nearest shop first. */
export function useSearch(q: string, locale: Locale, near?: { lat: number; lon: number } | null) {
  const trimmed = q.trim();
  return useQuery({
    queryKey: ["search", trimmed, locale, near?.lat, near?.lon],
    queryFn: () => api.search(trimmed, locale, near),
    enabled: trimmed.length >= 2,
    placeholderData: keepPreviousData,
    staleTime: 5 * 60_000,
  });
}

export function useNearbyStops(pos: { lat: number; lon: number } | null, radius?: number, box?: BBox) {
  // Round to ~100 m so small GPS jitter does not refetch.
  const key = pos ? [Math.round(pos.lat * 1000) / 1000, Math.round(pos.lon * 1000) / 1000] : null;
  return useQuery({
    queryKey: ["nearby", key, radius, box],
    queryFn: () => api.nearbyStops(pos?.lat ?? 0, pos?.lon ?? 0, radius, box),
    enabled: pos !== null,
    staleTime: 60_000,
    // A panned map keeps its stops until the new area's arrive.
    placeholderData: keepPreviousData,
  });
}

/** Trains from this far out; the server adds buses once the map is a city's streets. */
export const MIN_VEHICLE_ZOOM = 11;
/** Bike stations once zoomed in far enough for their pins to be useful. */
export const MIN_BIKE_ZOOM = 14;

/**
 * What a map's screen shows, from its onRegionDidChange: the zoom (to half steps, and as it is), the
 * bounds in whole cells, and every stop of that area from MIN_STOP_ZOOM in (undefined until they
 * arrive, and when the map is farther out), so
 * panning shows that area's stops, not only those around the rider. `covered` is the share of the
 * map under a sheet, from the bottom. The full map and Home's map share it.
 */
export function useMapArea(covered = 0) {
  const [area, setArea] = useState<{ zoom: number; box: BBox } | null>(null);
  const ask = area && stopArea(area.box, area.zoom, covered);
  const asked = useNearbyStops(ask, ask?.radius, ask?.box).data?.stops;
  // The server lists them nearest the middle first, which changes with every pan: in a steady
  // order, the same poles make the same dots with the same names.
  const stops = useMemo(() => asked && [...asked].sort((a, b) => (a.id < b.id ? -1 : 1)), [asked]);
  const onRegionDidChange = useCallback((e: NativeSyntheticEvent<ViewStateChangeEvent>) => {
    const { zoom, bounds } = e.nativeEvent;
    const [minLon, minLat, maxLon, maxLat] = bounds;
    setArea({ zoom, box: { minLon, minLat, maxLon, maxLat } });
  }, []);
  const rawZoom = area?.zoom ?? 15;
  return {
    zoom: Math.round(rawZoom * 2) / 2,
    rawZoom,
    // In whole cells, so the buses and docks asked for it are asked again only after a real move.
    box: area ? viewCells(area.box, area.zoom) : null,
    // None while the map is too far out: the last area's stops would be hundreds of dots to merge.
    stops: ask ? stops : undefined,
    onRegionDidChange,
  };
}

/** A stop's departure board, refreshed every 30 s; nothing while `stopId` is undefined. */
export function useDepartures(stopId: string | undefined) {
  return useQuery({
    queryKey: ["departures", stopId],
    queryFn: () => api.departures(stopId as string),
    enabled: !!stopId,
    refetchInterval: 30_000,
  });
}

/** Departure boards of several stops at once (the home screen's nearby departures), by stop id. */
export function useBoards(stopIds: readonly string[]) {
  return useQueries({
    queries: stopIds.map((id) => ({
      queryKey: ["departures", id],
      queryFn: () => api.departures(id),
      refetchInterval: 30_000,
      staleTime: 15_000,
    })),
  });
}

/** A station's exits, from whichever of its platforms' boards carries them. */
export function useExits(stopIds: readonly string[]) {
  return useBoards(stopIds).find((b) => b.data?.exits)?.data?.exits;
}

export function useBikes(bbox: BBox | null) {
  return useQuery({
    queryKey: ["bikes", bbox],
    queryFn: () => api.bikes(bbox as BBox),
    enabled: bbox !== null,
    refetchInterval: 60_000,
    placeholderData: keepPreviousData,
  });
}

/** The app is in front: live data is not asked for from the background (a trip keeps the app running). */
export function useAppActive() {
  const [active, setActive] = useState(AppState.currentState === "active");
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => setActive(s === "active"));
    return () => sub.remove();
  }, []);
  return active;
}

const NO_VEHICLES: [] = [];

/**
 * Buses and trains on a map of `bbox`, asked for every 10 s while shown (the server polls TDX only
 * while someone asks); sooner when the server has only just started polling the area.
 */
export function useVehicles(bbox: BBox | null) {
  const locale = useLocale();
  // Each ask keeps TDX polling the area.
  const active = useAppActive();
  const q = useQuery({
    queryKey: ["vehicles", bbox, locale],
    queryFn: () => api.vehicles(bbox as BBox, locale),
    enabled: bbox !== null && active,
    refetchInterval: (q) => (q.state.data?.pending ? 3_000 : 10_000),
    placeholderData: keepPreviousData,
  });
  // Without a fresh answer (no server, no network) vehicles go rather than stand where they were.
  // Fresh means the last real answer for any area: while a pan's new area loads, the old answer
  // stands in (its dataUpdatedAt is 0), and dropping it then made every bus blink out and back.
  const answered = useRef(0);
  if (!q.isPlaceholderData && q.dataUpdatedAt) answered.current = q.dataUpdatedAt;
  const fresh = Date.now() - answered.current < 60_000;
  return { ...q, vehicles: (fresh && q.data?.vehicles) || NO_VEHICLES };
}

/**
 * A route's stops, ETAs and vehicles, refreshed every 15 s while the app is in front. `rider` is
 * the stop the rider came from (`stop`) or where they are (`lat`, `lon`).
 */
export function useRoute(id: string | undefined, rider: Record<string, string | number>) {
  const locale = useLocale();
  const active = useAppActive();
  return useQuery({
    queryKey: ["route", id, rider, locale],
    queryFn: () => api.route(id as string, rider, locale),
    enabled: !!id && active,
    refetchInterval: 15_000,
    placeholderData: keepPreviousData,
  });
}

/** The time now, refreshed every `ms` so countdowns keep counting between data refreshes. */
export function useNow(ms = 30_000): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

/**
 * Current position if the user allows it; null otherwise (the app works without it).
 * `locate` asks again, for a user who allowed location after the first ask failed.
 */
export function useCurrentPosition() {
  const [pos, setPos] = useState<{ lat: number; lon: number } | null>(null);
  const [attempt, setAttempt] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: attempt is the retry trigger.
  useEffect(() => {
    let cancelled = false;
    let sub: Location.LocationSubscription | undefined;
    const set = (l: Location.LocationObject | null) => {
      if (l && !cancelled) setPos({ lat: l.coords.latitude, lon: l.coords.longitude });
    };
    (async () => {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted" || cancelled) return;
      set(await Location.getLastKnownPositionAsync());
      // Watch, not ask once: Android's one-shot request fails when it has no fresh fix (after install, indoors).
      const s = await Location.watchPositionAsync({ accuracy: Location.Accuracy.Balanced, distanceInterval: 25 }, set);
      if (cancelled) s.remove();
      else sub = s;
    })().catch(() => {});
    return () => {
      cancelled = true;
      sub?.remove();
    };
  }, [attempt]);
  return { pos, locate: () => setAttempt((n) => n + 1) };
}

/**
 * The phone's position as precisely and as often as it can tell, for a guided walk, with how sure
 * it is (meters). Only that screen uses it: it costs battery, and it writes nothing to settings.
 */
export function useLiveFix() {
  const [fix, setFix] = useState<{ lat: number; lon: number; accuracy: number } | null>(null);
  useEffect(() => {
    let cancelled = false;
    let sub: Location.LocationSubscription | undefined;
    (async () => {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted" || cancelled) return;
      const s = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.BestForNavigation, distanceInterval: 3, timeInterval: 1000 },
        (l) => {
          if (!cancelled) setFix({ lat: l.coords.latitude, lon: l.coords.longitude, accuracy: l.coords.accuracy ?? 0 });
        },
      );
      if (cancelled) s.remove();
      else sub = s;
    })().catch(() => {});
    return () => {
      cancelled = true;
      sub?.remove();
    };
  }, []);
  return fix;
}

/**
 * The walk on the streets from `from` to `to`, or null while there is no `from`. `from` is
 * rounded to about 10 m, so GPS jitter does not ask again; a guided walk passes a new `from` only
 * when the rider leaves the path.
 */
export function useWalkRoute(from: { lat: number; lon: number } | null, to: { lat: number; lon: number } | null) {
  const locale = useLocale();
  const r = (n: number) => Math.round(n * 1e4) / 1e4;
  const a = from && { lat: r(from.lat), lon: r(from.lon) };
  // The destination stays exact: it does not move, and the walk should end on it.
  const b = to && { lat: to.lat, lon: to.lon };
  return useQuery({
    queryKey: ["walk", a, b, locale],
    queryFn: () => api.walk(a as { lat: number; lon: number }, b as { lat: number; lon: number }, locale),
    enabled: a !== null && b !== null,
    // Keep the old walk on screen while a new one is found.
    placeholderData: keepPreviousData,
    staleTime: 10 * 60_000,
    retry: 1,
  });
}
