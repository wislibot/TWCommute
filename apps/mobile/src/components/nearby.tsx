import type { BikeStation, StopSummary } from "@twc/contracts";
import { displayName } from "@twc/i18n";
import { router } from "expo-router";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, View } from "react-native";
import { LiveDot } from "@/components/badges";
import { DepartureRow } from "@/components/departure-row";
import { Icon, MODE_ICONS } from "@/components/icon";
import { ThemedText } from "@/components/themed-text";
import { GroupHeader, IconTile } from "@/components/ui";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useTheme } from "@/hooks/use-theme";
import { groupStopsByName, nextByRoute, type StopGroup } from "@/lib/departures";
import { formatDistance } from "@/lib/format";
import { bikeLevel, distanceMeters } from "@/lib/geo";
import { useBoards, useLocale } from "@/lib/hooks";
import { legColor } from "@/lib/modes";

/** Stop boards fetched for the home screen; stops sharing a name count once each. */
const MAX_BOARDS = 6;
const MAX_PLACES = 4;
const ROUTES_PER_PLACE = 4;

/** The places shown on the home screen (and pinned on its map), nearest first. */
export function nearbyPlaces(stops: readonly StopSummary[]): StopGroup[] {
  return groupStopsByName(stops, MAX_BOARDS).slice(0, MAX_PLACES);
}

/** Each nearby place, then the next departure of its routes. Drawn straight on the sheet. */
export function NearbyDepartures({ places }: { places: StopGroup[] }) {
  const { t } = useTranslation();
  const ids = places.flatMap((g) => g.ids);
  const boards = useBoards(ids);
  const now = Date.now();

  return (
    <>
      {places.map((g) => {
        const results = g.ids.map((id) => boards[ids.indexOf(id)]);
        const departures = nextByRoute(
          results.flatMap((r) => r?.data?.departures ?? []),
          now,
          ROUTES_PER_PLACE,
        );
        const loading = results.some((r) => r?.isLoading);
        return (
          <View key={g.name}>
            <PlaceHeader place={g} />
            {departures.map((d, i) => (
              <DepartureRow key={`${d.routeId}-${d.headsign}-${d.scheduled}`} dep={d} now={now} first={i === 0} />
            ))}
            {departures.length === 0 && (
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
      onPress={() => stopId && router.push({ pathname: "/stop/[id]", params: { id: stopId } })}
      style={({ pressed }) => [styles.placeHeader, pressed && { opacity: 0.6 }]}
    >
      {mode && <IconTile name={MODE_ICONS[mode]} size={26} bg={legColor(mode, undefined, dark)} fg="#FFFFFF" />}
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
function stationName(s: BikeStation, locale: ReturnType<typeof useLocale>) {
  const own = locale === "ja" ? s.name.ja : locale === "ko" ? s.name.ko : undefined;
  return own ? displayName(s.name, locale) : { primary: s.name.zh, secondary: s.name.en };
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
            <LiveDot size={6} />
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
          <View
            key={s.id}
            style={[
              styles.bikeRow,
              i > 0 && { borderTopColor: theme.border, borderTopWidth: StyleSheet.hairlineWidth },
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
          </View>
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
  placeHeader: { flexDirection: "row", alignItems: "center", gap: 10, paddingTop: 12, paddingBottom: 6 },
  placeName: { fontSize: 18, lineHeight: 23 },
  empty: { paddingVertical: 14 },
  hint: { textAlign: "center", padding: 16 },
  bikeRow: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 72, paddingVertical: 6 },
  counts: { flexDirection: "row", alignItems: "flex-end", gap: 10 },
  countRule: { width: StyleSheet.hairlineWidth, height: 40 },
  count: { alignItems: "center", minWidth: 36 },
  countLabel: { fontSize: 11, lineHeight: 14, fontWeight: 600 },
});
