import { type CameraRef, GeoJSONSource, Layer } from "@maplibre/maplibre-react-native";
import type { RouteView } from "@twc/contracts";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, Pressable, type ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { LiveDot } from "@/components/badges";
import { DataCredit } from "@/components/data-credit";
import { BackButton, ErrorState } from "@/components/form";
import { Icon, modeIcon } from "@/components/icon";
import { RoutePlate } from "@/components/route-card";
import { BottomSheet, SheetScrollView } from "@/components/sheet";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { TransitMap } from "@/components/transit-map";
import { pressed, Segmented } from "@/components/ui";
import { VehicleCard, VehicleLayer } from "@/components/vehicle-layer";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useTheme } from "@/hooks/use-theme";
import { DEFAULT_CENTER } from "@/lib/config";
import { formatTime, routeName } from "@/lib/format";
import { boundsOf } from "@/lib/geo";
import { useLocale, useNow, useRoute } from "@/lib/hooks";
import { legColor } from "@/lib/modes";
import { nextTime, stopWhen } from "@/lib/route";
import { useSettings } from "@/lib/store";

const SHEET_STOPS = [0.24, 0.55, 0.88];
/** Each stop's row on the list; buses are drawn between rows by their place between stops. */
const ROW = 52;
const RAIL_X = 28;

type Tab = "stops" | "times";

/**
 * One route: its line and stops on the map with its buses moving on it, and a sheet listing the
 * stops with the minutes to the next bus at each (a train: the time it gets there), opened at the
 * rider's stop, and the day's times there.
 */
