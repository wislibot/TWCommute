import polyline from "@mapbox/polyline";
import type { BBox, BikeStation, Itinerary } from "@twc/contracts";
import { legColor } from "./modes";

type LngLat = [number, number];
type Bounds = [west: number, south: number, east: number, north: number];

/** OTP encodes leg shapes as Google polylines (precision 5) in [lat, lon] order. */
export function decodeLine(encoded: string): LngLat[] {
  return polyline.decode(encoded, 5).map(([lat, lon]) => [lon, lat]);
}

export function itineraryGeoJson(it: Itinerary): GeoJSON.FeatureCollection<GeoJSON.LineString> {
  return {
    type: "FeatureCollection",
    features: it.legs.map((leg, i) => ({
      type: "Feature",
      id: i,
      properties: { leg: i, mode: leg.mode, color: legColor(leg.mode, leg.route?.color), dashed: leg.mode === "WALK" },
      geometry: {
        type: "LineString",
        coordinates: leg.geometry
          ? decodeLine(leg.geometry)
          : [
              [leg.from.lon, leg.from.lat],
              [leg.to.lon, leg.to.lat],
            ],
      },
    })),
  };
}

export function boundsOf(points: LngLat[]): Bounds | null {
  if (points.length === 0) return null;
  let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [lon, lat] of points) {
    west = Math.min(west, lon);
    east = Math.max(east, lon);
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  }
  return [west, south, east, north];
}

/** Bike availability bucket drives the station dot color on the map. */
export function bikeLevel(s: Pick<BikeStation, "bikes" | "status">): "none" | "few" | "ok" | "unknown" {
  if (s.status !== "active" || s.bikes === null) return "unknown";
  if (s.bikes === 0) return "none";
  return s.bikes < 3 ? "few" : "ok";
}

/**
 * YouBike is out of service here, e.g. shut down for a typhoon: stations report closed or suspended and
 * none is running. Stations without live data ("unknown") prove nothing either way.
 */
export function bikesOutOfService(stations: Pick<BikeStation, "status">[]): boolean {
  return (
    stations.some((s) => s.status === "closed" || s.status === "suspended") &&
    !stations.some((s) => s.status === "active")
  );
}

/** A stop dot's ring, 18 dp across, plus a little air between two of them. */
export const STOP_DOT_DP = 22;

/**
 * The stops as dots that do not overlap at this zoom. TDX lists a stop once per route and operator,
 * so one pole is often ten records at the same spot; those always become one dot. Poles a street
 * apart share a dot until the map is zoomed in far enough to tell the two sides apart: the closest
 * overlapping pair merges, at its stops' middle, until none overlap.
 */
export function stopDots<T extends { id: string; lat: number; lon: number }>(
  stops: readonly T[],
  zoom: number,
): { ids: string[]; lat: number; lon: number; stops: T[] }[] {
  type Dot = { ids: string[]; lat: number; lon: number; stops: T[] };
  // One pole's records first: they are the closest pairs there are, and most of a city's records.
  const spots = new Map<string, Dot>();
  for (const s of stops) {
    const spot = `${s.lat},${s.lon}`;
    const dot = spots.get(spot);
    if (dot) {
      dot.ids.push(s.id);
      dot.stops.push(s);
    } else spots.set(spot, { ids: [s.id], lat: s.lat, lon: s.lon, stops: [s] });
  }
  const dots: (Dot | undefined)[] = [...spots.values()];
  const near = (a: Dot, b: Dot) => {
    const cos = Math.cos((a.lat * Math.PI) / 180);
    const mpp = (40_075_016 * cos) / (512 * 2 ** zoom);
    const dx = ((a.lon - b.lon) * 111_320 * cos) / mpp;
    const dy = ((a.lat - b.lat) * 110_540) / mpp;
    return Math.hypot(dx, dy) < STOP_DOT_DP;
  };
  // A map's whole view is hundreds of poles, so pairs are looked for only among neighbours: a grid
  // of cells a little wider than two dots can be apart and still overlap.
  const reach = ((STOP_DOT_DP * 40_075_016) / (512 * 2 ** zoom)) * 1.001;
  const cell = (d: Dot, dx = 0, dy = 0) =>
    `${Math.floor((d.lon * 111_320) / reach) + dx},${Math.floor((d.lat * 110_540) / reach) + dy}`;
  const grid = new Map<string, number[]>();
  const put = (i: number, d: Dot) => {
    const at = grid.get(cell(d));
    if (at) at.push(i);
    else grid.set(cell(d), [i]);
  };
  const take = (i: number, d: Dot) => {
    const at = grid.get(cell(d));
    at?.splice(at.indexOf(i), 1);
  };
  // Overlapping pairs [gap, lower index, higher index, and each dot's moves when the pair was found].
  let pairs: [number, number, number, number, number][] = [];
  const moves = dots.map(() => 0);
  /** Notes dot `i`'s overlaps: with every dot around it, or only with those `after` it in the list. */
  const pair = (i: number, after = false) => {
    const a = dots[i] as Dot;
    for (const dx of [-1, 0, 1])
      for (const dy of [-1, 0, 1])
        for (const j of grid.get(cell(a, dx, dy)) ?? []) {
          if (j === i || (after && j < i)) continue;
          const [lo, hi] = i < j ? [i, j] : [j, i];
          const [p, q] = [dots[lo], dots[hi]] as [Dot, Dot];
          if (near(p, q))
            pairs.push([(p.lat - q.lat) ** 2 + (p.lon - q.lon) ** 2, lo, hi, moves[lo] ?? 0, moves[hi] ?? 0]);
        }
  };
  dots.forEach((d, i) => {
    put(i, d as Dot);
  });
  // Each pair once: a dot pairs with those after it.
  dots.forEach((_, i) => {
    pair(i, true);
  });
  for (;;) {
    // Pairs of a dot that has moved or gone since are stale.
    pairs = pairs.filter(([, i, j, mi, mj]) => moves[i] === mi && moves[j] === mj);
    let best: (typeof pairs)[number] | undefined;
    for (const p of pairs)
      if (!best || p[0] < best[0] || (p[0] === best[0] && (p[1] < best[1] || (p[1] === best[1] && p[2] < best[2]))))
        best = p;
    if (!best) return dots.filter((d): d is Dot => !!d);
    const [, i, j] = best;
    const [a, b] = [dots[i], dots[j]] as [Dot, Dot];
    take(i, a);
    take(j, b);
    const n = a.stops.length + b.stops.length;
    a.lat = (a.lat * a.stops.length + b.lat * b.stops.length) / n;
    a.lon = (a.lon * a.stops.length + b.lon * b.stops.length) / n;
    a.ids.push(...b.ids);
    a.stops.push(...b.stops);
    dots[j] = undefined;
    moves[i] = (moves[i] ?? 0) + 1;
    moves[j] = (moves[j] ?? 0) + 1;
    put(i, a);
    pair(i);
  }
}

