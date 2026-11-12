import type { Departure, LegMode } from "@twc/contracts";
import { router } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BikeOutageNotice } from "@/components/bike-outage";
import { DataCredit } from "@/components/data-credit";
import { Icon, MODE_ICONS } from "@/components/icon";
import { BikeCard, nearbyPlaces } from "@/components/nearby";
import { RouteCard } from "@/components/route-card";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { FilterChip, pressed } from "@/components/ui";
import { useTheme } from "@/hooks/use-theme";
import { errorText } from "@/lib/api";
import { DEFAULT_CENTER } from "@/lib/config";
import { departureTime, nextByRoute, routeKey, type StopGroup } from "@/lib/departures";
import { formatDistance } from "@/lib/format";
import { bboxAround, bikesOutOfService, distanceMeters } from "@/lib/geo";
import { useBikes, useBoards, useCurrentPosition, useLocale, useNearbyStops, useNow, usePinyin } from "@/lib/hooks";
import { useDraft, useSettings } from "@/lib/store";

type Filter = "all" | "bus" | "train" | "bike";

/** Route cards on the home screen, nearest stop's routes first among equals, soonest first. */
const MAX_CARDS = 8;
const BUS_MODES: readonly LegMode[] = ["BUS", "COACH"];

/** A route at one nearby place, with every departure of it there, for one card. */
interface RouteGroup {
  key: string;
  place: StopGroup;
  deps: Departure[];
}

/**
 * Home, as a "Live Line": where you are, then each route leaving near you as a line with its buses
 * and trains moving toward your stop, the nearest YouBike station, and one ink bar to go somewhere.
 * The map is one tap away.
 */
