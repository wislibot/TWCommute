import type { BikeStation, Departure, StopSummary } from "@twc/contracts";
import { displayName } from "@twc/i18n";
import { router } from "expo-router";
import { type ReactNode, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, View } from "react-native";
import { LiveDot } from "@/components/badges";
import { Icon, modeIcon } from "@/components/icon";
import { RouteCard } from "@/components/route-card";
import { ThemedText } from "@/components/themed-text";
import { GroupHeader, IconTile, pressed } from "@/components/ui";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useTheme } from "@/hooks/use-theme";
import { departureTime, groupStopsByName, nextByRoute, pickPlaces, routeKey, type StopGroup } from "@/lib/departures";
import { formatDistance } from "@/lib/format";
import { bikeLevel, distanceMeters } from "@/lib/geo";
import { useBoards, useLocale, useNow } from "@/lib/hooks";
import { legColor } from "@/lib/modes";

/** Stop boards fetched per place on the home screen (a station's platforms, both lines both ways). */
const BOARDS_PER_PLACE = 4;
const MAX_PLACES = 4;
const ROUTES_PER_PLACE = 4;

/** The places shown on the home screen (and pinned on its map), nearest first, one of each kind first. */
export function nearbyPlaces(stops: readonly StopSummary[]): StopGroup[] {
  return pickPlaces(groupStopsByName(stops, stops.length, BOARDS_PER_PLACE), MAX_PLACES);
}

/**
 * The place a map dot stands for: the one its badge shows, its name says and a tap opens. A station
 * (the high-speed one first, as on the badge), not one of the bus poles merged into the same dot.
 */
export function dotPlace(stops: readonly StopSummary[]): StopGroup | undefined {
  const places = nearbyPlaces(stops);
  return (
    places.find((p) => p.ids.some((id) => id.includes("THSR"))) ??
    places.find((p) => p.modes.some((m) => m !== "BUS" && m !== "COACH" && m !== "WALK")) ??
    places[0]
  );
}

/**
 * Each nearby place, then a card for each of its next routes with the vehicles coming toward you,
 * as on Home. Drawn straight on the sheet.
 */
/** `under` goes below each place's header (the map card's exits). */
export function NearbyDepartures({ places, under }: { places: StopGroup[]; under?: ReactNode }) {
  const { t } = useTranslation();
  const ids = places.flatMap((g) => g.ids);
  const boards = useBoards(ids);
  const now = useNow(15_000);

  return (
    <>
      {places.map((g) => {
        const results = g.ids.map((id) => boards[ids.indexOf(id)]);
        // Each departure with the stop it leaves from, so its route opens with you at that platform.
        const all = g.ids.flatMap((id, i) => (results[i]?.data?.departures ?? []).map((d) => ({ d, id })));
        const deps = all.map((x) => x.d);
        const routes = nextByRoute(deps, now, ROUTES_PER_PLACE).map((first) =>
          deps
            .filter((d) => routeKey(d) === routeKey(first) && departureTime(d) >= now - 60_000)
            .sort((a, b) => departureTime(a) - departureTime(b)),
        );
        const loading = results.some((r) => r?.isLoading);
        return (
          <View key={g.name} style={styles.cards}>
            <PlaceHeader place={g} />
            {under}
            {routes.map((same) => {
              const first = same[0] as Departure;
              const stop = all.find((x) => x.d === first)?.id;
              return (
                <RouteCard
                  key={routeKey(first)}
                  deps={same}
                  now={now}
                  onPress={() =>
                    router.push({ pathname: "/route/[id]", params: { id: first.routeId, ...(stop ? { stop } : {}) } })
                  }
                />
              );
            })}
            {routes.length === 0 && (
              <ThemedText type="small" themeColor="textSecondary" style={styles.empty}>
                {loading ? t("common.loading") : t("stop.noDepartures")}
              </ThemedText>
            )}
          </View>
        );
      })}
    </>
  );
}

/** A place's name (with pinyin when on), its mode and distance; it opens the stop's board. */
function PlaceHeader({ place }: { place: StopGroup }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const dark = useColorScheme() === "dark";
  const mode = place.modes[0];
  const stopId = place.ids[0];
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() =>
        stopId && router.push({ pathname: "/stop/[id]", params: { id: stopId, ids: place.ids.join(",") } })
      }
      style={({ pressed }) => [styles.placeHeader, pressed && { opacity: 0.6 }]}
    >
      {mode && <IconTile name={modeIcon(mode, stopId)} size={26} bg={legColor(mode, undefined, dark)} fg="#FFFFFF" />}
      <View style={styles.flexShrink}>
        <ThemedText type="headline" lang="zh" style={styles.placeName} numberOfLines={2}>
          {place.name}
        </ThemedText>
        {(place.nameEn || mode) && (
          <ThemedText type="footnote" themeColor="textSecondary" numberOfLines={2}>
            {[place.nameEn, mode && t(`leg.${mode}`)].filter(Boolean).join(" · ")}
          </ThemedText>
        )}
      </View>
      <View style={styles.flex} />
      {place.distanceMeters !== undefined && (
        <ThemedText type="small" themeColor="textTertiary">
          {formatDistance(place.distanceMeters)}
        </ThemedText>
      )}
      <Icon name="chevron" size={16} color={theme.icon} />
    </Pressable>
  );
}