export default function RouteScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const dark = useColorScheme() === "dark";
  const locale = useLocale();
  const insets = useSafeAreaInsets();
  const { height: screen } = useWindowDimensions();
  const params = useLocalSearchParams<{ id: string; stop?: string; lat?: string; lon?: string }>();
  const lastPosition = useSettings((s) => s.lastPosition);
  // The stop they came from, else where they were (a switch of direction passes the stop's place).
  const rider = useMemo((): Record<string, string | number> => {
    if (params.stop) return { stop: params.stop };
    if (params.lat && params.lon) return { lat: Number(params.lat), lon: Number(params.lon) };
    return lastPosition ? { lat: lastPosition.lat, lon: lastPosition.lon } : {};
  }, [params.stop, params.lat, params.lon, lastPosition]);
  const q = useRoute(params.id, rider);
  const view = q.data?.route.id === params.id ? q.data : undefined;
  const now = useNow(5000);
  const [tab, setTab] = useState<Tab>("stops");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = view?.vehicles.find((v) => v.id === selectedId);
  const rail = view?.route.mode === "RAIL";
  const color = view ? legColor(view.route.mode, view.route.color, dark) : theme.tint;
  const english = locale !== "zh-TW";

  // Frame the whole route once, above the sheet.
  const camera = useRef<CameraRef>(null);
  const [mapReady, setMapReady] = useState(false);
  const framed = useRef<string | null>(null);
  useEffect(() => {
    if (!mapReady || !view || framed.current === view.route.id) return;
    const box = boundsOf(view.shape);
    if (!box) return;
    framed.current = view.route.id;
    camera.current?.fitBounds(box, {
      padding: { top: insets.top + 72, bottom: Math.round((SHEET_STOPS[1] ?? 0.5) * screen) + 24, left: 40, right: 40 },
      duration: 500,
    });
  }, [mapReady, view, insets.top, screen]);

  // Open the list at the rider's stop.
  const list = useRef<ScrollView>(null);
  const scrolled = useRef<string | null>(null);
  useEffect(() => {
    const key = `${view?.route.id}|${tab}`;
    if (!view || scrolled.current === key) return;
    // Noted even with nowhere to scroll to, so coming back to this route or tab scrolls again.
    scrolled.current = key;
    if (view.you === undefined || tab !== "stops") return;
    const y = Math.max(0, (view.you - 2) * ROW);
    requestAnimationFrame(() => list.current?.scrollTo({ y, animated: false }));
  }, [view, tab]);

  const other = () => {
    if (!view?.reverseId) return;
    const here = view.you !== undefined ? view.stops[view.you] : undefined;
    setSelectedId(null);
    router.setParams({
      id: view.reverseId,
      stop: undefined,
      ...(here ? { lat: String(here.lat), lon: String(here.lon) } : {}),
    } as never);
  };

  const headsign = view && ((english && view.route.headsignEn) || view.route.headsign);

  return (
    <ThemedView type="map" style={styles.flex}>
      <TransitMap center={DEFAULT_CENTER} zoom={13} cameraRef={camera} showUser onReady={() => setMapReady(true)}>
        {view && view.shape.length > 1 && (
          <GeoJSONSource
            id="route-line"
            data={{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: view.shape } }}
          >
            <Layer
              id="route-casing"
              type="line"
              layout={{ "line-cap": "round", "line-join": "round" }}
              paint={{ "line-color": "#FFFFFF", "line-width": 9 }}
            />
            <Layer
              id="route-stroke"
              type="line"
              layout={{ "line-cap": "round", "line-join": "round" }}
              paint={{ "line-color": color, "line-width": 5 }}
            />
          </GeoJSONSource>
        )}
        {view && (
          <GeoJSONSource
            id="route-stops"
            data={{
              type: "FeatureCollection",
              features: view.stops.map((s, i) => ({
                type: "Feature",
                id: s.id,
                properties: { you: i === view.you },
                geometry: { type: "Point", coordinates: [s.lon, s.lat] },
              })),
            }}
            onPress={(e) => {
              const id = e.nativeEvent.features[0]?.id;
              if (typeof id === "string") router.push({ pathname: "/stop/[id]", params: { id } });
            }}
          >
            <Layer
              id="route-stop-dots"
              type="circle"
              minzoom={11}
              paint={{
                "circle-radius": ["case", ["get", "you"], 7, 4],
                "circle-color": ["case", ["get", "you"], theme.tint, theme.stopNode],
                "circle-stroke-width": ["case", ["get", "you"], 3, 2],
                "circle-stroke-color": ["case", ["get", "you"], "#FFFFFF", color],
              }}
            />
          </GeoJSONSource>
        )}
        {view && <VehicleLayer vehicles={view.vehicles} selected={selectedId} onPress={(v) => setSelectedId(v.id)} />}
      </TransitMap>

      <SafeAreaView edges={["top"]} style={styles.top} pointerEvents="box-none">
        <BackButton />
      </SafeAreaView>
      {selected && (
        <SafeAreaView edges={["top"]} style={styles.card} pointerEvents="box-none">
          <VehicleCard vehicle={selected} onClose={() => setSelectedId(null)} />
        </SafeAreaView>
      )}

      <BottomSheet
        stops={SHEET_STOPS}
        header={
          <View style={styles.head}>
            <View style={styles.titleRow}>
              {view && (
                <RoutePlate
                  mode={view.route.mode}
                  shortName={routeName(view.route.name, view.route.nameEn, locale)}
                  trainClass={view.route.trainClass}
                  color={view.route.color}
                />
              )}
              <ThemedText type="headline" lang="zh" numberOfLines={2} style={styles.flex}>
                {headsign ? t("line.to", { headsign }) : view ? t(`leg.${view.route.mode}`) : ""}
              </ThemedText>
              {view?.reverseId && (
                <Pressable
                  onPress={other}
                  accessibilityRole="button"
                  hitSlop={8}
                  style={({ pressed: down }) => [styles.reverse, { backgroundColor: theme.surface }, down && pressed]}
                >
                  <Icon name="swap" size={13} color={theme.brandOnTint} />
                  <ThemedText type="caption" style={[styles.bold, { color: theme.brandOnTint }]}>
                    {t("route.reverse")}
                  </ThemedText>
                </Pressable>
              )}
            </View>
            {view && !rail && (
              <Segmented
                options={[
                  { value: "stops", label: t("route.stops") },
                  { value: "times", label: t("route.timetable") },
                ]}
                value={tab}
                onChange={setTab}
              />
            )}
          </View>
        }
      >
        {q.isLoading ? (
          <ActivityIndicator style={styles.loading} color={theme.textSecondary} />
        ) : !view ? (
          <View style={styles.pad}>
            {q.isError ? (
              <ErrorState error={q.error} onRetry={() => q.refetch()} />
            ) : (
              <ThemedText themeColor="textSecondary">{t("route.notFound")}</ThemedText>
            )}
          </View>
        ) : (
          // One scroll per tab: the stop list opens at the rider's stop, the times at the top.
          <SheetScrollView key={tab} ref={list} contentContainerStyle={{ paddingBottom: insets.bottom + 16 }}>
            {tab === "stops" || rail ? (
              <StopList view={view} color={color} now={now} />
            ) : (
              <Times view={view} now={now} />
            )}
            <View style={styles.pad}>
              <DataCredit />
            </View>
          </SheetScrollView>
        )}
      </BottomSheet>
    </ThemedView>
  );
}

