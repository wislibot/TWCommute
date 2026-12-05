import type { CameraRef } from "@maplibre/maplibre-react-native";
import type { Vehicle } from "@twc/contracts";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { BikesLayer } from "@/components/bike-layer";
import { BikeOutageNotice } from "@/components/bike-outage";
import { DataCredit } from "@/components/data-credit";
import { BackButton } from "@/components/form";
import { Icon } from "@/components/icon";
import {
  CARD_SHARE,
  Closable,
  ExitsLayer,
  pickView,
  StopCard,
  StopsLayer,
  VehiclePickCard,
} from "@/components/map-cards";
import { BikeCard, dotPlace, openBike } from "@/components/nearby";
import { MapGlyphs } from "@/components/stop-badges";
import { ThemedText } from "@/components/themed-text";
import { TransitMap, useCanLook } from "@/components/transit-map";
import { MapButton, pressed, Segmented } from "@/components/ui";
import { VehicleLayer } from "@/components/vehicle-layer";
import { useTheme } from "@/hooks/use-theme";
import { DEFAULT_CENTER } from "@/lib/config";
import { placeFrom, type StopGroup } from "@/lib/departures";
import { bikesOutOfService, distanceMeters, stopDots } from "@/lib/geo";
import {
  MIN_BIKE_ZOOM,
  MIN_VEHICLE_ZOOM,
  useBikes,
  useCurrentPosition,
  useMapArea,
  useNearbyStops,
  useVehicles,
} from "@/lib/hooks";
import { useSettings } from "@/lib/store";

type Tab = "departures" | "bikes";

type Picked = { kind: "stop"; place: StopGroup } | { kind: "bike"; id: string };

/**
 * The map, one tap from home, with the whole screen for the map: floating controls (back, live
 * vehicles on or off, Transit / YouBike, locate) and a card only for what was tapped: a stop's next
 * departures, a YouBike station, or a bus. Search, settings and the nearby list live on Home.
 */
/** The Transit / YouBike row under a card, as a share of the screen's height. */
const TABS_SHARE = 0.1;

export default function MapScreen() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const theme = useTheme();
  const camera = useRef<CameraRef>(null);
  const { pos, locate } = useCurrentPosition();
  const [mapReady, setMapReady] = useState(false);
  const [tab, setTab] = useState<Tab>("departures");
  const { zoom, rawZoom, box, stops: areaStops, onRegionDidChange } = useMapArea();
  const bikes = useBikes(rawZoom >= MIN_BIKE_ZOOM ? box : null);
  const [showVehicles, setShowVehicles] = useState(true);
  const vehicles = useVehicles(tab === "departures" && showVehicles && rawZoom >= MIN_VEHICLE_ZOOM ? box : null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // The tapped vehicle as the latest answer has it, so its card stays current.
  const selected: Vehicle | undefined = vehicles.vehicles.find((v) => v.id === selectedId);
  const [picked, setPicked] = useState<Picked | null>(null);
  // The locate button: a tap centers on the rider; from there another turns the map to the tilted
  // view that follows the phone (TransitMap's look), and one more lays it flat again. A gesture frees it.
  const canLook = useCanLook();
  const [locating, setLocating] = useState<"free" | "centered" | "look">("free");
  const lastPosition = useSettings((s) => s.lastPosition);
  // Until the phone's location arrives, start where the user was last seen rather than on Taipei.
  const target = pos ?? lastPosition;
  const nearby = useNearbyStops(target ?? { lat: DEFAULT_CENTER[1], lon: DEFAULT_CENTER[0] });
  const stops = nearby.data?.stops ?? [];
  const shown = areaStops ?? stops;
  const dots = useMemo(() => stopDots(shown, zoom), [shown, zoom]);
  const outage = bikes.data !== undefined && bikesOutOfService(bikes.data.stations);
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

  // One thing is picked at a time: a stop, a station or a vehicle.
  const pick = (p: Picked | null) => {
    setPicked(p);
    setSelectedId(null);
  };
  const pickStop = (id: string) => {
    const dot = dots.find((d) => d.ids.includes(id));
    const place = dot && dotPlace(dot.stops);
    if (!dot || !place) return;
    pick({ kind: "stop", place: placeFrom(place, target, stops) });
    // The look view keeps its camera on the rider.
    if (locating === "look") return;
    setLocating("free");
    // Bring it into the map left above the card, which would otherwise cover a stop low on the screen.
    camera.current?.easeTo(
      pickView(place, dot, rawZoom, {
        height,
        top: insets.top + 56,
        bottom: height * (CARD_SHARE + TABS_SHARE),
      }),
    );
  };
  const switchTab = (next: Tab) => {
    setTab(next);
    pick(null);
  };
  const float = { backgroundColor: theme.sheet, shadowColor: theme.shadow, borderColor: theme.cardEdge };

  return (
    <View style={[styles.container, { backgroundColor: theme.map }]}>
      <TransitMap
        center={DEFAULT_CENTER}
        cameraRef={camera}
        showUser
        onRegionDidChange={onRegionDidChange}
        onRegionWillChange={(e) => {
          if (e.nativeEvent.userInteraction) setLocating("free");
        }}
        onReady={() => setMapReady(true)}
        onPress={() => pick(null)}
        look={locating === "look" ? true : locating === "centered" && canLook ? "soon" : false}
        covered={{
          top: insets.top + 56,
          bottom: height * (picked || selected ? CARD_SHARE + TABS_SHARE : TABS_SHARE),
        }}
      >
        <MapGlyphs />
        {tab === "bikes" && bikes.data && (
          <BikesLayer stations={bikes.data.stations} onPress={(id) => pick({ kind: "bike", id })} />
        )}
        {tab === "departures" && (
          <StopsLayer dots={dots} picked={picked?.kind === "stop" ? picked.place : null} onPress={pickStop} />
        )}
        {picked?.kind === "stop" && <ExitsLayer key={picked.place.ids[0]} ids={picked.place.ids} near={target} />}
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
        {picked?.kind === "stop" && <StopCard place={picked.place} here={target} onClose={() => pick(null)} />}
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
            icon={locating !== "free" && canLook ? "navigate" : "locate"}
            on={locating === "look"}
            onPress={() => {
              if (locating === "look") return setLocating("centered");
              if (locating === "centered" && canLook) return setLocating("look");
              recenter();
              if (!pos) locate();
              if (target) setLocating("centered");
            }}
            accessibilityLabel={
              locating === "look"
                ? t("map.flat")
                : locating === "centered" && canLook
                  ? t("map.look")
                  : t("home.locate")
            }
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
