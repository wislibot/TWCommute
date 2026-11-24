import type { Departure } from "@twc/contracts";
import { router } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { create } from "zustand";
import { BikeOutageNotice } from "@/components/bike-outage";
import { DataCredit } from "@/components/data-credit";
import { Icon, modeIcon } from "@/components/icon";
import { BikeCard, nearbyPlaces, openBike } from "@/components/nearby";
import { RouteCard } from "@/components/route-card";
import { ThemedText } from "@/components/themed-text";
import { FilterChip, pressed } from "@/components/ui";
import { useTheme } from "@/hooks/use-theme";
import { errorText } from "@/lib/api";
import { DEFAULT_CENTER } from "@/lib/config";
import { departureTime, nextByRoute, routeKey, type StopGroup } from "@/lib/departures";
import { formatDistance } from "@/lib/format";
import { bboxAround, bikesOutOfService, distanceMeters } from "@/lib/geo";
import { useBikes, useBoards, useCurrentPosition, useLocale, useNearbyStops, useNow, usePinyin } from "@/lib/hooks";
import { type RideKind, rideKind } from "@/lib/modes";
import { useDraft, useSettings } from "@/lib/store";

/** What Home shows, in its list and on its map: everything, one kind of ride, or YouBike. */
export type Filter = "all" | RideKind | "bike";

/** The chip picked on Home, shared by the list and the map above it. */
export const useHomeFilter = create<{ filter: Filter; setFilter: (filter: Filter) => void }>()((set) => ({
  filter: "all",
  setFilter: (filter) => set({ filter }),
}));

/** Whether something of this mode and id (a route's or a stop's) shows under the filter. */
export const shownFor = (filter: Filter, mode: Parameters<typeof rideKind>[0], id?: string) =>
  filter === "all" || rideKind(mode, id) === filter;

/** Route cards on Home, nearest stop's routes first among equals, soonest first. */
const MAX_CARDS = 8;

/** A route at one nearby place, with every departure of it there, for one card. */
interface RouteGroup {
  key: string;
  place: StopGroup;
  deps: Departure[];
}

/**
 * Where the rider is and the stops around them, shared by both Home layouts. Only Home remembers
 * the position (to about 100 m, so GPS jitter does not rewrite storage): a second screen with its
 * own GPS fix would overwrite it back and forth in a loop.
 */
export function useHere() {
  const { pos, locate } = useCurrentPosition();
  const lastPosition = useSettings((s) => s.lastPosition);
  const setLastPosition = useSettings((s) => s.setLastPosition);
  useEffect(() => {
    if (!pos) return;
    const rounded = { lat: Math.round(pos.lat * 1000) / 1000, lon: Math.round(pos.lon * 1000) / 1000 };
    if (rounded.lat !== lastPosition?.lat || rounded.lon !== lastPosition?.lon) setLastPosition(rounded);
  }, [pos, lastPosition, setLastPosition]);
  // Until the phone's location arrives, start where the user was last seen rather than on Taipei.
  const target = pos ?? lastPosition;
  const nearby = useNearbyStops(target ?? { lat: DEFAULT_CENTER[1], lon: DEFAULT_CENTER[0] });
  const stops = nearby.data?.stops ?? [];
  const places = useMemo(() => nearbyPlaces(stops), [stops]);
  return { pos, target, nearby, places, locate };
}

export function usePlaceName() {
  const locale = useLocale();
  const pinyin = usePinyin();
  return (p: StopGroup) => (locale !== "zh-TW" && !pinyin && p.nameEn) || p.name;
}