/** The stops top to bottom on a line in the route's colour, each with when the next bus gets there, and the buses between them. */
function StopList({ view, color, now }: { view: RouteView; color: string; now: number }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const locale = useLocale();
  const english = locale !== "zh-TW";
  const n = view.stops.length;
  return (
    <View style={{ height: n * ROW }}>
      <View style={[styles.rail, { top: ROW / 2, height: Math.max(0, (n - 1) * ROW), backgroundColor: color }]} />
      {view.stops.map((s, i) => {
        const mine = i === view.you;
        const when = stopWhen(s, i, view, now);
        const passed = when.kind === "time" && when.passed;
        return (
          <Pressable
            // biome-ignore lint/suspicious/noArrayIndexKey: the route's stops in order; a loop passes a stop twice.
            key={`${s.id}-${i}`}
            onPress={() => router.push({ pathname: "/stop/[id]", params: { id: s.id } })}
            accessibilityRole="button"
            style={({ pressed: down }) => [styles.stop, mine && { backgroundColor: theme.liveTint }, down && pressed]}
          >
            <View
              style={[
                mine ? styles.youNode : styles.node,
                { borderColor: mine ? theme.surface : color, backgroundColor: mine ? theme.tint : theme.stopNode },
              ]}
            />
            <View style={styles.flex}>
              <ThemedText
                type={mine ? "headline" : "default"}
                lang="zh"
                numberOfLines={1}
                themeColor={passed ? "textTertiary" : undefined}
              >
                {(english && s.nameEn) || s.name}
              </ThemedText>
              {mine && (
                <ThemedText type="caption" style={[styles.bold, { color: theme.brandOnTint }]}>
                  {t("route.yourStop")}
                </ThemedText>
              )}
            </View>
            {/* "No bus yet" holds for every stop at once: said at the rider's stop only. */}
            {/* "No bus yet" is said once: at the rider's stop, or at the first stop without one. */}
            {(when.kind !== "notYet" || mine || (view.you === undefined && i === 0)) && (
              <When when={when} live={s.live === true} />
            )}
          </Pressable>
        );
      })}
      {view.vehicles.map((v) => (
        <View
          key={v.id}
          pointerEvents="none"
          style={[
            styles.bus,
            { top: v.progress * ROW + ROW / 2 - 11, backgroundColor: color, borderColor: theme.sheet },
          ]}
        >
          <Icon name={modeIcon(v.mode, view.route.id)} size={12} color="#FFFFFF" />
        </View>
      ))}
    </View>
  );
}

function When({ when, live }: { when: ReturnType<typeof stopWhen>; live: boolean }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const locale = useLocale();
  switch (when.kind) {
    case "arriving":
      return (
        <ThemedText type="headline" style={{ color: theme.urgent }}>
          {t("realtime.arriving")}
        </ThemedText>
      );
    case "minutes":
      return (
        <View style={styles.when}>
          {live && <LiveDot size={6} beat={when.minutes} />}
          <ThemedText type="headline" style={{ color: when.minutes <= 2 ? theme.urgent : theme.text }}>
            {when.minutes}
          </ThemedText>
          <ThemedText type="caption" themeColor="textSecondary">
            {t("common.minUnit")}
          </ThemedText>
        </View>
      );
    case "time":
      return (
        <View style={styles.when}>
          {live && !when.passed && <LiveDot size={6} beat={when.at} />}
          <ThemedText type="headline" themeColor={when.passed ? "textTertiary" : undefined}>
            {formatTime(new Date(when.at * 1000).toISOString(), locale)}
          </ThemedText>
        </View>
      );
    case "none":
    case "notYet":
      return (
        <ThemedText type="caption" themeColor="textTertiary">
          {t(when.kind === "none" ? "route.noService" : "route.notYet")}
        </ThemedText>
      );
    default:
      return null;
  }
}

