import type { StyleSpecification } from "@maplibre/maplibre-react-native";
import liberty from "./map-liberty.json";

type Paint = Record<string, unknown>;
type Layer = { id: string; type: string; paint?: Paint; [key: string]: unknown };

/**
 * The light map: OpenFreeMap's Liberty (saved as map-liberty.json), which draws the shops, cafés,
 * temples, parks and buildings the tiles carry, so riders can find a place by what is around it.
 * Changes: no 3D buildings (they cost frames on phones), no OpenStreetMap bus stops or stations (the
 * app draws its own, from the live feeds, and they open departures), and house numbers from z18.
 */
export function lightStyle(): StyleSpecification {
  const layers: Layer[] = [];
  for (const layer of liberty.layers as Layer[]) {
    if (layer.id === "building-3d" || layer.id === "poi_transit") continue;
    // The ranked place layers carry bus stops and stations too: leave those to the app's own.
    layers.push(layer.id.startsWith("poi_") ? { ...layer, filter: ["all", layer.filter, NOT_TRANSIT] } : layer);
    if (layer.id === "building") layers.push(HOUSE_NUMBERS);
  }
  return { ...liberty, layers } as unknown as StyleSpecification;
}

const NOT_TRANSIT = ["!", ["match", ["get", "class"], ["bus", "railway", "rail", "airport"], true, false]];

const HOUSE_NUMBERS: Layer = {
  id: "housenumber",
  type: "symbol",
  source: "openmaptiles",
  "source-layer": "housenumber",
  // Taiwan's data carries about 2,000 per downtown tile: at z17 they bury the street names.
  minzoom: 18,
  layout: { "text-field": "{housenumber}", "text-font": ["Noto Sans Regular"], "text-size": 10 },
  paint: { "text-color": "#8A8580", "text-halo-color": "#F8F4F0", "text-halo-width": 1 },
};

/**
 * The dark map: the light map's layers recoloured. Main roads keep at least 3:1 and labels at least
 * 7:1 against the land (map-style.test.ts measures them), in the app's blue-grey; buildings stand a
 * step off the land so blocks read at night.
 */
export const DARK = {
  // Colors.dark.map, so the map does not flash while tiles load.
  land: "#16191E",
  residential: "#181B21",
  park: "#17251E",
  water: "#0D2236",
  waterway: "#1F4566",
  building: "#262B33",
  buildingEdge: "#3A404B",
  path: "#4A515C",
  minor: "#3E4550",
  majorCasing: "#262A31",
  major: "#616976",
  motorwayCasing: "#2A2E35",
  motorway: "#7A8290",
  rail: "#5A6270",
  boundary: "#5A6270",
  aeroway: "#2A2F37",
  roadLabel: "#AEB5C0",
  houseNumber: "#8A92A0",
  label: "#D3D8E0",
  city: "#EEF1F5",
  waterLabel: "#8FB5DA",
} as const;

/** A light-map layer's dark colours, by what the layer draws. */
function darkPaint({ id, type }: Layer): Paint {
  const text = (color: string, halo: string = DARK.land) => ({ "text-color": color, "text-halo-color": halo });
  if (type === "background") return { "background-color": DARK.land };
  if (type === "symbol") {
    // Shields and one-way arrows draw on their own light badges.
    if (id.includes("shield") || id.includes("arrow")) return {};
    if (id.startsWith("water")) return text(DARK.waterLabel, DARK.water);
    if (id.startsWith("highway-name") || id === "airport") return text(DARK.roadLabel);
    if (id === "housenumber") return text(DARK.houseNumber);
    if (/city|country/.test(id)) return text(DARK.city);
    return text(DARK.label);
  }
  if (id === "building") return { "fill-color": DARK.building, "fill-outline-color": DARK.buildingEdge };
  if (id === "water") return { "fill-color": DARK.water };
  if (id.startsWith("waterway")) return { "line-color": DARK.waterway };
  if (id.startsWith("aeroway")) return { [`${type}-color`]: DARK.aeroway };
  if (id.startsWith("boundary")) return { "line-color": DARK.boundary };
  if (type === "fill") {
    const green = /park|wood|grass|pitch|cemetery|wetland/.test(id);
    return {
      "fill-color": green ? DARK.park : DARK.residential,
      "fill-outline-color": green ? DARK.park : DARK.residential,
    };
  }
  if (id === "park_outline") return { "line-color": DARK.park };
  // Roads and railways (tunnels and bridges alike).
  if (id.endsWith("hatching")) return { "line-color": DARK.land };
  if (id.includes("rail")) return { "line-color": DARK.rail };
  const motorway = id.includes("motorway");
  if (id.endsWith("casing")) return { "line-color": motorway ? DARK.motorwayCasing : DARK.majorCasing };
  if (motorway) return { "line-color": DARK.motorway };
  if (/trunk|primary|secondary|tertiary|_link/.test(id)) return { "line-color": DARK.major };
  if (id.includes("path")) return { "line-color": DARK.path };
  return { "line-color": DARK.minor };
}

/** The light map with every layer's colours swapped for the dark ones above. */
export function darkStyle(base: StyleSpecification = lightStyle()): StyleSpecification {
  const style = base as unknown as { layers: Layer[] };
  return {
    ...style,
    layers: style.layers.map((layer) => {
      if (layer.type === "raster") return layer;
      // Patterns are light images that colours cannot change: plain fills instead.
      const { "fill-pattern": _pattern, ...paint } = { ...layer.paint, ...darkPaint(layer) };
      return { ...layer, paint };
    }),
  } as unknown as StyleSpecification;
}

/**
 * The walk-time bubble on a stop's map: solid blue with white words and a white ring, as Google
 * Maps labels walks, so it stands off both the light and the dark map (see map-style.test).
 */
export const WALK_BUBBLE = "#1A73E8";
