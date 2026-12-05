import { Images, Layer } from "@maplibre/maplibre-react-native";
import type { LegMode } from "@twc/contracts";
import { createContext, useContext, useEffect, useState } from "react";
import { Platform } from "react-native";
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

/** How many times the map's style has finished loading (TransitMap counts; light/dark reloads it). */
export const StyleLoads = createContext(0);

/**
 * A key for a layer that draws the glyphs. On Android, MapLibre RN 11.5 puts an empty placeholder in
 * the style for each glyph once the style loads, and swaps the real picture in from a background
 * task; badges laid out before the swap stay empty until the map moves (a station screen opened from
 * cached stops showed plain dots). Re-keying after each style load lays the layer out again.
 * shortcut: timed after the style loads; if a glyph ever takes over 1.5 s to decode, patch the
 * library to report when its images are in.
 */
export function useGlyphPass() {
  const loads = useContext(StyleLoads);
  const [pass, setPass] = useState(0);
  useEffect(() => {
    if (Platform.OS !== "android" || loads === 0) return;
    const timers = [400, 1500].map((ms) => setTimeout(() => setPass((p) => p + 1), ms));
    return () => timers.forEach(clearTimeout);
  }, [loads]);
  return pass;
}

/** How far the stops that were not picked fade while one is. */
export const DIMMED = 0.4;

/** One number when a feature's flag is set, another when not. */
type When = ["case", ["==", ["get", string], number], number, number];

/**
 * Stops on a map as round badges in their line's colour with the app's bus or train glyph, the same
 * picture the stop wears everywhere else. Features need `color` and `kind` (a `VehicleKind`);
 * `id` keeps two maps' layers apart. Goes inside a GeoJSONSource; needs <MapGlyphs /> in the map.
 * With `focus`, features also say `sel` and `dim` (1 or 0): the picked stop grows, the rest fade.
 */
export function StopBadgeLayers({ id, radius = 10, focus }: { id: string; radius?: number; focus?: boolean }) {
  const pass = useGlyphPass();
  const size = (r: number): number | When => (focus ? ["case", ["==", ["get", "sel"], 1], r * 1.3, r] : r);
  const opacity: number | When = focus ? ["case", ["==", ["get", "dim"], 1], DIMMED, 1] : 1;
  return (
    <>
      <Layer
        id={`${id}-badge`}
        type="circle"
        paint={{
          "circle-radius": size(radius),
          "circle-color": ["get", "color"],
          "circle-stroke-width": 2,
          "circle-stroke-color": "#FFFFFF",
          "circle-opacity": opacity,
          "circle-stroke-opacity": opacity,
        }}
      />
      <Layer
        key={pass}
        id={`${id}-glyph`}
        afterId={`${id}-badge`}
        type="symbol"
        layout={{
          "icon-image": ["concat", "glyph-", ["get", "kind"]],
          // The glyphs are 96 px squares: about 1.3 radii across.
          "icon-size": size((radius * 1.3) / 96),
          // Every badge shows, and holds its place: a name (a layer below this one) or one of the
          // map's own labels that would run into a badge is left out, not drawn half under it.
          // No icon-padding here: MapLibre RN 11.5 on Android takes only a list for it and crashes
          // on a number, which the types allow.
          "icon-allow-overlap": true,
        }}
        paint={{ "icon-color": "#FFFFFF", "icon-opacity": opacity }}
      />
    </>
  );
}
