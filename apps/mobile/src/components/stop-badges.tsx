import { Images, Layer } from "@maplibre/maplibre-react-native";
import type { LegMode } from "@twc/contracts";
import { MAP_GLYPHS } from "@/components/icon";

/** The glyph a stop of these modes wears: trains win over the buses that stop outside a station. */
export const badgeKind = (modes: readonly LegMode[]) =>
  modes.some((m) => m !== "BUS" && m !== "COACH" && m !== "WALK") ? "train" : "bus";

/**
 * The glyph images the badges use. Put it in the map itself, not in a source: on iOS a GeoJSONSource
 * takes only layers as children, and anything else there crashes it.
 */
export function MapGlyphs() {
  return <Images images={MAP_GLYPHS} />;
}

/**
 * Stops on a map as round badges in their line's colour with the app's bus or train glyph, the same
 * picture the stop wears everywhere else. Features need `color` and `kind` ("bus" | "train");
 * `id` keeps two maps' layers apart. Goes inside a GeoJSONSource; needs <MapGlyphs /> in the map.
 */
export function StopBadgeLayers({ id, radius = 10 }: { id: string; radius?: number }) {
  return (
    <>
      <Layer
        id={`${id}-badge`}
        type="circle"
        paint={{
          "circle-radius": radius,
          "circle-color": ["get", "color"],
          "circle-stroke-width": 2,
          "circle-stroke-color": "#FFFFFF",
        }}
      />
      <Layer
        id={`${id}-glyph`}
        type="symbol"
        layout={{
          "icon-image": ["concat", "glyph-", ["get", "kind"]],
          // The glyphs are 96 px squares: about 1.3 radii across.
          "icon-size": (radius * 1.3) / 96,
          "icon-allow-overlap": true,
          "icon-ignore-placement": true,
        }}
        paint={{ "icon-color": "#FFFFFF" }}
      />
    </>
  );
}
