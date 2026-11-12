import {
  type CameraRef,
  GeoJSONSource,
  Layer,
  Marker,
  type ViewStateChangeEvent,
} from "@maplibre/maplibre-react-native";
import type { BBox, StopSummary } from "@twc/contracts";
import { router } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { type NativeSyntheticEvent, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { BikeOutageNotice } from "@/components/bike-outage";
import { DataCredit } from "@/components/data-credit";
import { BackButton } from "@/components/form";
import { Icon, MODE_ICONS } from "@/components/icon";
import { NearbyBikes, NearbyDepartures, nearbyPlaces } from "@/components/nearby";
import { BottomSheet } from "@/components/sheet";
import { ThemedText } from "@/components/themed-text";
import { TransitMap } from "@/components/transit-map";
import { Chip, IconButton, MapButton, SearchField, Segmented } from "@/components/ui";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useTheme } from "@/hooks/use-theme";
import { errorText } from "@/lib/api";
import { DEFAULT_CENTER } from "@/lib/config";
import type { StopGroup } from "@/lib/departures";
import { bikesGeoJson, bikesOutOfService, spreadPins } from "@/lib/geo";
import { useBikes, useCurrentPosition, useLocale, useNearbyStops, usePinyin } from "@/lib/hooks";
import { legColor } from "@/lib/modes";
import { useDraft, useSettings } from "@/lib/store";

/** Only load bike stations once zoomed in far enough for the pins to be useful. */
const MIN_BIKE_ZOOM = 14;

type Tab = "departures" | "bikes";

function stopsGeoJson(stops: readonly StopSummary[], dark: boolean): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: "FeatureCollection",
    features: stops.map((s) => ({
      type: "Feature",
      id: s.id,
      properties: { color: legColor(s.modes[0] ?? "OTHER", undefined, dark) },
      geometry: { type: "Point", coordinates: [s.lon, s.lat] },
    })),
  };
}

/** A nearby place as a labelled pin: a React Native view over the map, so its name carries pinyin. */
function PlacePin({ place }: { place: StopGroup }) {
  const theme = useTheme();
  const dark = useColorScheme() === "dark";
  const mode = place.modes[0] ?? "OTHER";
  // One line fits one name: English outside Chinese, unless pinyin is on to match the signs.
  const locale = useLocale();
  const pinyin = usePinyin();
  const english = locale !== "zh-TW" && !pinyin ? place.nameEn : undefined;
  return (
    <View style={[styles.pin, { backgroundColor: legColor(mode, undefined, dark), shadowColor: theme.shadow }]}>
      <Icon name={MODE_ICONS[mode]} size={14} color="#FFFFFF" />
      <ThemedText type="small" lang={english ? undefined : "zh"} style={styles.pinText} numberOfLines={1}>
        {english ?? place.name}
      </ThemedText>
    </View>
  );
}

/**
 * The map, one tap from home: a sheet over it with search, the pinyin switch and settings, two
 * shortcuts, then a Departures / YouBike switch that changes both the list and the pins on the map.
 */
