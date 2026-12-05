import { GeoJSONSource, Layer, Marker } from "@maplibre/maplibre-react-native";
import type { StationExit, StopSummary, Vehicle } from "@twc/contracts";
import { router } from "expo-router";
import { type ReactNode, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { PrimaryButton } from "@/components/form";
import { Icon } from "@/components/icon";
import { dotPlace, NearbyDepartures } from "@/components/nearby";
import { badgeKind, DIMMED, StopBadgeLayers, useGlyphPass } from "@/components/stop-badges";
import { ThemedText } from "@/components/themed-text";
import { pressed } from "@/components/ui";
import { VehicleCard } from "@/components/vehicle-layer";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useTheme } from "@/hooks/use-theme";
import type { StopGroup } from "@/lib/departures";
import { formatDistance } from "@/lib/format";
import { distanceMeters, nearestExits, type stopDots } from "@/lib/geo";
import { useExits, useLocale } from "@/lib/hooks";
import { legColor } from "@/lib/modes";
import { routesFrom, routesTo } from "@/lib/trip";

type Dots = ReturnType<typeof stopDots<StopSummary>>;

/**
 * One dot per place: a rail station's colour wins over the buses that stop outside it. Each name is
 * on one dot only (a stop's two sides of the street are one name), rail stations ranked first, so
 * MapLibre labels as many as fit without overlapping and adds more as the map zooms in.
 */
function stopsGeoJson(
  dots: Dots,
  dark: boolean,
  english: boolean,
  picked: StopGroup | null,
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  const ids = new Set(picked?.ids);
  const isPicked = (d: Dots[number]) => d.ids.some((id) => ids.has(id));
  const busPick = picked?.modes.every((m) => m === "BUS" || m === "COACH");
  // The picked dot keeps its name: of several poles with one name, it is the one being read.
  const named = new Set(dots.filter(isPicked).map((d) => dotPlace(d.stops)?.name ?? ""));
  return {
    type: "FeatureCollection",
    features: dots.map((d) => {
      const modes = d.stops.flatMap((s) => s.modes);
      const rail = modes.find((m) => m !== "BUS");
      // The name of the place a tap opens, which is the one the badge shows.
      const place = dotPlace(d.stops);
      const sel = isPicked(d);
      // The picked bus stop's other poles: same name, another side of the road or another bay.
      const twin = !sel && busPick && place?.name === picked?.name;
      // Once per Chinese name: TDX spells one place's English several ways ("Dong  Men", "Dongmen").
      const zh = place?.name ?? "";
      const name = ((english && place?.nameEn) || zh).replace(/\s+/g, " ");
      const label = sel || (zh && !named.has(zh)) ? name : "";
      named.add(zh);
      return {
        type: "Feature",
        id: d.ids[0],
        properties: {
          color: legColor(rail ?? modes[0] ?? "OTHER", undefined, dark),
          kind: badgeKind(modes, d.ids),
          name: label,
          rank: sel ? -1 : rail ? 0 : 1,
          sel: sel ? 1 : 0,
          dim: picked && !sel && !twin ? 1 : 0,
          // Which way the buses drive off, on the picked pole and its twins: what tells them apart.
          ...(busPick && (sel || twin) && place?.bearing !== undefined && { heading: place.bearing }),
        },
        geometry: { type: "Point", coordinates: [d.lon, d.lat] },
      };
    }),
  };
}

/**
 * The stops on a map as badges, named from z15; a tap hands back the dot's first stop id. The
 * `picked` place's dot grows inside a ring and keeps its name while the others fade: poles of one
 * name stand on both sides of a street, and the card alone does not say which was tapped. A picked
 * bus stop and its same-name poles stay bright, each with an arrowhead the way its buses drive off.
 */
