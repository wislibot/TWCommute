import type { CameraRef, MapRef } from "@maplibre/maplibre-react-native";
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
import { measureSpot, useIntroFinder } from "@/components/home/spot";
import { JourneyBanner } from "@/components/journey-banner";
import { CARD_SHARE, ExitsLayer, pickView, StopCard, StopsLayer, VehiclePickCard } from "@/components/map-cards";
import { dotPlace, openBike } from "@/components/nearby";
import { ProfileButton } from "@/components/profile";
import { BottomSheet, SheetScrollView } from "@/components/sheet";
import { MapGlyphs } from "@/components/stop-badges";
import { ThemedView } from "@/components/themed-view";
import { TransitMap } from "@/components/transit-map";
import { MapButton } from "@/components/ui";
import { VehicleLayer } from "@/components/vehicle-layer";
import { DEFAULT_CENTER } from "@/lib/config";
import { placeFrom, type StopGroup } from "@/lib/departures";
import { bboxAround, stopDots } from "@/lib/geo";
import { MIN_BIKE_ZOOM, MIN_VEHICLE_ZOOM, useBikes, useMapArea, usePinyin, useVehicles } from "@/lib/hooks";
import { missionDone, stir, stirOnScroll, useIntro } from "@/lib/intro";
import { useSettings } from "@/lib/store";
import { positionAt } from "@/lib/vehicles";

