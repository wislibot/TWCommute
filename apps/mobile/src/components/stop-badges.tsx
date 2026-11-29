import { Images, Layer } from "@maplibre/maplibre-react-native";
import type { LegMode } from "@twc/contracts";
import { MAP_GLYPHS } from "@/components/icon";
import { vehicleKind } from "@/lib/modes";

/**
 * The glyph a stop of these modes wears: trains win over the buses that stop outside a station, and
 * a station shows its own kind (metro, TRA, HSR: `ids` tell HSR from TRA).
 */
export const badgeKind = (modes: readonly LegMode[], ids: readonly string[] = []) => {
  const rail = modes.find((m) => m !== "BUS" && m !== "COACH" && m !== "WALK");
  return rail ? vehicleKind(rail, ids.find((id) => id.includes("THSR")) ?? ids[0]) : "bus";
};

/**
 * The glyph images the badges use. Put it in the map itself, not in a source: on iOS a GeoJSONSource
 * takes only layers as children, and anything else there crashes it.
 */
export function MapGlyphs() {
  return <Images images={MAP_GLYPHS} />;
}

/**
 * Stops on a map as round badges in their line's colour with the app's bus or train glyph, the same
 * picture the stop wears everywhere else. Features need `color` and `kind` (a `VehicleKind`);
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
          // Every badge shows, and holds its place: a name (a layer below this one) or one of the
          // map's own labels that would run into a badge is left out, not drawn half under it.
          // No icon-padding here: MapLibre RN 11.5 on Android takes only a list for it and crashes
          // on a number, which the types allow.
          "icon-allow-overlap": true,
        }}
        paint={{ "icon-color": "#FFFFFF" }}
      />
    </>
  );
}