/**
 * The day's times at the rider's stop (the first stop's, for a rider who is not near the route):
 * past ones grey, the next one marked; or how often it runs.
 */
function Times({ view, now }: { view: RouteView; now: number }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const locale = useLocale();
  const stop = view.times.length > 0 || view.you !== undefined ? view.stops[view.you ?? 0] : undefined;
  const next = nextTime(view.times, now);
  const first = view.times[0];
  const last = view.times.at(-1);
  const stopName = stop && ((locale !== "zh-TW" && stop.nameEn) || stop.name);
  return (
    <View style={styles.pad}>
      {stopName && (
        <ThemedText type="headline" lang="zh" style={styles.timesTitle}>
          {t("route.timesAt", { stop: stopName })}
        </ThemedText>
      )}
      {first && last && (
        <ThemedText type="small" themeColor="textSecondary">
          {[
            t("route.first", { time: formatTime(first, locale) }),
            t("route.last", { time: formatTime(last, locale) }),
          ].join(" · ")}
        </ThemedText>
      )}
      {view.times.length > 0 ? (
        <View style={styles.grid}>
          {view.times.map((time, i) => {
            const gone = next === -1 || i < next;
            const soon = i === next;
            return (
              <View
                key={time}
                style={[
                  styles.time,
                  soon && { backgroundColor: theme.tint },
                  !soon && { backgroundColor: theme.surface },
                ]}
              >
                <ThemedText
                  type="small"
                  style={[styles.tabular, soon && { color: "#FFFFFF", fontWeight: 700 }]}
                  themeColor={gone ? "textTertiary" : undefined}
                >
                  {formatTime(time, locale)}
                </ThemedText>
              </View>
            );
          })}
        </View>
      ) : view.headways?.length ? (
        <View style={styles.bands}>
          <ThemedText type="small" themeColor="textSecondary">
            {t("route.headwayNote")}
          </ThemedText>
          {view.headways.map((h) => (
            <ThemedText key={`${h.from}-${h.to}`} style={styles.tabular}>
              {t("route.every", h)}
            </ThemedText>
          ))}
        </View>
      ) : (
        <ThemedText themeColor="textSecondary" style={styles.timesTitle}>
          {t("route.noTimes")}
        </ThemedText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bold: { fontWeight: 700 },
  tabular: { fontVariant: ["tabular-nums"] },
  top: { position: "absolute", top: 0, left: 16, right: 16, paddingTop: 8 },
  card: { position: "absolute", top: 60, left: 16, right: 16 },
  head: { gap: 10 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  reverse: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    minHeight: 36,
    borderRadius: 18,
    paddingLeft: 8,
    paddingRight: 10,
  },
  loading: { marginTop: 32 },
  pad: { paddingHorizontal: 16, paddingTop: 8 },
  rail: { position: "absolute", left: RAIL_X - 2, width: 4, borderRadius: 2 },
  stop: { height: ROW, flexDirection: "row", alignItems: "center", gap: 12, paddingLeft: RAIL_X - 7, paddingRight: 16 },
  node: { width: 14, height: 14, borderRadius: 7, borderWidth: 3 },
  youNode: { width: 18, height: 18, borderRadius: 9, borderWidth: 3, marginLeft: -2, marginRight: -2 },
  bus: {
    position: "absolute",
    left: RAIL_X - 11,
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  when: { flexDirection: "row", alignItems: "baseline", gap: 4 },
  timesTitle: { paddingTop: 4 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingTop: 12 },
  time: { minWidth: 64, alignItems: "center", paddingVertical: 8, borderRadius: 10 },
  bands: { gap: 8, paddingTop: 12 },
});