export function StopsLayer({
  dots,
  picked,
  onPress,
}: {
  dots: Dots;
  picked?: StopGroup | null;
  onPress: (id: string) => void;
}) {
  const theme = useTheme();
  const dark = useColorScheme() === "dark";
  const english = useLocale() !== "zh-TW";
  const pass = useGlyphPass();
  const data = useMemo(() => stopsGeoJson(dots, dark, english, picked ?? null), [dots, dark, english, picked]);
  if (dots.length === 0) return null;
  return (
    <GeoJSONSource
      id="stops"
      data={data}
      onPress={(e) => {
        e.stopPropagation();
        const { features, lngLat } = e.nativeEvent;
        // Of the dots under the finger, the nearest one: two poles of one name can stand 12 m apart.
        const off = (f: (typeof features)[number]) =>
          f.geometry.type === "Point"
            ? (f.geometry.coordinates[0] - lngLat[0]) ** 2 + (f.geometry.coordinates[1] - lngLat[1]) ** 2
            : Number.POSITIVE_INFINITY;
        const id = features.reduce((best, f) => (off(f) < off(best) ? f : best), features[0])?.id;
        if (id !== undefined) onPress(String(id));
      }}
    >
      <StopBadgeLayers id="stops" focus />
      <Layer
        id="stops-ring"
        beforeId="stops-badge"
        type="circle"
        filter={["==", ["get", "sel"], 1]}
        paint={{
          "circle-radius": 21,
          "circle-color": theme.text,
          "circle-opacity": 0.12,
          "circle-stroke-color": theme.text,
          "circle-stroke-width": 2.5,
        }}
      />
      <Layer
        id="stop-names"
        // Under the badges, so the badges are placed first and no name runs into one.
        beforeId="stops-badge"
        type="symbol"
        minzoom={15}
        layout={{
          "text-field": ["get", "name"],
          "text-font": ["Noto Sans Bold"],
          "text-size": 12.5,
          "text-anchor": "top",
          // Clear of its own badge's place (the glyph and 2 px around it), or it would leave itself out.
          "text-offset": [0, 1.2],
          "text-max-width": 9,
          "text-padding": 6,
          // Rail stations claim their space first; a name that would overlap another is left out.
          "symbol-sort-key": ["get", "rank"],
        }}
        paint={{
          "text-color": theme.text,
          "text-halo-color": theme.map,
          "text-halo-width": 1.6,
          "text-opacity": ["case", ["==", ["get", "dim"], 1], DIMMED, 1],
        }}
      />
      <Layer
        key={pass}
        id="stops-heading"
        afterId="stops-glyph"
        type="symbol"
        filter={["has", "heading"]}
        layout={{
          "icon-image": "glyph-heading",
          // The arrowhead sits 29 to 42 px from the picture's middle: just outside the picked dot's
          // ring at this size, just outside a twin's badge at the smaller one.
          "icon-size": ["case", ["==", ["get", "sel"], 1], 0.72, 0.47],
          "icon-rotate": ["get", "heading"],
          "icon-rotation-alignment": "map",
          "icon-allow-overlap": true,
          "icon-ignore-placement": true,
        }}
        paint={{
          "icon-color": theme.text,
          "icon-halo-color": theme.map,
          "icon-halo-width": 1.5,
        }}
      />
    </GeoJSONSource>
  );
}

