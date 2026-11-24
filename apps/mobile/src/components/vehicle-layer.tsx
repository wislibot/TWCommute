import { GeoJSONSource, Images, Layer, type SymbolLayerSpecification } from "@maplibre/maplibre-react-native";
import type { Vehicle } from "@twc/contracts";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, View } from "react-native";
import { ModeChip } from "@/components/badges";
import { Icon } from "@/components/icon";
import { ThemedText } from "@/components/themed-text";
import { pressed } from "@/components/ui";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useTheme } from "@/hooks/use-theme";
import { formatTime } from "@/lib/format";
import { useLocale, useNow } from "@/lib/hooks";
import { seenAgo, vehicleName, vehiclesGeoJson } from "@/lib/vehicles";

/**
 * A bus, a TRA train, a metro train and the HSR seen from above, front up (scripts/gen-vehicle-sprites.mjs): the body as a signed
 * distance field so each line tints it its own colour, and its windows and roof drawn over it.
 */
const SPRITES = {
  "bus-body": { source: require("../../assets/images/bus-sdf.png"), sdf: true },
  "bus-details": require("../../assets/images/bus-details.png"),
  "train-body": { source: require("../../assets/images/train-sdf.png"), sdf: true },
  "train-details": require("../../assets/images/train-details.png"),
  "metro-body": { source: require("../../assets/images/metro-sdf.png"), sdf: true },
  "metro-details": require("../../assets/images/metro-details.png"),
  "hsr-body": { source: require("../../assets/images/hsr-sdf.png"), sdf: true },
  "hsr-details": require("../../assets/images/hsr-details.png"),
};
/** A vehicle standing at a stop: the YouBike yellow, bright on both maps. */
const AT_STOP = "#F5B400";
/** Often enough that a bus at 40 km/h steps about 8 m: smooth to the eye, light on the phone. */
const FRAME_MS = 700;

/**
 * Buses and trains moving along their tracks: a pointer in the line's colour turned the way it is
 * going, and its number beside it. Timetable positions (no live data) are paler.
 */
export function VehicleLayer({
  vehicles,
  onPress,
  selected,
}: {
  vehicles: readonly Vehicle[];
  onPress?: (v: Vehicle) => void;
  selected?: string | null;
}) {
  const dark = useColorScheme() === "dark";
  const english = useLocale() !== "zh-TW";
  const [t, setT] = useState(() => Date.now() / 1000);
  useEffect(() => {
    if (vehicles.length === 0) return;
    const id = setInterval(() => setT(Date.now() / 1000), FRAME_MS);
    return () => clearInterval(id);
  }, [vehicles.length]);
  const data = useMemo(() => vehiclesGeoJson(vehicles, t, dark, english), [vehicles, t, dark, english]);
  // Body and details are two layers that must turn and scale together.
  const sprite: SymbolLayerSpecification["layout"] = {
    "icon-rotate": ["get", "bearing"],
    "icon-rotation-alignment": "map",
    "icon-size": [
      "interpolate",
      ["linear"],
      ["zoom"],
      11,
      0.3,
      15,
      ["case", ["==", ["id"], selected ?? ""], 0.56, 0.44],
    ],
    "icon-allow-overlap": true,
    "icon-ignore-placement": true,
  };
  return (
    <>
      <Images images={SPRITES} />
      <GeoJSONSource
        id="vehicles"
        data={data}
        onPress={(e) => {
          // A tap on a vehicle is not also a tap on the map (which closes cards).
          e.stopPropagation();
          const id = e.nativeEvent.features[0]?.id;
          const v = vehicles.find((x) => x.id === id);
          if (v) onPress?.(v);
        }}
      >
        <Layer
          id="vehicle-body"
          type="symbol"
          layout={{ ...sprite, "icon-image": ["concat", ["get", "kind"], "-body"] }}
          paint={{
            // Yellow while it stands at a stop, so you can see it is there to board.
            // The HSR's white livery is all in its details: a white body keeps it white when drawn faded.
            "icon-color": [
              "case",
              ["get", "atStop"],
              AT_STOP,
              ["==", ["get", "kind"], "hsr"],
              "#FFFFFF",
              ["get", "color"],
            ],
            // A white ring on both maps, as the walk bubble has. MapLibre reads an icon's distance field
            // at 8 px per unit at full size, so a wide halo on a small icon fills the whole square.
            "icon-halo-color": "#FFFFFF",
            "icon-halo-width": 1,
            "icon-opacity": ["case", ["get", "live"], 1, 0.7],
          }}
        />
        <Layer
          id="vehicle-details"
          type="symbol"
          layout={{ ...sprite, "icon-image": ["concat", ["get", "kind"], "-details"] }}
          paint={{ "icon-opacity": ["case", ["get", "live"], 1, 0.7] }}
        />
        <Layer
          id="vehicle-name"
          type="symbol"
          minzoom={12.5}
          layout={{
            "text-field": ["get", "name"],
            "text-font": ["Noto Sans Bold"],
            "text-size": 12,
            "text-anchor": "left",
            "text-offset": [1.5, 0],
            "text-allow-overlap": false,
            "text-optional": true,
          }}
          paint={{
            "text-color": ["case", ["get", "atStop"], "#1A1300", "#FFFFFF"],
            "text-halo-color": ["case", ["get", "atStop"], AT_STOP, ["get", "color"]],
            "text-halo-width": 2.5,
          }}
        />
      </GeoJSONSource>
    </>
  );
}

