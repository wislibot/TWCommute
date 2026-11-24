import type { CameraRef } from "@maplibre/maplibre-react-native";
import { router } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { useDerivedValue, useSharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BikesLayer } from "@/components/bike-layer";
import {
  CornerButton,
  LiveList,
  PlaceHeader,
  SearchBar,
  shownFor,
  useHere,
  useHomeFilter,
} from "@/components/home/live";
import { MapPill, PILL_H, useReading, useRise } from "@/components/home/rise";
import { PlaceButtons } from "@/components/home/saved";
import { JourneyBanner } from "@/components/journey-banner";
import { StopCard, StopsLayer, VehiclePickCard } from "@/components/map-cards";
import { dotPlace, openBike } from "@/components/nearby";
import { ProfileButton } from "@/components/profile";
import { BottomSheet, SheetScrollView } from "@/components/sheet";
import { MapGlyphs } from "@/components/stop-badges";
import { ThemedView } from "@/components/themed-view";
import { TransitMap } from "@/components/transit-map";
import { MapButton } from "@/components/ui";
import { VehicleLayer } from "@/components/vehicle-layer";
import { DEFAULT_CENTER } from "@/lib/config";
import type { StopGroup } from "@/lib/departures";
import { bboxAround, stopDots } from "@/lib/geo";
import { useBikes, usePinyin, useVehicles } from "@/lib/hooks";
import { useSettings } from "@/lib/store";

/** The sheet's resting heights: the map nearly whole, half and half, the list nearly whole. */
const STOPS = [0.3, 0.56, 0.92];
const FULL = STOPS.length - 1;

/**
 * Home, map first (chosen at first launch): the live map with buses and trains moving on top, and a
 * sheet with search and the mic, the rider's places and what is leaving near them. Drag the sheet up
 * and the map shrinks to a strip; the Map pill brings it back.
 */