/** A card over the map with one ✕ on its top-right corner, the same for a stop, a station or a vehicle. */
export function Closable({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const { t } = useTranslation();
  const theme = useTheme();
  return (
    <View style={styles.framed}>
      {children}
      {/* A 48 dp target around the 30 dp disc. */}
      <Pressable
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel={t("vehicle.close")}
        style={({ pressed: down }) => [styles.closeTarget, down && pressed]}
      >
        <View
          style={[
            styles.close,
            { backgroundColor: theme.sheet, shadowColor: theme.shadow, borderColor: theme.cardEdge },
          ]}
        >
          <Icon name="x" size={16} color={theme.icon} />
        </View>
      </Pressable>
    </View>
  );
}

/**
 * About how much of the screen's height a stop card takes with a route or two on it; a map centres
 * a picked stop in what is left above.
 * shortcut: a fixed share, measure the card if picked stops start landing under it.
 */
export const CARD_SHARE = 0.4;

/** A map zooms in to here for a picked station: closer, its exits stand apart; farther, their discs pile up. */
const EXITS_ZOOM = 16.3;

/**
 * Where a map's camera goes for a picked place: its dot in the middle of the map left showing
 * (`top` and `bottom` dp of the `height` are covered), in close enough for a station's exits.
 * shortcut: north-up arithmetic, no camera padding (with a zoom change MapLibre RN 11.5 on Android
 * applies the padding first and zooms the dot off the screen); a turned map lands a little off.
 */
export function pickView(
  place: StopGroup,
  dot: { lat: number; lon: number },
  zoom: number,
  screen: { height: number; top: number; bottom: number },
) {
  const station = place.modes.some((m) => m !== "BUS" && m !== "COACH");
  const z = station && zoom < EXITS_ZOOM ? EXITS_ZOOM : zoom;
  const above = screen.height / 2 - (screen.top + screen.height - screen.bottom) / 2;
  // MapLibre's zoom counts 512 px tiles: 78,271.5 m per dp at the equator at zoom 0.
  const metersPerDp = (78271.517 * Math.cos((dot.lat * Math.PI) / 180)) / 2 ** z;
  return {
    center: [dot.lon, dot.lat - (above * metersPerDp) / 110540] as [number, number],
    ...(z !== zoom && { zoom: z }),
    duration: 350,
  };
}

/** Taipei Metro's sign colours: its exit numbers are black on this yellow. */
const SIGN_YELLOW = "#FFD400";
const SIGN_BLACK = "#111111";

/**
 * A station's exits on the map as the signs show them: each number black on a yellow disc, and over
 * one of them a small sign reading 出口 Exit and its number. The sign starts on the exit nearest the
 * rider (`near`; no sign while their position is unknown) and moves to a tapped one.
 */
export function ExitsLayer({ ids, near }: { ids: readonly string[]; near?: { lat: number; lon: number } | null }) {
  const { t } = useTranslation();
  const exits = useExits(ids);
  const [tapped, setTapped] = useState<number | null>(null);
  const data = useMemo<GeoJSON.FeatureCollection<GeoJSON.Point>>(
    () => ({
      type: "FeatureCollection",
      features: (exits ?? []).map((e, i) => ({
        type: "Feature",
        id: i,
        properties: { ref: e.ref, i },
        geometry: { type: "Point", coordinates: [e.lon, e.lat] },
      })),
    }),
    [exits],
  );
  if (!exits || exits.length === 0) return null;
  const nearest = near
    ? exits.reduce((best, e, i) => (distanceMeters(near, e) < distanceMeters(near, exits[best] ?? e) ? i : best), 0)
    : null;
  const pick = tapped ?? nearest;
  const shown = pick === null ? undefined : exits[pick];
  return (
    <>
      <GeoJSONSource
        id="exits"
        data={data}
        onPress={(e) => {
          e.stopPropagation();
          const i = e.nativeEvent.features[0]?.properties?.i;
          if (typeof i === "number") setTapped(i);
        }}
      >
        <Layer
          id="exit-dots"
          type="circle"
          paint={{
            "circle-radius": 10,
            "circle-color": SIGN_YELLOW,
            "circle-stroke-color": SIGN_BLACK,
            "circle-stroke-width": 1.5,
          }}
        />
        <Layer
          id="exit-refs"
          type="symbol"
          layout={{
            "text-field": ["get", "ref"],
            "text-font": ["Noto Sans Bold"],
            "text-size": 11,
            // Exits of one station stand a few metres apart; each keeps its number.
            "text-allow-overlap": true,
          }}
          paint={{ "text-color": SIGN_BLACK }}
        />
      </GeoJSONSource>
      {shown && (
        <Marker lngLat={[shown.lon, shown.lat]} anchor="bottom" offset={[0, -12]}>
          <View
            accessible
            accessibilityLabel={shown.ref ? t("map.exit", { ref: shown.ref }) : t("map.exitOnly")}
            style={styles.sign}
          >
            <View style={styles.signPanel}>
              <Text allowFontScaling={false} style={styles.signZh}>
                出口
              </Text>
              <Text allowFontScaling={false} style={styles.signEn}>
                Exit
              </Text>
              {shown.ref !== "" && (
                <Text allowFontScaling={false} style={styles.signRef}>
                  {shown.ref}
                </Text>
              )}
            </View>
            <View style={styles.signTail} />
          </View>
        </Marker>
      )}
    </>
  );
}

/** Which way in: the exit nearest the rider and, when that one has no lift, the nearest that has. */
function ExitLine({ exits, here }: { exits: readonly StationExit[]; here: { lat: number; lon: number } }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const near = nearestExits(exits, here);
  if (near.length === 0) return null;
  return (
    <View style={styles.exits}>
      {near.map(({ exit, meters }) => {
        const label = `${exit.ref ? t("map.exit", { ref: exit.ref }) : t("map.exitOnly")} · ${formatDistance(meters)}`;
        return (
          <View
            key={`${exit.ref} ${exit.lat}`}
            accessible
            accessibilityLabel={exit.lift ? `${label}, ${t("map.exitLift")}` : label}
            style={styles.exit}
          >
            {exit.lift && <Icon name="elevator" size={14} color={theme.icon} />}
            <ThemedText type="small" themeColor="textSecondary">
              {label}
            </ThemedText>
          </View>
        );
      })}
    </View>
  );
}

/** Which way a bus stop's buses drive off: the word for the arrowhead on its dot. */
function HeadingLine({ bearing }: { bearing: number }) {
  const { t } = useTranslation();
  return (
    <ThemedText type="small" themeColor="textSecondary" style={styles.exits}>
      {t("map.heading", { way: t(`map.way.${bearing}`) })}
    </ThemedText>
  );
}

/**
 * A tapped stop: its way in (a station with the rider's position known) or the way its buses drive
 * off, and its next departures; its name opens all of them.
 */
export function StopCard({
  place,
  here,
  onClose,
}: {
  place: StopGroup;
  here?: { lat: number; lon: number } | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const english = useLocale() !== "zh-TW";
  const exits = useExits(place.ids);
  // The place by its coordinates and name: any platform or pole of it will do for a trip.
  const spot = { lat: place.lat, lon: place.lon, label: (english && place.nameEn) || place.name };
  return (
    <Closable onClose={onClose}>
      <View
        style={[styles.card, { backgroundColor: theme.sheet, shadowColor: theme.shadow, borderColor: theme.cardEdge }]}
      >
        <ScrollView style={styles.cardScroll} contentContainerStyle={styles.cardBody}>
          <NearbyDepartures
            places={[place]}
            under={
              exits && here ? (
                <ExitLine exits={exits} here={here} />
              ) : place.bearing !== undefined && !exits ? (
                <HeadingLine bearing={place.bearing} />
              ) : null
            }
          />
        </ScrollView>
        {/* A stop picked on the map leads to its routes: to it from here, or from it. */}
        <View style={styles.cardActions}>
          <View style={styles.flex}>
            <PrimaryButton
              large={false}
              icon="route"
              title={t("stop.routes")}
              onPress={() => routesTo(spot, t("common.currentLocation"))}
            />
          </View>
          <View style={styles.flex}>
            <PrimaryButton kind="secondary" title={t("stop.startHere")} onPress={() => routesFrom(spot)} />
          </View>
        </View>
      </View>
    </Closable>
  );
}

/** A tapped bus or train, and the way to its route. */
export function VehiclePickCard({ vehicle, onClose }: { vehicle: Vehicle; onClose: () => void }) {
  return (
    <Closable onClose={onClose}>
      <VehicleCard
        vehicle={vehicle}
        onRoute={() => router.push({ pathname: "/route/[id]", params: { id: vehicle.routeId } })}
      />
    </Closable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 20,
    borderWidth: 1,
    paddingTop: 4,
    paddingBottom: 12,
    shadowOpacity: 0.2,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  // With the two buttons under it, the card stays about as tall as CARD_SHARE allows for.
  cardScroll: { maxHeight: 278 },
  cardBody: { paddingHorizontal: 16 },
  // The sign over an exit, as on a platform: heavy 出口 with a small Exit at its foot, then the number.
  sign: { alignItems: "center" },
  signPanel: {
    flexDirection: "row",
    alignItems: "flex-end",
    backgroundColor: SIGN_YELLOW,
    borderColor: SIGN_BLACK,
    borderWidth: 1.5,
    borderRadius: 7,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  signZh: { color: SIGN_BLACK, fontSize: 15, lineHeight: 20, fontWeight: 900 },
  signEn: { color: SIGN_BLACK, fontSize: 9, lineHeight: 13, fontWeight: 700, marginLeft: 1 },
  signRef: { color: SIGN_BLACK, fontSize: 19, lineHeight: 22, fontWeight: 900, marginLeft: 6 },
  signTail: {
    width: 9,
    height: 9,
    marginTop: -5.5,
    backgroundColor: SIGN_YELLOW,
    borderColor: SIGN_BLACK,
    borderRightWidth: 1.5,
    borderBottomWidth: 1.5,
    transform: [{ rotate: "45deg" }],
  },
  exits: { flexDirection: "row", flexWrap: "wrap", columnGap: 14, rowGap: 2, paddingBottom: 4 },
  exit: { flexDirection: "row", alignItems: "center", gap: 4 },
  framed: { shadowOpacity: 0.2, shadowRadius: 14, shadowOffset: { width: 0, height: 4 }, elevation: 6 },
  // The disc keeps its place on the card's corner; the target around it is 9 dp larger each way.
  closeTarget: {
    position: "absolute",
    top: -21,
    right: -16,
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    elevation: 7,
  },
  close: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  cardActions: { flexDirection: "row", gap: 8, paddingHorizontal: 16, paddingTop: 10 },
  flex: { flex: 1 },
});
