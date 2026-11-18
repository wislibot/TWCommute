import type { CameraRef } from "@maplibre/maplibre-react-native";
import { router } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CornerButton, LiveList, PlaceHeader, SearchBar, useHere } from "@/components/home/live";
import { PlaceButtons } from "@/components/home/saved";
import { Icon } from "@/components/icon";
import { JourneyBanner } from "@/components/journey-banner";
import { StopCard, StopsLayer, VehiclePickCard } from "@/components/map-cards";
import { nearbyPlaces } from "@/components/nearby";
import { BottomSheet, SheetScrollView } from "@/components/sheet";
import { MapGlyphs } from "@/components/stop-badges";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { TransitMap } from "@/components/transit-map";
import { MapButton, pressed } from "@/components/ui";
import { VehicleLayer } from "@/components/vehicle-layer";
import { useTheme } from "@/hooks/use-theme";
import { DEFAULT_CENTER } from "@/lib/config";
import type { StopGroup } from "@/lib/departures";
import { bboxAround, stopDots } from "@/lib/geo";
import { usePinyin, useVehicles } from "@/lib/hooks";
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
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const pinyin = usePinyin();
  const setPinyin = useSettings((s) => s.setPinyin);
  const here = useHere();
  const { target } = here;
  const [stop, setStop] = useState(1);
  const vehicles = useVehicles(target ? bboxAround(target, 0.02) : null);
  // The stops around you, tappable like on the full map: one thing picked at a time.
  const [zoom, setZoom] = useState(15);
  const stopsNearby = here.nearby.data?.stops;
  const dots = useMemo(() => stopDots(stopsNearby ?? [], zoom), [stopsNearby, zoom]);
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
    const group = dot && nearbyPlaces(dot.stops)[0];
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
        <VehicleLayer
          vehicles={vehicles.vehicles}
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
        <CornerButton icon="tune" label={t("settings.title")} onPress={() => router.push("/settings")} />
      </View>

      <BottomSheet
        stops={STOPS}
        initial={1}
        divider
        snap={stop}
        onSnap={setStop}
        accessory={
          <>
            {place && (
              <View style={styles.picked}>
                <StopCard place={place} onClose={() => setPlace(null)} />
              </View>
            )}
            {vehicle && (
              <View style={styles.picked}>
                <VehiclePickCard vehicle={vehicle} onClose={() => setVehicleId(null)} />
              </View>
            )}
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
          </>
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

      {/* With the list up, the map is one tap away, as AllTrails does it. */}
      {stop === FULL && (
        <View style={[styles.pillRow, { bottom: insets.bottom + 20 }]} pointerEvents="box-none">
          <Pressable
            onPress={() => setStop(1)}
            accessibilityRole="button"
            style={({ pressed: down }) => [
              styles.pill,
              { backgroundColor: theme.tint, shadowColor: theme.shadow },
              down && pressed,
            ]}
          >
            <Icon name="map" size={20} color="#FFFFFF" />
            <ThemedText type="headline" style={styles.onInk}>
              {t("home.map")}
            </ThemedText>
          </Pressable>
        </View>
      )}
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
  pillRow: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 52,
    borderRadius: 26,
    paddingHorizontal: 26,
    shadowOpacity: 0.3,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
});
