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
      properties: { mode: leg.mode, color: legColor(leg.mode, leg.route?.color), dashed: leg.mode === "WALK" },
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
 * apart share a dot until the map is zoomed in far enough to tell the two sides apart.
 */
export function stopDots<T extends { id: string; lat: number; lon: number }>(
  stops: readonly T[],
  zoom: number,
): { ids: string[]; lat: number; lon: number; stops: T[] }[] {
  const dots = stops.map((s) => ({ ids: [s.id], lat: s.lat, lon: s.lon, stops: [s] }));
  const near = (a: (typeof dots)[number], b: (typeof dots)[number]) => {
    const cos = Math.cos((a.lat * Math.PI) / 180);
    const mpp = (40_075_016 * cos) / (512 * 2 ** zoom);
    const dx = ((a.lon - b.lon) * 111_320 * cos) / mpp;
    const dy = ((a.lat - b.lat) * 110_540) / mpp;
    return Math.hypot(dx, dy) < STOP_DOT_DP;
  };
  // Merge the closest overlapping pair until none overlap; a merged dot sits at its stops' middle.
  for (;;) {
    let pair: [number, number] | null = null;
    let best = Infinity;
    for (let i = 0; i < dots.length; i++)
      for (let j = i + 1; j < dots.length; j++) {
        const [a, b] = [dots[i], dots[j]] as [(typeof dots)[number], (typeof dots)[number]];
        const d = (a.lat - b.lat) ** 2 + (a.lon - b.lon) ** 2;
        if (d < best && near(a, b)) [best, pair] = [d, [i, j]];
      }
    if (!pair) return dots;
    const [a, b] = [dots[pair[0]], dots[pair[1]]] as [(typeof dots)[number], (typeof dots)[number]];
    const n = a.stops.length + b.stops.length;
    a.lat = (a.lat * a.stops.length + b.lat * b.stops.length) / n;
    a.lon = (a.lon * a.stops.length + b.lon * b.stops.length) / n;
    a.ids.push(...b.ids);
    a.stops.push(...b.stops);
    dots.splice(pair[1], 1);
  }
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
