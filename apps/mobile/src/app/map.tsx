import { type CameraRef, GeoJSONSource, Layer, type ViewStateChangeEvent } from "@maplibre/maplibre-react-native";
import type { BBox, Vehicle } from "@twc/contracts";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { type NativeSyntheticEvent, Pressable, StyleSheet, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { BikeOutageNotice } from "@/components/bike-outage";
import { DataCredit } from "@/components/data-credit";
import { BackButton } from "@/components/form";
import { Icon } from "@/components/icon";
import { Closable, StopCard, StopsLayer, VehiclePickCard } from "@/components/map-cards";
import { BikeCard, nearbyPlaces, openBike } from "@/components/nearby";
import { MapGlyphs } from "@/components/stop-badges";
import { ThemedText } from "@/components/themed-text";
import { TransitMap } from "@/components/transit-map";
import { MapButton, pressed, Segmented } from "@/components/ui";
import { VehicleLayer } from "@/components/vehicle-layer";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useTheme } from "@/hooks/use-theme";
import { DEFAULT_CENTER } from "@/lib/config";
import type { StopGroup } from "@/lib/departures";
import { bikesGeoJson, bikesOutOfService, distanceMeters, stopDots } from "@/lib/geo";
import { useBikes, useCurrentPosition, useNearbyStops, useVehicles } from "@/lib/hooks";
import { useSettings } from "@/lib/store";

/** Only load bike stations once zoomed in far enough for the pins to be useful. */
const MIN_BIKE_ZOOM = 14;
/** Stops of the area on screen from this zoom (a few streets across); nearer in, their names. */
const MIN_STOP_ZOOM = 14;
/** The server answers for at most this radius. */
const MAX_STOP_RADIUS = 1500;
/** Trains from this far out; the server adds buses once the map is a city's streets. */
const MIN_VEHICLE_ZOOM = 11;

type Tab = "departures" | "bikes";

type Picked = { kind: "stop"; place: StopGroup } | { kind: "bike"; id: string };