/** "You're at" the nearest place, which opens the list of the places around. */
export function PlaceHeader({ here }: { here: ReturnType<typeof useHere> }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const placeName = usePlaceName();
  const [open, setOpen] = useState(false);
  const { places, nearby, pos } = here;
  const first = places[0];
  const within = places.reduce((m, p) => Math.max(m, p.distanceMeters ?? 0), 0);
  return (
    <View style={styles.gap}>
      <Pressable
        onPress={() => setOpen((s) => !s)}
        disabled={places.length === 0}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
      >
        <ThemedText type="label" themeColor="textTertiary">
          {pos ? t("home.youreAt") : t("home.near")}
        </ThemedText>
        <View style={styles.placeRow}>
          <ThemedText type="title" lang="zh" numberOfLines={1} style={[styles.flexShrink, styles.placeName]}>
            {first ? placeName(first) : nearby.isLoading ? t("common.loading") : t("home.noStops")}
          </ThemedText>
          {first && <Icon name="chevronDown" size={18} color={theme.text} />}
        </View>
        {first && (
          <ThemedText type="footnote" lang="zh" themeColor="textSecondary" numberOfLines={1}>
            {[
              placeName(first) !== first.name ? first.name : null,
              t("home.stopsWithin", { count: places.length, distance: formatDistance(within) }),
            ]
              .filter(Boolean)
              .join(" · ")}
          </ThemedText>
        )}
      </Pressable>
      {open && (
        <View style={[styles.places, { backgroundColor: theme.surface, borderColor: theme.cardEdge }]}>
          {places.map((p, i) => (
            <Pressable
              key={p.name}
              onPress={() => p.ids[0] && router.push({ pathname: "/stop/[id]", params: { id: p.ids[0] } })}
              accessibilityRole="button"
              style={({ pressed: down }) => [
                styles.placeItem,
                i > 0 && { borderTopColor: theme.border, borderTopWidth: StyleSheet.hairlineWidth },
                down && { opacity: 0.6 },
              ]}
            >
              <Icon name={modeIcon(p.modes[0] ?? "OTHER", p.ids[0])} size={18} color={theme.textSecondary} />
              <ThemedText lang="zh" style={styles.flex} numberOfLines={1}>
                {placeName(p)}
              </ThemedText>
              {p.distanceMeters !== undefined && (
                <ThemedText type="small" themeColor="textTertiary">
                  {formatDistance(p.distanceMeters)}
                </ThemedText>
              )}
              <Icon name="chevron" size={14} color={theme.icon} />
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

/**
 * What is leaving near you, as Live Line cards: filter chips (All, Bus, Train, YouBike), each route
 * leaving around you with its vehicles moving toward your stop, and the nearest YouBike station.
 */
export function LiveList({ here }: { here: ReturnType<typeof useHere> }) {
  const { t } = useTranslation();
  const now = useNow(15_000);
  const placeName = usePlaceName();
  const { filter, setFilter } = useHomeFilter();
  const { places, nearby, target } = here;
  const ids = places.flatMap((p) => p.ids);
  const boards = useBoards(ids);
  const bikes = useBikes(target ? bboxAround(target, 0.006) : null);
  const outage = bikes.data !== undefined && bikesOutOfService(bikes.data.stations);

  // One card per route and direction; a route at two nearby places is drawn at the nearer one.
  const routes: RouteGroup[] = [];
  const seen = new Set<string>();
  for (const place of places) {
    const deps = place.ids.flatMap((id) => boards[ids.indexOf(id)]?.data?.departures ?? []);
    for (const first of nextByRoute(deps, now, 6)) {
      const key = routeKey(first);
      if (seen.has(key)) continue;
      seen.add(key);
      const same = deps.filter((d) => routeKey(d) === key && departureTime(d) >= now - 60_000);
      routes.push({ key, place, deps: same.sort((a, b) => departureTime(a) - departureTime(b)) });
    }
  }
  const shown = routes
    .filter((r) => shownFor(filter, r.deps[0]?.mode ?? "OTHER", r.deps[0]?.routeId))
    .sort((a, b) => departureTime(a.deps[0] as Departure) - departureTime(b.deps[0] as Departure))
    .slice(0, MAX_CARDS);
  const loading = nearby.isLoading || boards.some((b) => b.isLoading);

  const stations = useMemo(() => {
    if (!bikes.data || !target) return [];
    return (
      bikes.data.stations
        .map((s) => ({ s, d: distanceMeters(target, s) }))
        .sort((a, b) => a.d - b.d)
        // All shows the nearest station under the departures; the ride kinds show none.
        .slice(0, filter === "bike" ? 8 : filter === "all" ? 1 : 0)
    );
  }, [bikes.data, target, filter]);

  return (
    <>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
        {(
          [
            ["all", t("home.all")],
            ["bus", t("leg.BUS")],
            ["mrt", t("leg.SUBWAY")],
            ["tra", t("home.tra")],
            ["hsr", t("home.hsr")],
            ["bike", t("leg.BICYCLE")],
          ] as const
        ).map(([value, label]) => (
          <FilterChip key={value} label={label} on={filter === value} onPress={() => setFilter(value)} />
        ))}
      </ScrollView>

      {outage && (filter === "all" || filter === "bike") && <BikeOutageNotice />}

      {filter !== "bike" &&
        shown.map((r) => (
          <RouteCard
            key={`${r.place.name}|${r.key}`}
            deps={r.deps}
            now={now}
            stop={places.length > 1 ? placeName(r.place) : undefined}
            onPress={() =>
              r.place.ids[0] &&
              router.push({
                pathname: "/stop/[id]",
                params: { id: r.place.ids[0], ids: r.place.ids.join(",") },
              })
            }
          />
        ))}
      {filter !== "bike" && shown.length === 0 && (
        <ThemedText type="small" themeColor="textSecondary" style={styles.hint}>
          {nearby.isError ? t(errorText(nearby.error)) : loading ? t("common.loading") : t("stop.noDepartures")}
        </ThemedText>
      )}

      {stations.map(({ s, d }) => (
        <BikeCard key={s.id} station={s} distance={d} onPress={() => openBike(s)} />
      ))}
      {filter === "bike" && stations.length === 0 && (
        <ThemedText type="small" themeColor="textSecondary" style={styles.hint}>
          {bikes.isLoading ? t("common.loading") : t("bike.none")}
        </ThemedText>
      )}
      <DataCredit />
    </>
  );
}

/** Search (with Plan a day inside it) and the mic, side by side. */
export function SearchBar() {
  const { t } = useTranslation();
  const theme = useTheme();
  const planWithStops = () => {
    const draft = useDraft.getState();
    if (draft.vias.length === 0) draft.addVia();
    router.push("/plan");
  };
  return (
    <View style={styles.searchRow}>
      <Pressable
        onPress={() => router.push("/plan")}
        accessibilityRole="search"
        style={({ pressed: down }) => [styles.whereTo, { backgroundColor: theme.fill }, down && pressed]}
      >
        <Icon name="search" size={20} color={theme.textSecondary} />
        <ThemedText type="headline" themeColor="textSecondary" style={styles.flex} numberOfLines={1}>
          {t("home.whereTo")}
        </ThemedText>
        <Pressable
          onPress={planWithStops}
          accessibilityRole="button"
          style={({ pressed: down }) => [styles.planDay, { backgroundColor: theme.brandTint }, down && pressed]}
        >
          <ThemedText type="caption" style={[styles.bold, { color: theme.brandOnTint }]} numberOfLines={1}>
            {t("home.planDay")}
          </ThemedText>
        </Pressable>
      </Pressable>
      <Pressable
        onPress={() => router.push("/ask")}
        accessibilityRole="button"
        accessibilityLabel={t("ask.title")}
        style={({ pressed: down }) => [styles.mic, { backgroundColor: theme.tint }, down && pressed]}
      >
        <Icon name="mic" size={22} color="#FFFFFF" />
      </Pressable>
    </View>
  );
}

/** A round button for the corner: the pinyin switch. */
export function CornerButton({
  glyph,
  label,
  on,
  onPress,
}: {
  glyph: string;
  label: string;
  on?: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={on === undefined ? "button" : "switch"}
      accessibilityState={on === undefined ? undefined : { checked: on }}
      accessibilityLabel={label}
      style={({ pressed: down }) => [
        styles.corner,
        {
          backgroundColor: theme.surface,
          borderColor: on ? theme.brandTint : theme.cardEdge,
          shadowColor: theme.shadow,
        },
        down && pressed,
      ]}
    >
      {/* The tint is see-through in dark mode: laid over the surface, so the map never shows through. */}
      {on && <View pointerEvents="none" style={[styles.cornerTint, { backgroundColor: theme.brandTint }]} />}
      <ThemedText lang="zh" plain style={[styles.glyph, { color: on ? theme.brandOnTint : theme.text }]}>
        {glyph}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  flexShrink: { flexShrink: 1 },
  bold: { fontWeight: 700 },
  gap: { gap: 10 },
  placeName: { fontSize: 26, lineHeight: 32 },
  placeRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  places: { borderRadius: 16, borderWidth: 1.5, paddingHorizontal: 14 },
  placeItem: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 50 },
  filters: { gap: 8, paddingVertical: 2 },
  hint: { textAlign: "center", padding: 16 },
  searchRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  whereTo: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    height: 56,
    borderRadius: 28,
    paddingLeft: 20,
    paddingRight: 8,
  },
  planDay: { height: 40, borderRadius: 20, paddingHorizontal: 14, justifyContent: "center" },
  mic: { width: 56, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center" },
  corner: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    shadowOpacity: 0.12,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  cornerTint: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, borderRadius: 22 },
  glyph: { fontSize: 18, lineHeight: 22, fontWeight: 700 },
});
