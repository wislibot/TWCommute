import { GeoJSONSource, Layer, Marker } from "@maplibre/maplibre-react-native";
import { useLocalSearchParams } from "expo-router";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { TpassBadge } from "@/components/badges";
import { DataCredit } from "@/components/data-credit";
import { BackButton } from "@/components/form";
import { Icon } from "@/components/icon";
import { DurationText, TripFacts } from "@/components/itinerary-card";
import { LegList } from "@/components/leg-list";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { TransitMap } from "@/components/transit-map";
import { Radii } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { DEFAULT_CENTER } from "@/lib/config";
import { formatTime } from "@/lib/format";
import { boundsOf, itineraryGeoJson } from "@/lib/geo";
import { useLocale, usePlan } from "@/lib/hooks";
import { useDraft } from "@/lib/store";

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

  if (!itinerary || !geojson) {
    return (
      <ThemedView style={styles.center}>
        <ThemedText themeColor="textSecondary">{t("results.noRoutes")}</ThemedText>
      </ThemedView>
    );
  }
  return (
    <ThemedView type="sheet" style={styles.flex}>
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
        </SafeAreaView>
      </View>
      <View
        style={[styles.sheet, { backgroundColor: theme.sheet, borderColor: theme.cardEdge, shadowColor: theme.shadow }]}
      >
        <View style={[styles.grabber, { backgroundColor: theme.textTertiary }]} />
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
      </View>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  map: { height: "34%" },
  back: { position: "absolute", top: 0, left: 16, paddingTop: 8 },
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
