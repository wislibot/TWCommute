import { GeoJSONSource, Layer, Marker } from "@maplibre/maplibre-react-native";
import type { Itinerary } from "@twc/contracts";
import { router, useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { TpassBadge } from "@/components/badges";
import { DataCredit } from "@/components/data-credit";
import { BackButton, Footer, PrimaryButton } from "@/components/form";
import { Icon } from "@/components/icon";
import { DurationText, TripFacts } from "@/components/itinerary-card";
import { LegList } from "@/components/leg-list";
import { RoutePlate } from "@/components/route-card";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { TransitMap } from "@/components/transit-map";
import { Radii } from "@/constants/theme";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useTheme } from "@/hooks/use-theme";
import { DEFAULT_CENTER } from "@/lib/config";
import { formatTime, routeName } from "@/lib/format";
import { boundsOf, itineraryGeoJson } from "@/lib/geo";
import { useLocale, useNow, usePlan } from "@/lib/hooks";
import { prepare, startJourney } from "@/lib/journey";
import { legColor } from "@/lib/modes";
import { useDraft, useJourney, useSettings } from "@/lib/store";
import { pastTrip } from "@/lib/trips";

/** One route: the map with the route and a destination flag, then a sheet with the summary and timeline. */
export default function ItineraryScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const locale = useLocale();
  const insets = useSafeAreaInsets();
  const { index } = useLocalSearchParams<{ index: string }>();
  const plan = usePlan(useDraft((s) => s.submitted));
  const itinerary = plan.data?.itineraries[Number(index)];
  const geojson = useMemo(() => (itinerary ? itineraryGeoJson(itinerary) : null), [itinerary]);
  const bounds = useMemo(
    () => boundsOf(geojson?.features.flatMap((f) => f.geometry.coordinates as [number, number][]) ?? []),
    [geojson],
  );
  const end = itinerary?.legs.at(-1)?.to;
  const [showMap, setShowMap] = useState(false);

  if (!itinerary || !geojson) {
    return (
      <ThemedView style={styles.center}>
        <ThemedText themeColor="textSecondary">{t("results.noRoutes")}</ThemedText>
      </ThemedView>
    );
  }
  return (
    <ThemedView type="sheet" style={styles.flex}>
      {showMap ? (
        <View style={styles.map}>
          <TransitMap center={DEFAULT_CENTER} bounds={bounds} showUser>
            <GeoJSONSource id="route" data={geojson}>
              <Layer
                id="route-casing"
                type="line"
                filter={["!", ["get", "dashed"]]}
                layout={{ "line-cap": "round", "line-join": "round" }}
                paint={{ "line-color": theme.sheet, "line-width": 9 }}
              />
              <Layer
                id="route-line"
                type="line"
                filter={["!", ["get", "dashed"]]}
                layout={{ "line-cap": "round", "line-join": "round" }}
                paint={{ "line-color": ["get", "color"], "line-width": 6 }}
              />
              <Layer
                id="route-walk"
                type="line"
                filter={["get", "dashed"]}
                layout={{ "line-cap": "round", "line-join": "round" }}
                paint={{ "line-color": theme.tint, "line-width": 4.5, "line-dasharray": [0.1, 1.8] }}
              />
            </GeoJSONSource>
            {end && (
              <Marker lngLat={[end.lon, end.lat]} anchor="bottom" offset={[0, -6]}>
                <View style={[styles.flag, { backgroundColor: theme.tint, shadowColor: theme.tint }]}>
                  <Icon name="flag" size={13} color="#FFFFFF" />
                  <ThemedText type="footnote" lang="zh" style={styles.flagText} numberOfLines={1}>
                    {end.name}
                  </ThemedText>
                </View>
              </Marker>
            )}
          </TransitMap>
          <SafeAreaView edges={["top"]} style={styles.back} pointerEvents="box-none">
            <BackButton />
            <InkButton label={t("line.hideMap")} onPress={() => setShowMap(false)} light />
          </SafeAreaView>
        </View>
      ) : (
        <TripHeader itinerary={itinerary} onMap={() => setShowMap(true)} />
      )}
      <ScrollView contentContainerStyle={[styles.sheetContent, { paddingBottom: insets.bottom + 16 }]}>
        <View style={styles.summary}>
          <ThemedText type="title3" style={styles.times}>
            {formatTime(itinerary.start, locale)} – {formatTime(itinerary.end, locale)}
          </ThemedText>
          <DurationText seconds={itinerary.durationSeconds} />
        </View>
        <View style={styles.tags}>
          {itinerary.tpass && <TpassBadge tpass={itinerary.tpass} />}
          <TripFacts itinerary={itinerary} />
        </View>
        <LegList itinerary={itinerary} />
        <DataCredit />
      </ScrollView>
      <Footer>
        <PrimaryButton
          title={t("journey.start")}
          icon="navigate"
          onPress={() => {
            // A copy: a later plan (the results refresh) must not change the trip being followed.
            useJourney.getState().start(itinerary, startJourney(prepare(itinerary), Date.now()));
            useSettings.getState().addPastTrip(pastTrip(itinerary, useDraft.getState().to));
            router.push("/journey");
          }}
        />
      </Footer>
    </ThemedView>
  );
}