export function MapHome() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const pinyin = usePinyin();
  const setPinyin = useSettings((s) => s.setPinyin);
  const here = useHere();
  const { target } = here;
  const [stop, setStop] = useState(1);
  // The Map pill shows while the list is up, except while the rider reads on down it (components/home/rise).
  const listY = useSharedValue(0);
  const { reading, reset } = useReading(listY);
  const listUp = useSharedValue(false);
  useEffect(() => {
    listUp.value = stop === FULL;
    if (stop === FULL) reset();
  }, [stop, listUp, reset]);
  const showPill = useDerivedValue(() => listUp.value && reading.value);
  const pill = useRise(showPill, PILL_H + insets.bottom + 44, false);
  // The chip picked under the map shows only that kind on it: its stops and vehicles, or the docks.
  const filter = useHomeFilter((s) => s.filter);
  const vehicles = useVehicles(target && filter !== "bike" ? bboxAround(target, 0.02) : null);
  const shownVehicles = useMemo(
    () => vehicles.vehicles.filter((v) => shownFor(filter, v.mode, v.routeId)),
    [vehicles.vehicles, filter],
  );
  const bikes = useBikes(target && filter === "bike" ? bboxAround(target, 0.01) : null);
  // The stops around you, tappable like on the full map: one thing picked at a time.
  const [zoom, setZoom] = useState(15);
  const stopsNearby = here.nearby.data?.stops;
  const dots = useMemo(
    () =>
      filter === "bike"
        ? []
        : stopDots(
            (stopsNearby ?? []).filter((s) => shownFor(filter, s.modes[0] ?? "OTHER", s.id)),
            zoom,
          ),
    [stopsNearby, zoom, filter],
  );
  const [place, setPlace] = useState<StopGroup | null>(null);
  const [vehicleId, setVehicleId] = useState<string | null>(null);
  const vehicle = vehicles.vehicles.find((v) => v.id === vehicleId);
  const clear = () => {
    setPlace(null);
    setVehicleId(null);
  };
  // Lower the sheet so the card and the map around what was tapped both show.
  const pickPlace = (id: string) => {
    const dot = dots.find((d) => d.ids.includes(id));
    const group = dot && dotPlace(dot.stops);
    if (!group) return;
    setVehicleId(null);
    setPlace(group);
    setStop(0);
  };

  // Center on the rider once: a position that arrives before the map has loaded would be dropped.
  const camera = useRef<CameraRef>(null);
  const [ready, setReady] = useState(false);
  const centered = useRef(false);
  const [lat, lon] = [target?.lat, target?.lon];
  // Center in the map left above the sheet, not behind it.
  const recenter = (at: number) => {
    if (lat === undefined || lon === undefined) return;
    const padding = { top: insets.top, bottom: height * (STOPS[at] as number), left: 0, right: 0 };
    camera.current?.flyTo({ center: [lon, lat], zoom: 15, padding });
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: recenter reads exactly these values.
  useEffect(() => {
    if (!ready || centered.current || lat === undefined || lon === undefined) return;
    recenter(1);
    centered.current = true;
  }, [ready, lat, lon, height, insets.top]);

  return (
    <ThemedView style={styles.flex}>
      <TransitMap
        center={target ? [target.lon, target.lat] : DEFAULT_CENTER}
        cameraRef={camera}
        showUser
        onReady={() => setReady(true)}
        onRegionDidChange={(e) => setZoom(Math.round(e.nativeEvent.zoom * 2) / 2)}
        onPress={clear}
      >
        <MapGlyphs />
        <StopsLayer dots={dots} onPress={pickPlace} />
        {filter === "bike" && bikes.data && (
          <BikesLayer
            stations={bikes.data.stations}
            onPress={(id) => {
              const s = bikes.data?.stations.find((b) => b.id === id);
              if (s) openBike(s);
            }}
          />
        )}
        <VehicleLayer
          vehicles={shownVehicles}
          selected={vehicleId}
          onPress={(v) => {
            setPlace(null);
            setVehicleId(v.id);
            setStop(0);
          }}
        />
      </TransitMap>

      <View style={[styles.corner, { top: insets.top + 8 }]} pointerEvents="box-none">
        <CornerButton glyph="拼" on={pinyin} label={t("home.pinyin")} onPress={() => setPinyin(!pinyin)} />
        <ProfileButton />
      </View>

      <BottomSheet
        stops={STOPS}
        initial={1}
        divider
        snap={stop}
        onSnap={setStop}
        scrollY={listY}
        accessory={
          // A picked stop or vehicle sits right on the sheet, in place of the map buttons.
          place ? (
            <View style={styles.picked}>
              <StopCard place={place} onClose={() => setPlace(null)} />
            </View>
          ) : vehicle ? (
            <View style={styles.picked}>
              <VehiclePickCard vehicle={vehicle} onClose={() => setVehicleId(null)} />
            </View>
          ) : (
            <View style={styles.mapButtons}>
              <MapButton
                icon="locate"
                onPress={() => {
                  recenter(stop);
                  if (!here.pos) here.locate();
                }}
                accessibilityLabel={t("home.locate")}
              />
              <MapButton icon="expand" onPress={() => router.push("/map")} accessibilityLabel={t("home.map")} />
            </View>
          )
        }
        header={
          <>
            <SearchBar />
            <PlaceButtons here={target} />
          </>
        }
      >
        <SheetScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 96 }]}>
          <JourneyBanner />
          <PlaceHeader here={here} />
          <LiveList here={here} />
        </SheetScrollView>
      </BottomSheet>

      {/* With the list up, the map is one tap away, as AllTrails does it; it steps aside while you read down. */}
      <MapPill rise={pill} bottom={insets.bottom + 20} onPress={() => setStop(1)} />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  onInk: { color: "#FFFFFF" },
  corner: { position: "absolute", right: 16, flexDirection: "row", gap: 8 },
  body: { paddingHorizontal: 16, paddingTop: 14, gap: 10 },
  picked: { alignSelf: "stretch", marginBottom: 12 },
  mapButtons: { flexDirection: "row", gap: 10 },
});
