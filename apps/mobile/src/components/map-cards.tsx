import { GeoJSONSource, Layer } from "@maplibre/maplibre-react-native";
import type { StopSummary, Vehicle } from "@twc/contracts";
import { router } from "expo-router";
import { type ReactNode, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Icon } from "@/components/icon";
import { dotPlace, NearbyDepartures } from "@/components/nearby";
import { badgeKind, StopBadgeLayers } from "@/components/stop-badges";
import { Chip, pressed } from "@/components/ui";
import { VehicleCard } from "@/components/vehicle-layer";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useTheme } from "@/hooks/use-theme";
import type { StopGroup } from "@/lib/departures";
import type { stopDots } from "@/lib/geo";
import { useLocale } from "@/lib/hooks";
import { legColor } from "@/lib/modes";

type Dots = ReturnType<typeof stopDots<StopSummary>>;

/**
 * One dot per place: a rail station's colour wins over the buses that stop outside it. Each name is
 * on one dot only (a stop's two sides of the street are one name), rail stations ranked first, so
 * MapLibre labels as many as fit without overlapping and adds more as the map zooms in.
 */
function stopsGeoJson(dots: Dots, dark: boolean, english: boolean): GeoJSON.FeatureCollection<GeoJSON.Point> {
  const named = new Set<string>();
  return {
    type: "FeatureCollection",
    features: dots.map((d) => {
      const modes = d.stops.flatMap((s) => s.modes);
      const rail = modes.find((m) => m !== "BUS");
      // The name of the place a tap opens, which is the one the badge shows.
      const place = dotPlace(d.stops);
      // Once per Chinese name: TDX spells one place's English several ways ("Dong  Men", "Dongmen").
      const zh = place?.name ?? "";
      const name = ((english && place?.nameEn) || zh).replace(/\s+/g, " ");
      const label = zh && !named.has(zh) ? name : "";
      named.add(zh);
      return {
        type: "Feature",
        id: d.ids[0],
        properties: {
          color: legColor(rail ?? modes[0] ?? "OTHER", undefined, dark),
          kind: badgeKind(modes, d.ids),
          name: label,
          rank: rail ? 0 : 1,
        },
        geometry: { type: "Point", coordinates: [d.lon, d.lat] },
      };
    }),
  };
}

/** The stops on a map as badges, named from z15; a tap hands back the dot's first stop id. */
export function StopsLayer({ dots, onPress }: { dots: Dots; onPress: (id: string) => void }) {
  const theme = useTheme();
  const dark = useColorScheme() === "dark";
  const english = useLocale() !== "zh-TW";
  const data = useMemo(() => stopsGeoJson(dots, dark, english), [dots, dark, english]);
  if (dots.length === 0) return null;
  return (
    <GeoJSONSource
      id="stops"
      data={data}
      onPress={(e) => {
        e.stopPropagation();
        const id = e.nativeEvent.features[0]?.id;
        if (id !== undefined) onPress(String(id));
      }}
    >
      <StopBadgeLayers id="stops" />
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
        paint={{ "text-color": theme.text, "text-halo-color": theme.map, "text-halo-width": 1.6 }}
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
      <Pressable
        onPress={onClose}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={t("vehicle.close")}
        style={({ pressed: down }) => [
          styles.close,
          { backgroundColor: theme.sheet, shadowColor: theme.shadow, borderColor: theme.cardEdge },
          down && pressed,
        ]}
      >
        <Icon name="x" size={16} color={theme.icon} />
      </Pressable>
    </View>
  );
}

/** A tapped stop: its next departures, and the way to all of them. */
export function StopCard({ place, onClose }: { place: StopGroup; onClose: () => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  return (
    <Closable onClose={onClose}>
      <View
        style={[styles.card, { backgroundColor: theme.sheet, shadowColor: theme.shadow, borderColor: theme.cardEdge }]}
      >
        <ScrollView style={styles.cardScroll} contentContainerStyle={styles.cardBody}>
          <NearbyDepartures places={[place]} />
        </ScrollView>
        <View style={styles.cardActions}>
          <Chip
            icon="clock"
            label={t("map.allDepartures")}
            tint
            onPress={() =>
              place.ids[0] &&
              router.push({ pathname: "/stop/[id]", params: { id: place.ids[0], ids: place.ids.join(",") } })
            }
          />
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
  cardScroll: { maxHeight: 340 },
  cardBody: { paddingHorizontal: 16 },
  cardActions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  framed: { shadowOpacity: 0.2, shadowRadius: 14, shadowOffset: { width: 0, height: 4 }, elevation: 6 },
  close: {
    position: "absolute",
    top: -12,
    right: -8,
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    elevation: 7,
  },
});