/**
 * A station's name as the sign shows it: Chinese first (with pinyin when on), then the English name;
 * a Japanese or Korean name, when there is one, comes first instead.
 */
export function stationName(s: BikeStation, locale: ReturnType<typeof useLocale>) {
  const own = locale === "ja" ? s.name.ja : locale === "ko" ? s.name.ko : undefined;
  return own ? displayName(s.name, locale) : { primary: s.name.zh, secondary: s.name.en };
}

/** A YouBike station's own screen: the dock on the map with the walk to it. */
export function openBike(s: Pick<BikeStation, "id" | "lat" | "lon">) {
  router.push({ pathname: "/bike/[id]", params: { id: s.id, lat: String(s.lat), lon: String(s.lon) } });
}

/** The nearest YouBike stations: bikes to rent and free docks, in big condensed numbers. */
export function NearbyBikes({
  stations,
  from,
}: {
  stations: readonly BikeStation[] | undefined;
  from: { lat: number; lon: number } | null;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const locale = useLocale();
  const nearest = useMemo(() => {
    if (!stations) return [];
    return stations
      .map((s) => ({ s, d: from ? distanceMeters(from, s) : null }))
      .sort((a, b) => (a.d ?? 0) - (b.d ?? 0))
      .slice(0, 12);
  }, [stations, from]);

  if (!stations) {
    return (
      <ThemedText type="small" themeColor="textSecondary" style={styles.hint}>
        {t("bike.zoomIn")}
      </ThemedText>
    );
  }
  return (
    <View>
      <GroupHeader
        title={t("bike.nearby")}
        trailing={
          <View style={styles.inline}>
            <LiveDot size={6} beat={stations} />
            <ThemedText type="caption" style={[styles.bold, { color: theme.success }]}>
              {t("realtime.live")}
            </ThemedText>
          </View>
        }
      />
      {nearest.map(({ s, d }, i) => {
        const level = bikeLevel(s);
        const active = s.status === "active";
        const empty = level === "none";
        const name = stationName(s, locale);
        return (
          <Pressable
            key={s.id}
            onPress={() => openBike(s)}
            accessibilityRole="button"
            style={({ pressed: down }) => [
              styles.bikeRow,
              i > 0 && { borderTopColor: theme.border, borderTopWidth: StyleSheet.hairlineWidth },
              down && { opacity: 0.6 },
            ]}
          >
            <IconTile
              name="bike"
              bg={active && !empty ? "#FFB400" : theme.cautionBg}
              fg={active && !empty ? "#1A1300" : theme.cautionBody}
            />
            <View style={styles.flex}>
              <ThemedText type="smallBold" lang="zh" numberOfLines={2}>
                {name.primary}
              </ThemedText>
              <ThemedText type="caption" themeColor="textSecondary" numberOfLines={1}>
                {[name.secondary, d === null ? null : formatDistance(d)].filter(Boolean).join(" · ")}
              </ThemedText>
            </View>
            {active ? (
              <View style={styles.counts}>
                <Count
                  value={s.bikes}
                  label={empty ? t("bike.empty") : t("bike.bikes")}
                  color={empty ? theme.notice : theme.text}
                  labelColor={empty ? theme.cautionBody : undefined}
                />
                <View style={[styles.countRule, { backgroundColor: theme.border }]} />
                <Count value={s.docks} label={t("bike.docks")} color={theme.onFill} quiet />
              </View>
            ) : (
              <ThemedText type="caption" themeColor="textSecondary">
                {t("bike.closed")}
              </ThemedText>
            )}
          </Pressable>
        );
      })}
      {nearest.length === 0 && (
        <ThemedText type="small" themeColor="textSecondary" style={styles.hint}>
          {t("bike.none")}
        </ThemedText>
      )}
    </View>
  );
}

/**
 * A YouBike station as a Live Line card: its name and distance, the bikes to take now as a big
 * number (like a bus's minutes: red at none, amber at a few), then one bar of the station's racks
 * (bikes, e-bikes, free docks) and the three counts in words.
 */
export function BikeCard({
  station: s,
  distance,
  onPress,
}: {
  station: BikeStation;
  distance?: number;
  /** Opens the station; without it the card is only read (the station's own screen). */
  onPress?: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const locale = useLocale();
  const name = stationName(s, locale);
  const active = s.status === "active";
  const bikes = s.bikes ?? 0;
  const ebikes = Math.min(s.ebikes ?? 0, bikes);
  const docks = s.docks ?? 0;
  const total = Math.max(1, s.capacity ?? bikes + docks);
  const level = bikeLevel(s);
  const count = level === "none" ? theme.urgent : level === "few" ? theme.cautionBody : theme.text;
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? "button" : undefined}
      style={({ pressed: down }) => [
        styles.bikeCard,
        { backgroundColor: theme.surface, borderColor: theme.cardEdge },
        down && pressed,
      ]}
    >
      <View style={styles.bikeTop}>
        <View style={styles.bikeIcon}>
          <Icon name="bike" size={16} color="#1A1300" />
        </View>
        <View style={styles.flex}>
          <ThemedText type="headline" lang="zh" numberOfLines={2}>
            {name.secondary && locale !== "zh-TW" ? name.secondary : name.primary}
          </ThemedText>
          <ThemedText type="caption" lang="zh" themeColor="textSecondary" numberOfLines={1}>
            {[
              name.secondary && locale !== "zh-TW" ? name.primary : name.secondary,
              distance === undefined ? null : formatDistance(distance),
            ]
              .filter(Boolean)
              .join(" · ")}
          </ThemedText>
        </View>
        {active ? (
          // Bikes to take now, big like a bus's minutes; free docks only speak up when they run out.
          <View style={styles.when}>
            <View style={styles.whenCount}>
              <ThemedText style={[styles.bigCount, { color: count }]}>{bikes}</ThemedText>
              <ThemedText type="caption" style={[styles.bold, { color: count }]}>
                {t("bike.unit", { count: bikes })}
              </ThemedText>
            </View>
            {docks <= 2 ? (
              <View style={styles.inline}>
                <Icon name="warning" size={13} color={theme.notice} />
                <ThemedText type="caption" style={[styles.bold, { color: theme.cautionBody }]}>
                  {t("bike.fewDocks")}
                </ThemedText>
              </View>
            ) : (
              <View style={styles.inline}>
                <LiveDot size={6} beat={bikes} />
                <ThemedText type="caption" style={[styles.bold, { color: theme.success }]}>
                  {t("realtime.live")}
                </ThemedText>
              </View>
            )}
          </View>
        ) : (
          <ThemedText type="caption" themeColor="textSecondary" style={styles.bold}>
            {t("bike.closed")}
          </ThemedText>
        )}
      </View>
      {active && (
        <>
          <View style={[styles.rack, { backgroundColor: theme.border }]}>
            <View style={{ flex: bikes - ebikes, backgroundColor: "#F5B400" }} />
            <View style={{ flex: ebikes, backgroundColor: "#E8731A" }} />
            <View style={{ flex: Math.max(0, total - bikes) }} />
          </View>
          <ThemedText type="caption" style={styles.bold}>
            {t("bike.counts", { bikes, ebikes, docks })}
          </ThemedText>
        </>
      )}
    </Pressable>
  );
}