/**
 * The map, one tap from home, with the whole screen for the map: floating controls (back, live
 * vehicles on or off, Transit / YouBike, locate) and a card only for what was tapped: a stop's next
 * departures, a YouBike station, or a bus. Search, settings and the nearby list live on Home.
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
  const [vehicleBox, setVehicleBox] = useState<BBox | null>(null);
  // The stops of the area on screen, so panning shows that area's stops (not only those around you).
  const [view, setView] = useState<{ lat: number; lon: number; radius: number } | null>(null);
  const area = useNearbyStops(view, view?.radius);
  const [showVehicles, setShowVehicles] = useState(true);
  const vehicles = useVehicles(tab === "departures" && showVehicles ? vehicleBox : null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // The tapped vehicle as the latest answer has it, so its card stays current.
  const selected: Vehicle | undefined = vehicles.vehicles.find((v) => v.id === selectedId);
  const [picked, setPicked] = useState<Picked | null>(null);
  const lastPosition = useSettings((s) => s.lastPosition);
  // Until the phone's location arrives, start where the user was last seen rather than on Taipei.
  const target = pos ?? lastPosition;
  const nearby = useNearbyStops(target ?? { lat: DEFAULT_CENTER[1], lon: DEFAULT_CENTER[0] });
  const stops = nearby.data?.stops ?? [];
  const shown = area.data?.stops ?? stops;
  const dots = useMemo(() => stopDots(shown, zoom), [shown, zoom]);
  const outage = bikes.data !== undefined && bikesOutOfService(bikes.data.stations);
  // Built once per answer: handing MapLibre new data on every pan redraws (and blinks) the layer.
  const bikeData = useMemo(() => bikes.data && bikesGeoJson(bikes.data.stations), [bikes.data]);
  const pickedBike = picked?.kind === "bike" ? bikes.data?.stations.find((b) => b.id === picked.id) : undefined;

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
  // The home screen (always mounted under this one) remembers the position; writing it here too
  // made two GPS watchers overwrite each other in a loop and crash (React "Maximum update depth").

  const onRegionDidChange = (e: NativeSyntheticEvent<ViewStateChangeEvent>) => {
    const { zoom, bounds } = e.nativeEvent;
    setZoom(Math.round(zoom * 2) / 2);
    const [minLon, minLat, maxLon, maxLat] = bounds;
    setVehicleBox(zoom >= MIN_VEHICLE_ZOOM ? { minLon, minLat, maxLon, maxLat } : null);
    const lat = (minLat + maxLat) / 2;
    const lon = (minLon + maxLon) / 2;
    // Half the screen's diagonal, to 100 m, so a small pan reuses the answer it already has.
    const half = distanceMeters({ lat, lon }, { lat: maxLat, lon: maxLon });
    const radius = Math.min(MAX_STOP_RADIUS, Math.ceil(half / 100) * 100);
    setView(
      zoom >= MIN_STOP_ZOOM ? { lat: Math.round(lat * 1000) / 1000, lon: Math.round(lon * 1000) / 1000, radius } : null,
    );
    if (zoom < MIN_BIKE_ZOOM) return setBbox(null);
    setBbox({ minLon, minLat, maxLon, maxLat });
  };

  // One thing is picked at a time: a stop, a station or a vehicle.
  const pick = (p: Picked | null) => {
    setPicked(p);
    setSelectedId(null);
  };
  const pickStop = (id: string) => {
    const dot = dots.find((d) => d.ids.includes(id));
    const place = dot && nearbyPlaces(dot.stops)[0];
    if (place) pick({ kind: "stop", place });
  };
  const switchTab = (next: Tab) => {
    setTab(next);
    pick(null);
  };
  // Empty stations amber-ringed, out-of-service ones grey; the number is bikes to rent.
  const quiet = dark ? "#22262D" : "#FFFFFF";
  const float = { backgroundColor: theme.sheet, shadowColor: theme.shadow, borderColor: theme.cardEdge };

  return (
    <View style={[styles.container, { backgroundColor: theme.map }]}>
      <TransitMap
        center={DEFAULT_CENTER}
        cameraRef={camera}
        showUser
        onRegionDidChange={onRegionDidChange}
        onReady={() => setMapReady(true)}
        onPress={() => pick(null)}
      >
        <MapGlyphs />
        {tab === "bikes" && bikeData && (
          <GeoJSONSource
            id="bikes"
            data={bikeData}
            onPress={(e) => {
              e.stopPropagation();
              const id = e.nativeEvent.features[0]?.id;
              if (id !== undefined) pick({ kind: "bike", id: String(id) });
            }}
          >
            <Layer
              id="bike-pins"
              type="circle"
              paint={{
                "circle-radius": 13,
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
              id="bike-glyphs"
              type="symbol"
              layout={{
                "icon-image": "glyph-bike",
                "icon-size": 17 / 96,
                "icon-allow-overlap": true,
                "icon-ignore-placement": true,
              }}
              paint={{
                // Dark on yellow; grey or amber when there is nothing to rent.
                "icon-color": ["match", ["get", "level"], "none", "#F59E0B", "unknown", theme.icon, "#1A1300"],
              }}
            />
            {/* Bikes to rent, beside the badge like a stop's name. */}
            <Layer
              id="bike-counts"
              type="symbol"
              layout={{
                "text-field": ["case", [">=", ["get", "bikes"], 0], ["to-string", ["get", "bikes"]], "–"],
                "text-font": ["Noto Sans Bold"],
                "text-size": 14,
                "text-anchor": "left",
                "text-offset": [1.15, 0],
                "text-allow-overlap": true,
                "text-ignore-placement": true,
              }}
              paint={{
                "text-color": ["match", ["get", "level"], "none", theme.cautionBody, "unknown", theme.icon, theme.text],
                "text-halo-color": theme.map,
                "text-halo-width": 1.8,
              }}
            />
          </GeoJSONSource>
        )}
        {tab === "departures" && <StopsLayer dots={dots} onPress={pickStop} />}
        {tab === "departures" && showVehicles && (
          <VehicleLayer
            vehicles={vehicles.vehicles}
            selected={selectedId}
            onPress={(v) => {
              setPicked(null);
              setSelectedId(v.id);
            }}
          />
        )}
      </TransitMap>

      <SafeAreaView edges={["top"]} style={styles.top} pointerEvents="box-none">
        <View style={styles.topRow} pointerEvents="box-none">
          <BackButton />
          {tab === "departures" && (
            <Pressable
              onPress={() => setShowVehicles(!showVehicles)}
              accessibilityRole="switch"
              accessibilityState={{ checked: showVehicles }}
              style={({ pressed: down }) => [
                styles.toggle,
                float,
                showVehicles && { backgroundColor: theme.tint, borderColor: theme.tint },
                down && pressed,
              ]}
            >
              <Icon name="bus" size={18} color={showVehicles ? "#FFFFFF" : theme.text} />
              <ThemedText type="smallBold" style={{ color: showVehicles ? "#FFFFFF" : theme.text }}>
                {t("vehicle.show")}
              </ThemedText>
            </Pressable>
          )}
        </View>
        {outage && tab === "bikes" && <BikeOutageNotice floating />}
      </SafeAreaView>

      <View style={[styles.bottom, { paddingBottom: insets.bottom + 4 }]} pointerEvents="box-none">
        {picked?.kind === "stop" && <StopCard place={picked.place} onClose={() => pick(null)} />}
        {tab === "departures" && showVehicles && selected && (
          <VehiclePickCard vehicle={selected} onClose={() => setSelectedId(null)} />
        )}
        {picked?.kind === "bike" && pickedBike && (
          <Closable onClose={() => pick(null)}>
            <BikeCard
              station={pickedBike}
              distance={target ? distanceMeters(target, pickedBike) : undefined}
              onPress={() => openBike(pickedBike)}
            />
          </Closable>
        )}
        <View style={styles.controls} pointerEvents="box-none">
          <View style={[styles.switch, float]}>
            <Segmented<Tab>
              value={tab}
              onChange={switchTab}
              options={[
                { value: "departures", label: t("map.transit") },
                { value: "bikes", label: t("leg.BICYCLE") },
              ]}
            />
          </View>
          <MapButton
            icon="locate"
            onPress={() => {
              recenter();
              if (!pos) locate();
            }}
            accessibilityLabel={t("home.locate")}
          />
        </View>
        {/* The TDX licence wants the credit wherever its data shows; kept small and clear of MapLibre's ⓘ. */}
        <DataCredit style={[styles.credit, { textShadowColor: theme.map }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  top: { position: "absolute", top: 0, left: 16, right: 16, paddingTop: 8, gap: 8 },
  topRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  toggle: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 44,
    borderRadius: 22,
    borderWidth: 1,
    paddingHorizontal: 16,
    shadowOpacity: 0.18,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 5,
  },
  bottom: { position: "absolute", left: 16, right: 16, bottom: 0, gap: 10 },
  controls: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  switch: {
    flex: 1,
    maxWidth: 260,
    borderRadius: 24,
    borderWidth: 1,
    padding: 3,
    shadowOpacity: 0.18,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 5,
  },
  credit: {
    fontSize: 10,
    lineHeight: 13,
    textAlign: "left",
    paddingVertical: 0,
    marginRight: 32,
    textShadowRadius: 3,
    textShadowOffset: { width: 0, height: 0 },
  },
});
