import type { StyleSpecification } from "@maplibre/maplibre-react-native";
import positron from "./map-positron.json";

/**
 * The dark map: OpenFreeMap's Positron (the light map, saved as map-positron.json) recoloured.
 * OpenFreeMap's own dark style draws side streets at 1.1:1 against the land and labels at 2.4:1,
 * so at night only the pins showed. These colours keep the light map's layers and give main roads
 * at least 3:1 and labels at least 7:1 (map-style.test.ts measures them), in the app's blue-grey.
 */
export const DARK = {
  // Colors.dark.map, so the map does not flash while tiles load.
  land: "#16191E",
  residential: "#181B21",
  park: "#17251E",
  water: "#0D2236",
  waterway: "#1F4566",
  building: "#22262D",
  buildingEdge: "#2C3139",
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
  label: "#D3D8E0",
  city: "#EEF1F5",
  waterLabel: "#8FB5DA",
} as const;

type Paint = Record<string, unknown>;

/** Paint per layer; every colour in Positron must be listed here, or the light map shows through. */
const PAINT: Record<string, Paint> = {
  background: { "background-color": DARK.land },
  park: { "fill-color": DARK.park },
  water: { "fill-color": DARK.water },
  landcover_ice_shelf: { "fill-color": DARK.residential },
  landcover_glacier: { "fill-color": DARK.residential },
  landuse_residential: { "fill-color": DARK.residential },
  landcover_wood: { "fill-color": DARK.park },
  waterway: { "line-color": DARK.waterway },
  building: { "fill-color": DARK.building, "fill-outline-color": DARK.buildingEdge },
  tunnel_motorway_casing: { "line-color": DARK.motorwayCasing },
  tunnel_motorway_inner: { "line-color": DARK.minor },
  "aeroway-taxiway": { "line-color": DARK.aeroway },
  "aeroway-runway-casing": { "line-color": DARK.aeroway },
  "aeroway-area": { "fill-color": DARK.aeroway },
  "aeroway-runway": { "line-color": DARK.minor },
  road_area_pier: { "fill-color": DARK.land },
  road_pier: { "line-color": DARK.land },
  highway_path: { "line-color": DARK.path },
  highway_minor: { "line-color": DARK.minor },
  highway_major_casing: { "line-color": DARK.majorCasing },
  highway_major_inner: { "line-color": DARK.major },
  highway_major_subtle: { "line-color": DARK.minor },
  highway_motorway_casing: { "line-color": DARK.motorwayCasing },
  highway_motorway_inner: { "line-color": DARK.motorway },
  highway_motorway_subtle: { "line-color": DARK.minor },
  railway_transit: { "line-color": DARK.rail },
  railway_transit_dashline: { "line-color": DARK.land },
  railway_service: { "line-color": DARK.rail },
  railway_service_dashline: { "line-color": DARK.land },
  railway: { "line-color": DARK.rail },
  railway_dashline: { "line-color": DARK.land },
  highway_motorway_bridge_casing: { "line-color": DARK.motorwayCasing },
  highway_motorway_bridge_inner: { "line-color": DARK.motorway },
  boundary_3: { "line-color": DARK.boundary },
  boundary_2: { "line-color": DARK.boundary },
  boundary_disputed: { "line-color": DARK.boundary },
  waterway_line_label: { "text-color": DARK.waterLabel, "text-halo-color": DARK.water },
  water_name_point_label: { "text-color": DARK.waterLabel, "text-halo-color": DARK.water },
  water_name_line_label: { "text-color": DARK.waterLabel, "text-halo-color": DARK.water },
  "highway-name-path": { "text-color": DARK.roadLabel, "text-halo-color": DARK.land },
  "highway-name-minor": { "text-color": DARK.roadLabel, "text-halo-color": DARK.land },
  "highway-name-major": { "text-color": DARK.roadLabel, "text-halo-color": DARK.land },
  airport: { "text-color": DARK.roadLabel, "text-halo-color": DARK.land },
  label_other: { "text-color": DARK.label, "text-halo-color": DARK.land },
  label_village: { "text-color": DARK.label, "text-halo-color": DARK.land },
  label_town: { "text-color": DARK.label, "text-halo-color": DARK.land },
  label_state: { "text-color": DARK.label, "text-halo-color": DARK.land },
  label_city: { "text-color": DARK.city, "text-halo-color": DARK.land },
  label_city_capital: { "text-color": DARK.city, "text-halo-color": DARK.land },
  label_country_3: { "text-color": DARK.city, "text-halo-color": DARK.land },
  label_country_2: { "text-color": DARK.city, "text-halo-color": DARK.land },
  label_country_1: { "text-color": DARK.city, "text-halo-color": DARK.land },
};

/** Positron with every layer's colours swapped for the dark ones above. */
export function darkStyle(base: { layers: { id: string; paint?: Paint }[] } = positron): StyleSpecification {
  return {
    ...base,
    layers: base.layers.map((layer) => ({ ...layer, paint: { ...layer.paint, ...PAINT[layer.id] } })),
  } as unknown as StyleSpecification;
}

/**
 * The walk-time bubble on a stop's map: solid blue with white words and a white ring, as Google
 * Maps labels walks, so it stands off both the light and the dark map (see map-style.test).
 */
export const WALK_BUBBLE = "#1A73E8";