export default function MapScreen() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const theme = useTheme();
  const dark = useColorScheme() === "dark";
  const camera = useRef<CameraRef>(null);
  const { pos, locate } = useCurrentPosition();
  const [bbox, setBbox] = useState<BBox | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [zoom, setZoom] = useState(15);
  const [tab, setTab] = useState<Tab>("departures");
  const bikes = useBikes(bbox);
  const { lastPosition, setLastPosition, setPinyin } = useSettings();
  const pinyin = usePinyin();
  const { bikeShare, setBikeShare } = useDraft();
  // Until the phone's location arrives, start where the user was last seen rather than on Taipei.
  const target = pos ?? lastPosition;
  const nearby = useNearbyStops(target ?? { lat: DEFAULT_CENTER[1], lon: DEFAULT_CENTER[0] });
  const stops = nearby.data?.stops ?? [];
  const places = useMemo(() => nearbyPlaces(stops), [stops]);
  const pins = useMemo(() => spreadPins(places, zoom), [places, zoom]);
  const outage = bikes.data !== undefined && bikesOutOfService(bikes.data.stations);

  // A position that arrives before the map has loaded would be dropped, leaving the map on Taipei.
  const [targetLat, targetLon] = [target?.lat, target?.lon];
  const recenter = () => {
    if (targetLat !== undefined && targetLon !== undefined)
      camera.current?.flyTo({ center: [targetLon, targetLat], zoom: 15 });
  };
  // Center by itself only until the first GPS fix; after that the position updates as the user moves, and must not pull the map away from where they panned.
  const centered = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: recenter reads exactly these values.
  useEffect(() => {
    if (!mapReady || centered.current) return;
    recenter();
    if (pos) centered.current = true;
  }, [targetLat, targetLon, mapReady]);

  // Remember the position to about 100 m, so GPS jitter does not rewrite storage.
  useEffect(() => {
    if (!pos) return;
    const rounded = { lat: Math.round(pos.lat * 1000) / 1000, lon: Math.round(pos.lon * 1000) / 1000 };
    if (rounded.lat !== lastPosition?.lat || rounded.lon !== lastPosition?.lon) setLastPosition(rounded);
  }, [pos, lastPosition, setLastPosition]);

  const onRegionDidChange = (e: NativeSyntheticEvent<ViewStateChangeEvent>) => {
    const { zoom, bounds } = e.nativeEvent;
    setZoom(Math.round(zoom * 2) / 2);
    if (zoom < MIN_BIKE_ZOOM) return setBbox(null);
    const [minLon, minLat, maxLon, maxLat] = bounds;
    setBbox({ minLon, minLat, maxLon, maxLat });
  };

  const openStop = (id: string | undefined) => id && router.push({ pathname: "/stop/[id]", params: { id } });
  const planWithStops = () => {
    const draft = useDraft.getState();
    if (draft.vias.length === 0) draft.addVia();
    router.push("/plan");
  };
  // Empty stations amber-ringed, out-of-service ones grey; the number is bikes to rent.
  const quiet = dark ? "#22262D" : "#FFFFFF";

  return (
    <View style={[styles.container, { backgroundColor: theme.map }]}>
      <TransitMap
        center={DEFAULT_CENTER}
        cameraRef={camera}
        showUser
        onRegionDidChange={onRegionDidChange}
        onReady={() => setMapReady(true)}
      >
        {tab === "bikes" && bikes.data && (
          <GeoJSONSource id="bikes" data={bikesGeoJson(bikes.data.stations)}>
            <Layer
              id="bike-pins"
              type="circle"
              paint={{
                "circle-radius": 15,
                "circle-color": ["match", ["get", "level"], "ok", "#FFB400", "few", "#FFB400", quiet],
                "circle-stroke-width": 2.5,
                "circle-stroke-color": [
                  "match",
                  ["get", "level"],
                  "none",
                  "#F59E0B",
                  "unknown",
                  dark ? "#3A404A" : "#C3C9D2",
                  "#FFFFFF",
                ],
              }}
            />
            <Layer
              id="bike-counts"
              type="symbol"
              layout={{
                "text-field": ["case", [">=", ["get", "bikes"], 0], ["to-string", ["get", "bikes"]], "–"],
                "text-font": ["Noto Sans Bold"],
                "text-size": 14,
                "text-allow-overlap": true,
                "text-ignore-placement": true,
              }}
              paint={{
                "text-color": ["match", ["get", "level"], "none", theme.cautionBody, "unknown", theme.icon, "#1A1300"],
              }}
            />
          </GeoJSONSource>
        )}
        {tab === "departures" && stops.length > 0 && (
          <GeoJSONSource id="stops" data={stopsGeoJson(stops, dark)}>
            <Layer
              id="stop-dots"
              type="circle"
              paint={{
                "circle-radius": 6,
                "circle-color": quiet,
                "circle-stroke-width": 3,
                "circle-stroke-color": ["get", "color"],
              }}
            />
          </GeoJSONSource>
        )}
        {tab === "departures" &&
          pins.map((p) => (
            <Marker
              key={p.name}
              id={p.ids[0]}
              lngLat={[p.lon, p.lat]}
              anchor="bottom"
              offset={[0, -10]}
              onPress={() => openStop(p.ids[0])}
            >
              <PlacePin place={p} />
            </Marker>
          ))}
      </TransitMap>

      <SafeAreaView edges={["top"]} style={styles.top} pointerEvents="box-none">
        <BackButton />
        {outage && <BikeOutageNotice floating />}
      </SafeAreaView>

      <BottomSheet
        accessory={
          <MapButton
            icon="locate"
            onPress={() => {
              recenter();
              if (!pos) locate();
            }}
            accessibilityLabel={t("home.locate")}
          />
        }
        header={
          <>
            <View style={styles.searchRow}>
              <View style={styles.flex}>
                <SearchField placeholder={t("plan.toPlaceholder")} onPress={() => router.push("/plan")} />
              </View>
              <IconButton
                size={52}
                on={pinyin}
                onPress={() => setPinyin(!pinyin)}
                accessibilityLabel={t("home.pinyin")}
              >
                <ThemedText
                  lang="zh"
                  style={[styles.pinyinGlyph, { color: pinyin ? theme.brandOnTint : theme.onFill }]}
                >
                  拼
                </ThemedText>
              </IconButton>
              <IconButton
                size={52}
                icon="tune"
                onPress={() => router.push("/settings")}
                accessibilityLabel={t("settings.title")}
              />
            </View>
            <View style={styles.chips}>
              <Chip icon="route" label={t("home.planStops")} tint onPress={planWithStops} />
              <Chip icon="bike" label={t("home.bikeTransit")} on={bikeShare} onPress={() => setBikeShare(!bikeShare)} />
            </View>
            <Segmented<Tab>
              value={tab}
              onChange={setTab}
              options={[
                { value: "departures", label: t("home.departures") },
                { value: "bikes", label: t("leg.BICYCLE") },
              ]}
            />
          </>
        }
      >
        <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 16 }]}>
          {tab === "departures" ? (
            places.length > 0 ? (
              <NearbyDepartures places={places} />
            ) : (
              <ThemedText type="small" themeColor="textSecondary" style={styles.hint}>
                {nearby.isError
                  ? t(errorText(nearby.error))
                  : nearby.isLoading
                    ? t("common.loading")
                    : t("home.noStops")}
              </ThemedText>
            )
          ) : (
            <NearbyBikes stations={bikes.data?.stations} from={target} />
          )}
          <DataCredit />
        </ScrollView>
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  flex: { flex: 1 },
  top: { position: "absolute", top: 0, left: 16, right: 16, paddingTop: 8, gap: 8 },
  searchRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  pinyinGlyph: { fontSize: 19, lineHeight: 24, fontWeight: 700 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  body: { paddingHorizontal: 16, gap: 8 },
  hint: { textAlign: "center", padding: 16 },
  pin: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    minHeight: 38,
    borderRadius: 10,
    paddingLeft: 7,
    paddingRight: 10,
    paddingVertical: 3,
    borderWidth: 1.5,
    borderColor: "#FFFFFF",
    shadowOpacity: 0.22,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  pinText: { color: "#FFFFFF", fontWeight: 700 },
});