/** Ink, like the display in the train: always dark, in light and dark mode. */
const INK = "#13294B";
const INK_TEXT = "#C9D4E5";
const NEXT = "#FFB547";

/** A pill button on the ink header (or, `light`, over the map). */
function InkButton({ label, onPress, light }: { label: string; onPress: () => void; light?: boolean }) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed: down }) => [
        styles.inkButton,
        { backgroundColor: light ? theme.surface : "#2B4A7A" },
        down && { opacity: 0.7 },
      ]}
    >
      <Icon name="map" size={16} color={light ? theme.text : "#FFFFFF"} />
      <ThemedText type="small" style={[styles.bold, { color: light ? theme.text : "#FFFFFF" }]}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

/**
 * The trip's head, like the next-stop display in a train: the first ride's plate and direction,
 * where to board in big type with the minutes until it leaves, then the whole trip as a line of the
 * places where you board, change and get off, with their times.
 */
function TripHeader({ itinerary, onMap }: { itinerary: Itinerary; onMap: () => void }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const dark = useColorScheme() === "dark";
  const now = useNow();
  const insets = useSafeAreaInsets();
  const rides = itinerary.legs.filter((l) => l.mode !== "WALK");
  const first = rides[0];
  const last = rides.at(-1);
  const leaves = Date.parse(first ? (first.start.estimated ?? first.start.scheduled) : itinerary.start);
  const minutes = Math.max(0, Math.round((leaves - now) / 60_000));
  const headsign = first && ((locale !== "zh-TW" && first.headsignEn) || first.headsign);
  // The places on the line: where each ride starts, and where the last one ends.
  const nodes = [
    ...rides.map((l) => ({ name: l.from.bikeStation?.name ?? l.from.name, time: l.start })),
    ...(last ? [{ name: last.to.bikeStation?.name ?? last.to.name, time: last.end }] : []),
  ];
  return (
    <View style={[styles.ink, { paddingTop: insets.top + 8 }]}>
      <View style={styles.inkTop}>
        <BackButton />
        <View style={styles.flex} />
        <InkButton label={t("home.map")} onPress={onMap} />
      </View>
      {first && (
        <View style={styles.inline}>
          <RoutePlate
            mode={first.mode}
            shortName={routeName(first.route?.shortName, first.route?.shortNameEn, locale)}
            trainClass={first.route?.trainClass}
            color={first.route?.color}
          />
          {headsign && (
            <ThemedText type="small" lang="zh" style={[styles.bold, { color: INK_TEXT }]} numberOfLines={1}>
              {t("line.to", { headsign })}
            </ThemedText>
          )}
        </View>
      )}
      <View style={styles.inkMiddle}>
        <View style={styles.flexShrink}>
          <ThemedText type="footnote" style={[styles.bold, { color: INK_TEXT }]}>
            {first ? t("line.boardAt") : t("results.details")}
          </ThemedText>
          <ThemedText lang="zh" style={styles.next} numberOfLines={2}>
            {nodes[0]?.name ?? ""}
          </ThemedText>
          <ThemedText type="headline" style={styles.onInk}>
            {formatTime(new Date(leaves).toISOString(), locale)}
          </ThemedText>
        </View>
        {first && minutes <= 99 && (
          <View style={styles.inkCount}>
            <ThemedText style={styles.inkMinutes}>{minutes}</ThemedText>
            <ThemedText type="caption" style={[styles.bold, { color: INK_TEXT }]}>
              {t("common.minUnit")}
            </ThemedText>
          </View>
        )}
      </View>
      {nodes.length > 1 && (
        <View style={styles.tripLine} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {nodes.map((n, i) => {
            const ride = rides[i];
            const lastNode = i === nodes.length - 1;
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: places of one trip in order.
              <View key={i} style={lastNode ? styles.tripEnd : styles.tripStep}>
                <View style={styles.tripTrack}>
                  {!lastNode && ride && (
                    <View
                      style={[styles.tripRide, { backgroundColor: legColor(ride.mode, ride.route?.color, dark) }]}
                    />
                  )}
                  <View style={[lastNode ? styles.tripLast : styles.tripNode, i === 0 && { borderColor: NEXT }]} />
                </View>
                <ThemedText
                  lang="zh"
                  plain
                  style={[styles.tripName, i === 0 && { color: NEXT }, lastNode && styles.endText]}
                  numberOfLines={2}
                >
                  {n.name}
                </ThemedText>
                <ThemedText style={[styles.tripTime, lastNode && styles.endText]}>
                  {formatTime(n.time.estimated ?? n.time.scheduled, locale)}
                </ThemedText>
              </View>
            );
          })}
        </View>
      )}
      {last && (
        <ThemedText type="small" lang="zh" style={[styles.bold, styles.onInk]}>
          {t("line.getOffAt", {
            place: last.to.name,
            time: formatTime(last.end.estimated ?? last.end.scheduled, locale),
          })}
        </ThemedText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  map: { height: "40%" },
  back: {
    position: "absolute",
    top: 0,
    left: 16,
    right: 16,
    paddingTop: 8,
    flexDirection: "row",
    justifyContent: "space-between",
  },
  flexShrink: { flexShrink: 1 },
  bold: { fontWeight: 700 },
  onInk: { color: "#FFFFFF" },
  inline: { flexDirection: "row", alignItems: "center", gap: 8 },
  ink: { backgroundColor: INK, paddingHorizontal: 16, paddingBottom: 16, gap: 12 },
  inkTop: { flexDirection: "row", alignItems: "center" },
  inkButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 40,
    borderRadius: 20,
    paddingHorizontal: 14,
  },
  inkMiddle: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: 8 },
  next: { color: NEXT, fontSize: 34, lineHeight: 40, fontWeight: 800 },
  inkCount: { alignItems: "center" },
  inkMinutes: { color: "#FFFFFF", fontSize: 44, lineHeight: 48, fontWeight: 800, fontVariant: ["tabular-nums"] },
  tripLine: { flexDirection: "row", paddingRight: 10 },
  endText: { marginLeft: -66, textAlign: "right" },
  tripStep: { flex: 1, gap: 4 },
  tripEnd: { width: 0, gap: 4, overflow: "visible" },
  tripTrack: { height: 20, justifyContent: "center" },
  tripRide: { height: 4, marginRight: 0 },
  tripNode: {
    position: "absolute",
    left: 0,
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 3,
    borderColor: "#FFFFFF",
    backgroundColor: INK,
  },
  tripLast: {
    position: "absolute",
    left: -10,
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 5,
    borderColor: "#FFFFFF",
    backgroundColor: INK,
  },
  tripName: { color: "#FFFFFF", fontSize: 11, lineHeight: 14, fontWeight: 700, width: 76 },
  tripTime: { color: INK_TEXT, fontSize: 11, lineHeight: 14, width: 76 },
  sheet: {
    flex: 1,
    marginTop: -Radii.sheet,
    borderTopLeftRadius: Radii.sheet,
    borderTopRightRadius: Radii.sheet,
    borderTopWidth: StyleSheet.hairlineWidth,
    shadowOpacity: 0.1,
    shadowRadius: 32,
    shadowOffset: { width: 0, height: -10 },
    elevation: 16,
  },
  grabber: { alignSelf: "center", width: 36, height: 5, borderRadius: 3, marginTop: 8, opacity: 0.35 },
  sheetContent: { paddingHorizontal: 16, paddingTop: 10, gap: 10 },
  summary: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end" },
  times: { fontVariant: ["tabular-nums"] },
  tags: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, paddingBottom: 4 },
  flag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    minHeight: 36,
    borderRadius: 10,
    paddingLeft: 8,
    paddingRight: 10,
    paddingVertical: 3,
    shadowOpacity: 0.35,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  flagText: { color: "#FFFFFF", fontWeight: 700 },
});
