import { GeoJSONSource, Layer } from "@maplibre/maplibre-react-native";
import { useTheme } from "@/hooks/use-theme";

/**
 * A route on a map (lib/geo itineraryGeoJson): each ride as a line in its colour over a casing, and
 * the walks dotted in ink.
 */
export function RouteLayers({ data }: { data: GeoJSON.FeatureCollection<GeoJSON.LineString> }) {
  const theme = useTheme();
  return (
    <GeoJSONSource id="route" data={data}>
      <Layer
        id="route-casing"
        type="line"
        filter={["!", ["get", "dashed"]]}
        layout={{ "line-cap": "round", "line-join": "round" }}
        paint={{ "line-color": theme.sheet, "line-width": 9 }}
      />
      <Layer
        id="route-line"
        type="line"
        filter={["!", ["get", "dashed"]]}
        layout={{ "line-cap": "round", "line-join": "round" }}
        paint={{ "line-color": ["get", "color"], "line-width": 6 }}
      />
      <Layer
        id="route-walk"
        type="line"
        filter={["get", "dashed"]}
        layout={{ "line-cap": "round", "line-join": "round" }}
        paint={{ "line-color": theme.tint, "line-width": 4.5, "line-dasharray": [0.1, 1.8] }}
      />
    </GeoJSONSource>
  );
}