export default function HomeScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const locale = useLocale();
  const pinyin = usePinyin();
  const now = useNow(15_000);
  const { pos } = useCurrentPosition();
  const { lastPosition, setLastPosition, setPinyin } = useSettings();
  const [filter, setFilter] = useState<Filter>("all");
  const [showPlaces, setShowPlaces] = useState(false);

  // Until the phone's location arrives, start where the user was last seen rather than on Taipei.
  const target = pos ?? lastPosition;
  const nearby = useNearbyStops(target ?? { lat: DEFAULT_CENTER[1], lon: DEFAULT_CENTER[0] });
  const stops = nearby.data?.stops ?? [];
  const places = useMemo(() => nearbyPlaces(stops), [stops]);
  const ids = places.flatMap((p) => p.ids);
  const boards = useBoards(ids);
  const bikes = useBikes(target ? bboxAround(target, 0.006) : null);
  const outage = bikes.data !== undefined && bikesOutOfService(bikes.data.stations);
  const here = places[0];

  // Remember the position to about 100 m, so GPS jitter does not rewrite storage.
  useEffect(() => {
    if (!pos) return;
    const rounded = { lat: Math.round(pos.lat * 1000) / 1000, lon: Math.round(pos.lon * 1000) / 1000 };
    if (rounded.lat !== lastPosition?.lat || rounded.lon !== lastPosition?.lon) setLastPosition(rounded);
  }, [pos, lastPosition, setLastPosition]);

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
    .filter((r) => {
      const mode = r.deps[0]?.mode ?? "OTHER";
      if (filter === "bus") return BUS_MODES.includes(mode);
      if (filter === "train") return !BUS_MODES.includes(mode);
      return filter === "all";
    })
    .sort((a, b) => departureTime(a.deps[0] as Departure) - departureTime(b.deps[0] as Departure))
    .slice(0, MAX_CARDS);
  const loading = nearby.isLoading || boards.some((b) => b.isLoading);

  const stations = useMemo(() => {
    if (!bikes.data || !target) return [];
    return bikes.data.stations
      .map((s) => ({ s, d: distanceMeters(target, s) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, filter === "bike" ? 8 : 1);
  }, [bikes.data, target, filter]);

  const placeName = (p: StopGroup) => (locale !== "zh-TW" && !pinyin && p.nameEn) || p.name;
  const within = places.reduce((m, p) => Math.max(m, p.distanceMeters ?? 0), 0);
  const planWithStops = () => {
    const draft = useDraft.getState();
    if (draft.vias.length === 0) draft.addVia();
    router.push("/plan");
  };

  return (
    <ThemedView style={styles.flex}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 96 }]}
      >
        <View style={styles.topRow}>
          <ThemedText type="label" themeColor="textTertiary" style={styles.flex}>
            {pos ? t("home.youreAt") : t("home.near")}
          </ThemedText>
          <RoundButton small glyph="拼" on={pinyin} label={t("home.pinyin")} onPress={() => setPinyin(!pinyin)} />
          <RoundButton small icon="tune" label={t("settings.title")} onPress={() => router.push("/settings")} />
        </View>
        <View style={styles.header}>
          <Pressable
            style={styles.flex}
            onPress={() => setShowPlaces((s) => !s)}
            disabled={places.length === 0}
            accessibilityRole="button"
            accessibilityState={{ expanded: showPlaces }}
          >
            <View style={styles.placeRow}>
              <ThemedText type="title" lang="zh" numberOfLines={2} style={[styles.flexShrink, styles.placeName]}>
                {here ? placeName(here) : nearby.isLoading ? t("common.loading") : t("home.noStops")}
              </ThemedText>
              {here && <Icon name="chevronDown" size={18} color={theme.text} />}
            </View>
            {here && (
              <ThemedText type="footnote" lang="zh" themeColor="textSecondary" numberOfLines={1}>
                {[
                  placeName(here) !== here.name ? here.name : null,
                  t("home.stopsWithin", { count: places.length, distance: formatDistance(within) }),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </ThemedText>
            )}
          </Pressable>
          <RoundButton icon="map" label={t("home.map")} onPress={() => router.push("/map")} />
        </View>

        {showPlaces && (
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
                <Icon name={MODE_ICONS[p.modes[0] ?? "OTHER"]} size={18} color={theme.textSecondary} />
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

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
          {(
            [
              ["all", t("home.all")],
              ["bus", t("leg.BUS")],
              ["train", t("leg.RAIL")],
              ["bike", t("leg.BICYCLE")],
            ] as const
          ).map(([value, label]) => (
            <FilterChip key={value} label={label} on={filter === value} onPress={() => setFilter(value)} />
          ))}
        </ScrollView>

        {outage && <BikeOutageNotice />}

        {filter !== "bike" &&
          shown.map((r) => (
            <RouteCard
              key={`${r.place.name}|${r.key}`}
              deps={r.deps}
              now={now}
              stop={places.length > 1 ? placeName(r.place) : undefined}
              onPress={() => r.place.ids[0] && router.push({ pathname: "/stop/[id]", params: { id: r.place.ids[0] } })}
            />
          ))}
        {filter !== "bike" && shown.length === 0 && (
          <ThemedText type="small" themeColor="textSecondary" style={styles.hint}>
            {nearby.isError ? t(errorText(nearby.error)) : loading ? t("common.loading") : t("stop.noDepartures")}
          </ThemedText>
        )}

        {stations.map(({ s, d }) => (
          <BikeCard key={s.id} station={s} distance={d} />
        ))}
        {filter === "bike" && stations.length === 0 && (
          <ThemedText type="small" themeColor="textSecondary" style={styles.hint}>
            {bikes.isLoading ? t("common.loading") : t("bike.none")}
          </ThemedText>
        )}
        <DataCredit />
      </ScrollView>

      {/* Cards scroll under the status bar otherwise. */}
      <View
        pointerEvents="none"
        style={[styles.statusCover, { height: insets.top, backgroundColor: theme.background }]}
      />
      <View style={[styles.dock, { paddingBottom: insets.bottom + 8, backgroundColor: theme.background }]}>
        <Pressable
          onPress={() => router.push("/plan")}
          accessibilityRole="search"
          style={({ pressed: down }) => [styles.whereTo, { backgroundColor: theme.tint }, down && pressed]}
        >
          <Icon name="search" size={20} color="#FFFFFF" />
          <ThemedText type="headline" style={[styles.flex, styles.onInk]} numberOfLines={1}>
            {t("home.whereTo")}
          </ThemedText>
          <Pressable
            onPress={planWithStops}
            accessibilityRole="button"
            style={({ pressed: down }) => [styles.planDay, { backgroundColor: theme.inkSoft }, down && pressed]}
          >
            <ThemedText type="caption" style={[styles.bold, styles.onInk]} numberOfLines={1}>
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
    </ThemedView>
  );
}

/** A round button: 48 pt with its label under it (Map), or `small`, 36 pt with the label for screen readers only. */
function RoundButton({
  icon,
  glyph,
  label,
  on,
  small,
  onPress,
}: {
  icon?: "map" | "tune";
  glyph?: string;
  label: string;
  on?: boolean;
  small?: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={on === undefined ? "button" : "switch"}
      accessibilityState={on === undefined ? undefined : { checked: on }}
      accessibilityLabel={label}
      hitSlop={small ? 4 : undefined}
      style={({ pressed: down }) => [styles.round, down && pressed]}
    >
      <View
        style={[
          styles.roundFace,
          small && styles.smallFace,
          { backgroundColor: on ? theme.brandTint : theme.surface, borderColor: on ? theme.brandTint : theme.cardEdge },
        ]}
      >
        {icon ? (
          <Icon name={icon} size={20} color={theme.text} />
        ) : (
          <ThemedText lang="zh" plain style={[styles.glyph, { color: on ? theme.brandOnTint : theme.text }]}>
            {glyph}
          </ThemedText>
        )}
      </View>
      {!small && (
        <ThemedText type="caption" themeColor="textSecondary" numberOfLines={1} style={styles.roundLabel}>
          {label}
        </ThemedText>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  flexShrink: { flexShrink: 1 },
  bold: { fontWeight: 700 },
  onInk: { color: "#FFFFFF" },
  content: { paddingHorizontal: 16, gap: 10 },
  topRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: -6 },
  header: { flexDirection: "row", alignItems: "flex-start", gap: 8, paddingBottom: 2 },
  placeName: { fontSize: 28, lineHeight: 34 },
  placeRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  round: { alignItems: "center", gap: 3 },
  roundFace: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  smallFace: { width: 36, height: 36, borderRadius: 18 },
  roundLabel: { fontSize: 11 },
  glyph: { fontSize: 18, lineHeight: 22, fontWeight: 700 },
  places: { borderRadius: 16, borderWidth: 1.5, paddingHorizontal: 14 },
  placeItem: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 50 },
  filters: { gap: 8, paddingVertical: 2 },
  hint: { textAlign: "center", padding: 16 },
  statusCover: { position: "absolute", top: 0, left: 0, right: 0 },
  dock: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  whereTo: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    height: 58,
    borderRadius: 29,
    paddingLeft: 20,
    paddingRight: 10,
  },
  planDay: { height: 38, borderRadius: 19, paddingHorizontal: 14, justifyContent: "center" },
  mic: { width: 58, height: 58, borderRadius: 29, alignItems: "center", justifyContent: "center" },
});