/**
 * The sheet's resting heights: the map nearly whole, half and half, the list nearly whole. The first
 * stands in until the header is measured: the lowest stop ends right under the places.
 */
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
  const { width, height } = useWindowDimensions();
  const pinyin = usePinyin();
  const setPinyin = useSettings((s) => s.setPinyin);
  const here = useHere();
  const { target } = here;
  const [stop, setStop] = useState(1);
  // At its lowest the sheet shows search and the places whole, and nothing of the list cut under them.
  const [header, setHeader] = useState(0);
  const stops = header ? [(header + insets.bottom) / height, ...STOPS.slice(1)] : STOPS;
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
  // What is on screen, as on the full map: panning shows that area's stops, vehicles and docks.
  const { zoom, rawZoom, box, stops: areaStops, onRegionDidChange } = useMapArea(stops[stop]);
  const vehicleBox = box ? (rawZoom >= MIN_VEHICLE_ZOOM ? box : null) : target && bboxAround(target, 0.02);
  const vehicles = useVehicles(filter !== "bike" ? vehicleBox : null);
  const shownVehicles = useMemo(
    () => vehicles.vehicles.filter((v) => shownFor(filter, v.mode, v.routeId)),
    [vehicles.vehicles, filter],
  );
  const bikeBox = box ? (rawZoom >= MIN_BIKE_ZOOM ? box : null) : target && bboxAround(target, 0.01);
  const bikes = useBikes(filter === "bike" ? bikeBox : null);
  // The stops on screen (those around you until the map reports its area), tappable like on the full map.
  const stopsNearby = areaStops ?? here.nearby.data?.stops;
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
    setPlace(placeFrom(group, target, here.nearby.data?.stops ?? []));
    setStop(0);
    // Bring it into the map left above the card and the lowered sheet.
    camera.current?.easeTo(
      pickView(group, dot, rawZoom, {
        height,
        top: insets.top,
        bottom: height * ((stops[0] as number) + CARD_SHARE),
      }),
    );
    missionDone("vehicle", { key: "intro.win.stop" });
  };

  // Center on the rider once: a position that arrives before the map has loaded would be dropped.
  const camera = useRef<CameraRef>(null);
  const [ready, setReady] = useState(false);
  const centered = useRef(false);
  const [lat, lon] = [target?.lat, target?.lon];
  // Center in the map left above the sheet, not behind it.
  const recenter = (at: number) => {
    if (lat === undefined || lon === undefined) return;
    const padding = { top: insets.top, bottom: height * (stops[at] as number), left: 0, right: 0 };
    camera.current?.flyTo({ center: [lon, lat], zoom: 15, padding });
  };
  // The intro starts with the sheet halfway, so the map shows (Settings can start it with the list up).
  const introOn = useIntro((s) => s.phase !== "off");
  const picking = useIntro((s) => s.phase === "pick");
  useEffect(() => {
    if (introOn) setStop(1);
  }, [introOn]);
  // The intro's targets (lib/intro): a live bus in view (a stop, with none near), the places, the sheet's top.
  const map = useRef<MapRef>(null);
  const placesRef = useRef<View>(null);
  const spotted = useRef<string | null>(null);
  useIntroFinder("vehicle", async (waited) => {
    const m = map.current;
    if (!m || !target) return null;
    const top = insets.top + 100;
    const bottom = height * (1 - (stops[stop] as number)) - 40;
    const inView = async (lon: number, lat: number) => {
      const [x, y] = await m.project([lon, lat]);
      return x > 40 && x < width - 40 && y > top && y < bottom ? { x, y } : null;
    };
    const near = (p: { lon: number; lat: number }) => (p.lon - target.lon) ** 2 + (p.lat - target.lat) ** 2;
    // Stay on the bus picked first while it is in view; otherwise the nearest one that is.
    const now = Date.now() / 1000;
    const buses = shownVehicles
      .map((v) => ({ id: v.id, ...positionAt(v, now) }))
      .sort((a, b) => Number(b.id === spotted.current) - Number(a.id === spotted.current) || near(a) - near(b))
      .slice(0, 8);
    for (const b of buses) {
      const at = await inView(b.lon, b.lat);
      if (!at) continue;
      spotted.current = b.id;
      return { x: at.x - 34, y: at.y - 34, w: 68, h: 68, r: 34, variant: "vehicle" };
    }
    // The bus feed takes a few seconds after launch; once it has answered with none in view, a stop will do.
    const answered = vehicles.isFetched && !vehicles.data?.pending;
    if (!answered && waited < 4000) return null;
    for (const d of [...dots].sort((a, b) => near(a) - near(b)).slice(0, 8)) {
      const at = await inView(d.lon, d.lat);
      if (at) return { x: at.x - 30, y: at.y - 30, w: 60, h: 60, r: 30, variant: "stop" };
    }
    return null;
  });
  useIntroFinder("place", () => measureSpot(placesRef.current, 4, 24));
  useIntroFinder("sheetUp", () =>
    stop === FULL ? null : { x: 16, y: height * (1 - (stops[stop] as number)) - 8, w: width - 32, h: 30, r: 15 },
  );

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
        mapRef={map}
        showUser
        onReady={() => setReady(true)}
        onRegionWillChange={(e) => e.nativeEvent.userInteraction && stir("map", true)}
        onRegionDidChange={(e) => {
          onRegionDidChange(e);
          stir("map", false);
        }}
        onPress={clear}
      >
        <MapGlyphs />
        <StopsLayer dots={dots} picked={place} onPress={pickPlace} />
        {place && <ExitsLayer key={place.ids[0]} ids={place.ids} near={target} />}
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
            missionDone("vehicle", { key: "intro.win.vehicle" });
          }}
        />
      </TransitMap>

      {/* While the intro asks which look to keep, its switch and Skip take this corner. */}
      {!picking && (
        <View style={[styles.corner, { top: insets.top + 8 }]} pointerEvents="box-none">
          <CornerButton glyph="拼" on={pinyin} label={t("home.pinyin")} onPress={() => setPinyin(!pinyin)} />
          <ProfileButton />
        </View>
      )}

      <BottomSheet
        stops={stops}
        initial={1}
        divider
        onHeaderHeight={setHeader}
        fadeBody
        snap={stop}
        onSnap={(i) => {
          setStop(i);
          if (i === FULL) missionDone("sheetUp");
        }}
        scrollY={listY}
        onDrag={(dragging) => stir("sheet", dragging)}
        accessory={
          // A picked stop or vehicle sits right on the sheet, in place of the map buttons.
          place ? (
            <View style={styles.picked}>
              <StopCard place={place} here={target} onClose={() => setPlace(null)} />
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
            <View ref={placesRef} collapsable={false}>
              <PlaceButtons here={target} compact />
            </View>
          </>
        }
      >
        <SheetScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 96 }]} {...stirOnScroll}>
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
  corner: { position: "absolute", right: 16, flexDirection: "row", gap: 8 },
  body: { paddingHorizontal: 16, paddingTop: 14, gap: 10 },
  picked: { alignSelf: "stretch", marginBottom: 12 },
  mapButtons: { flexDirection: "row", gap: 10 },
});