/** Stops show on a map from this zoom (a few streets across). */
export const MIN_STOP_ZOOM = 14;
/** A server that answers only the nearest stops does so for at most this radius. */
const MAX_STOP_RADIUS = 1500;

/** The widest box of stops the server answers, in degrees a side. */
const MAX_STOP_BOX = 0.1;

/**
 * A map's view grown out to whole cells, eight to a map tile's side at this zoom: a small pan gives
 * the same box, so what was asked for it is reused, and what is just off screen is already there
 * when the map moves.
 */
export function viewCells(box: BBox, zoom: number): BBox {
  const cell = 360 / 2 ** (Math.floor(zoom) + 3);
  const snap = (v: number, round: (n: number) => number) => Math.round(round(v / cell) * cell * 1e6) / 1e6;
  return {
    minLat: snap(box.minLat, Math.floor),
    minLon: snap(box.minLon, Math.floor),
    maxLat: snap(box.maxLat, Math.ceil),
    maxLon: snap(box.maxLon, Math.ceil),
  };
}

/**
 * What to ask so a map of `box` at `zoom` shows its stops, or null when it is too far out for them:
 * the view in whole cells, and the middle of what the rider sees with how far its corner is
 * (`covered` is the share of the map under a sheet, from the bottom). The server lists the stops
 * nearest that middle first, and one that does not know boxes answers only those. No box when it is
 * wider than the server answers (a tilted map sees far): the nearest stops then.
 */
export function stopArea(box: BBox, zoom: number, covered = 0) {
  if (zoom < MIN_STOP_ZOOM) return null;
  const grown = viewCells(box, zoom);
  const lat = Math.round((grown.maxLat - ((grown.maxLat - grown.minLat) * (1 - covered)) / 2) * 1e6) / 1e6;
  const lon = Math.round(((grown.minLon + grown.maxLon) / 2) * 1e6) / 1e6;
  const corner = distanceMeters({ lat, lon }, { lat: grown.maxLat, lon: grown.maxLon });
  const fits = grown.maxLat - grown.minLat <= MAX_STOP_BOX && grown.maxLon - grown.minLon <= MAX_STOP_BOX;
  return {
    lat,
    lon,
    radius: Math.min(MAX_STOP_RADIUS, Math.ceil(corner / 100) * 100),
    box: fits ? grown : undefined,
  };
}

/** Great-circle distance in meters (haversine). */
export function distanceMeters(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

/** A box of about ±1 km around a point. */
export function bboxAround(p: { lat: number; lon: number }, deg = 0.01): BBox {
  return { minLat: p.lat - deg, minLon: p.lon - deg, maxLat: p.lat + deg, maxLon: p.lon + deg };
}

export function bikesGeoJson(stations: BikeStation[]): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: "FeatureCollection",
    features: stations.map((s) => ({
      type: "Feature",
      id: s.id,
      properties: { id: s.id, level: bikeLevel(s), bikes: s.bikes ?? -1, docks: s.docks ?? -1 },
      geometry: { type: "Point", coordinates: [s.lon, s.lat] },
    })),
  };
}

/**
 * Which way into a station: the exit nearest the rider and, when that one has no lift, the nearest
 * that has. Nothing from over 2 km away, where "nearest" says little.
 */
export function nearestExits<E extends { lat: number; lon: number; lift: boolean }>(
  exits: readonly E[],
  here: { lat: number; lon: number },
): { exit: E; meters: number }[] {
  const near = exits.map((exit) => ({ exit, meters: distanceMeters(here, exit) })).sort((a, b) => a.meters - b.meters);
  const [first] = near;
  if (!first || first.meters > 2000) return [];
  const lift = first.exit.lift ? undefined : near.find((x) => x.exit.lift);
  return lift ? [first, lift] : [first];
}
