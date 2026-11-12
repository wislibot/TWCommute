import { keepPreviousData, useQueries, useQuery } from "@tanstack/react-query";
import type { BBox, Locale, PlanRequestInput } from "@twc/contracts";
import * as Location from "expo-location";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "./api";
import { useSettings } from "./store";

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

export function usePlan(req: PlanRequestInput | null) {
  return useQuery({
    queryKey: ["plan", req],
    queryFn: () => api.plan(req as PlanRequestInput),
    enabled: req !== null,
    staleTime: 30_000,
  });
}

export function useSearch(q: string, locale: Locale) {
  const trimmed = q.trim();
  return useQuery({
    queryKey: ["search", trimmed, locale],
    queryFn: () => api.search(trimmed, locale),
    enabled: trimmed.length >= 2,
    placeholderData: keepPreviousData,
    staleTime: 5 * 60_000,
  });
}

export function useNearbyStops(pos: { lat: number; lon: number } | null) {
  // Round to ~100 m so small GPS jitter does not refetch.
  const key = pos ? [Math.round(pos.lat * 1000) / 1000, Math.round(pos.lon * 1000) / 1000] : null;
  return useQuery({
    queryKey: ["nearby", key],
    queryFn: () => api.nearbyStops(pos?.lat ?? 0, pos?.lon ?? 0),
    enabled: pos !== null,
    staleTime: 60_000,
  });
}

export function useDepartures(stopId: string) {
  return useQuery({
    queryKey: ["departures", stopId],
    queryFn: () => api.departures(stopId),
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

export function useBikes(bbox: BBox | null) {
  return useQuery({
    queryKey: ["bikes", bbox],
    queryFn: () => api.bikes(bbox as BBox),
    enabled: bbox !== null,
    refetchInterval: 60_000,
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