/** What a tapped vehicle is: its line and where it is going, how fresh, how late, and its next stop. */
export function VehicleCard({
  vehicle: v,
  onClose,
  onRoute,
}: {
  vehicle: Vehicle;
  /** An ✕ in the card; left out where the card sits in a frame with its own (the map's). */
  onClose?: () => void;
  /** Opens the vehicle's route; left out on the route's own screen. */
  onRoute?: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const locale = useLocale();
  const english = locale !== "zh-TW";
  const now = useNow(5000);
  const towards = (english && v.headsignEn) || v.headsign;
  const late = v.delaySeconds !== undefined ? Math.round(v.delaySeconds / 60) : undefined;
  const status = [
    v.waiting
      ? t("vehicle.waiting")
      : v.fromTimes
        ? t("vehicle.fromTimes")
        : v.live
          ? t("vehicle.liveSeen", { seconds: seenAgo(v, now) })
          : t("vehicle.scheduled"),
    late !== undefined && (late > 0 ? t("vehicle.late", { minutes: late }) : t("vehicle.onTime")),
  ]
    .filter(Boolean)
    .join(" · ");
  const next =
    v.next &&
    (v.next.at
      ? t("vehicle.nextAt", { name: v.next.name, time: formatTime(new Date(v.next.at * 1000).toISOString(), locale) })
      : t("vehicle.next", { name: v.next.name }));
  return (
    <View style={[styles.card, { backgroundColor: theme.sheet, shadowColor: theme.shadow }]}>
      <View style={styles.row}>
        <ModeChip mode={v.mode} id={v.routeId} label={vehicleName(v, english) || undefined} color={v.color} size={36} />
        <View style={styles.flex}>
          {(towards || v.trainClass) && (
            <ThemedText type="headline" lang="zh" numberOfLines={1}>
              {[v.trainClass && t(`train.${v.trainClass}`), towards && t("vehicle.towards", { place: towards })]
                .filter(Boolean)
                .join(" · ")}
            </ThemedText>
          )}
          <View style={styles.row}>
            {v.live && <View style={[styles.dot, { backgroundColor: theme.success }]} />}
            <ThemedText
              type="small"
              style={late && late > 0 ? { color: theme.warning } : undefined}
              themeColor={late && late > 0 ? undefined : "textSecondary"}
            >
              {status}
            </ThemedText>
          </View>
        </View>
        {onClose && (
          <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel={t("vehicle.close")}>
            <Icon name="x" size={20} color={theme.icon} />
          </Pressable>
        )}
      </View>
      {(next || v.plate) && (
        <ThemedText type="small" lang="zh" themeColor="textSecondary" numberOfLines={2}>
          {[next, v.plate && t("vehicle.plate", { plate: v.plate })].filter(Boolean).join(" · ")}
        </ThemedText>
      )}
      {onRoute && (
        <Pressable
          onPress={onRoute}
          accessibilityRole="button"
          style={({ pressed: down }) => [styles.route, { backgroundColor: theme.surface }, down && pressed]}
        >
          <Icon name="route" size={15} color={theme.brandOnTint} />
          <ThemedText type="small" style={[styles.bold, { color: theme.brandOnTint }]}>
            {t("route.open")}
          </ThemedText>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  bold: { fontWeight: 700 },
  route: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    minHeight: 40,
    borderRadius: 20,
  },
  card: {
    borderRadius: 16,
    padding: 12,
    gap: 6,
    shadowOpacity: 0.18,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 3 },
    elevation: 5,
  },
});