function Count({
  value,
  label,
  color,
  labelColor,
  quiet,
}: {
  value: number | null;
  label: string;
  color: string;
  labelColor?: string;
  quiet?: boolean;
}) {
  return (
    <View style={styles.count}>
      <ThemedText type="numCount" style={[{ color }, quiet && styles.bold]}>
        {value ?? "–"}
      </ThemedText>
      <ThemedText
        type="caption"
        themeColor="textSecondary"
        style={[styles.countLabel, labelColor ? { color: labelColor } : null]}
      >
        {label}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  flexShrink: { flexShrink: 1 },
  bold: { fontWeight: 700 },
  inline: { flexDirection: "row", alignItems: "center", gap: 6 },
  cards: { gap: 10 },
  placeHeader: { flexDirection: "row", alignItems: "center", gap: 10, paddingTop: 12, paddingBottom: 6 },
  placeName: { fontSize: 18, lineHeight: 23 },
  empty: { paddingVertical: 14 },
  hint: { textAlign: "center", padding: 16 },
  bikeCard: { borderRadius: 16, borderWidth: 1.5, padding: 14, gap: 10 },
  bikeTop: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  bikeIcon: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "#F5B400",
    alignItems: "center",
    justifyContent: "center",
  },
  when: { alignItems: "flex-end", minWidth: 56 },
  whenCount: { flexDirection: "row", alignItems: "baseline", gap: 3 },
  bigCount: { fontSize: 28, lineHeight: 32, fontWeight: 800, fontVariant: ["tabular-nums"] },
  rack: { flexDirection: "row", height: 12, borderRadius: 6, overflow: "hidden" },
  bikeRow: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 72, paddingVertical: 6 },
  counts: { flexDirection: "row", alignItems: "flex-end", gap: 10 },
  countRule: { width: StyleSheet.hairlineWidth, height: 40 },
  count: { alignItems: "center", minWidth: 36 },
  countLabel: { fontSize: 11, lineHeight: 14, fontWeight: 600 },
});
