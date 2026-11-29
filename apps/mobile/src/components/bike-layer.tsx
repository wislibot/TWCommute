import { GeoJSONSource, Layer } from "@maplibre/maplibre-react-native";
import type { BikeStation } from "@twc/contracts";
import { useMemo } from "react";
import { useGlyphPass } from "@/components/stop-badges";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useTheme } from "@/hooks/use-theme";
import { bikesGeoJson } from "@/lib/geo";

/**
 * YouBike docks on a map: yellow with the bikes to rent beside them; empty docks amber-ringed,
 * out-of-service ones grey. Needs <MapGlyphs /> on the same map for the bike glyph.
 */
export function BikesLayer({ stations, onPress }: { stations: BikeStation[]; onPress: (id: string) => void }) {
  const theme = useTheme();
  const dark = useColorScheme() === "dark";
  const quiet = dark ? "#22262D" : "#FFFFFF";
  const pass = useGlyphPass();
  // Built once per answer: handing MapLibre new data on every pan redraws (and blinks) the layer.
  const data = useMemo(() => bikesGeoJson(stations), [stations]);
  return (
    <GeoJSONSource
      id="bikes"
      data={data}
      onPress={(e) => {
        e.stopPropagation();
        const id = e.nativeEvent.features[0]?.id;
        if (id !== undefined) onPress(String(id));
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
        key={pass}
        id="bike-glyphs"
        afterId="bike-pins"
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
  );
}
