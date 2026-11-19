import type { CameraRef } from "@maplibre/maplibre-react-native";
import { router } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, {
  Easing,
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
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
/** The Map pill rides the list like a ball: a little hop, then it drops out; it springs back up with a bounce. */
const PILL_H = 52;
const HOP = { duration: 110, easing: Easing.out(Easing.quad) };
const DROP = { duration: 230, easing: Easing.in(Easing.quad) };
// Measured on the simulator: about 24% overshoot, a smaller rebound, settled in about half a second.
const BOUNCE = { damping: 12, stiffness: 260, mass: 0.8 };
/** Scrolled this far in one direction before the pill reacts, so a jittery thumb does not flicker it. */
const SLACK = 12;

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
  const pill = useMapPill(stop === FULL, insets.bottom + 20);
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
        scrollY={pill.listY}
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

      {/* With the list up, the map is one tap away, as AllTrails does it; it steps aside while you read down. */}
      {pill.mounted && (
        <Animated.View
          style={[styles.pillRow, { bottom: insets.bottom + 20 }, pill.style]}
          pointerEvents={pill.shown ? "box-none" : "none"}
          accessibilityElementsHidden={!pill.shown}
          importantForAccessibility={pill.shown ? "auto" : "no-hide-descendants"}
        >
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
        </Animated.View>
      )}
    </ThemedView>
  );
}

/**
 * The Map pill's show and hide: shown while the list is up, except while the rider scrolls down it;
 * scrolling back up (or reaching the top) brings it back. With reduced motion it only fades.
 */
function useMapPill(listUp: boolean, bottom: number) {
  const reduced = useReducedMotion();
  const listY = useSharedValue(0);
  const away = PILL_H + bottom + 24;
  const y = useSharedValue(away);
  const fade = useSharedValue(0);
  const up = useSharedValue(listUp);
  // Where the last direction change happened, and which way the list is going since.
  const anchor = useSharedValue(0);
  const want = useSharedValue(false);
  const [mounted, setMounted] = useState(listUp);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    up.value = listUp;
    if (listUp) setMounted(true);
  }, [listUp, up]);

  useAnimatedReaction(
    () => ({ at: listY.value, list: up.value }),
    (now, before) => {
      let next = want.value;
      if (!now.list) next = false;
      else if (!before?.list || now.at <= 0) {
        next = true;
        anchor.value = now.at;
      } else {
        // Scrolling down hides it, scrolling up shows it, each after SLACK points one way.
        if ((want.value && now.at < anchor.value) || (!want.value && now.at > anchor.value)) anchor.value = now.at;
        if (want.value && now.at - anchor.value > SLACK) next = false;
        if (!want.value && anchor.value - now.at > SLACK) next = true;
        if (next !== want.value) anchor.value = now.at;
      }
      if (next === want.value) return;
      want.value = next;
      scheduleOnRN(setShown, next);
      if (reduced) {
        y.value = 0;
        fade.value = withTiming(next ? 1 : 0, { duration: 160 });
        return;
      }
      if (next) {
        fade.value = withTiming(1, { duration: 120 });
        y.value = withSpring(0, BOUNCE);
      } else {
        y.value = withSequence(withTiming(-10, HOP), withTiming(away, DROP));
        fade.value = withSequence(withTiming(1, HOP), withTiming(0, DROP));
      }
    },
    [reduced, away],
  );

  // Unmount once it has left and the list is no longer up.
  useEffect(() => {
    if (listUp || shown) return;
    const t = setTimeout(() => setMounted(false), 400);
    return () => clearTimeout(t);
  }, [listUp, shown]);

  const style = useAnimatedStyle(() => ({ opacity: fade.value, transform: [{ translateY: y.value }] }));
  return { listY, mounted, shown, style };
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
