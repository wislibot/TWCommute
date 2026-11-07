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

/** A labelled map pin's rough size in dp: an icon, then about 22 dp per character (with pinyin). */
const pinSize = (name: string) => ({ w: 44 + [...name].length * 22, h: 46 });

/**
 * The pins that fit at this zoom without overlapping, nearest first; the others stay plain dots.
 * Pins sit above their points, so two collide when their boxes overlap side to side and they are
 * less than a pin's height apart.
 */
export function spreadPins<T extends { lat: number; lon: number; name: string }>(
  pins: readonly T[],
  zoom: number,
): T[] {
  const kept: T[] = [];
  for (const p of pins) {
    const cos = Math.cos((p.lat * Math.PI) / 180);
    // Meters per dp at this zoom (512 px tiles).
    const mpp = (40_075_016 * cos) / (512 * 2 ** zoom);
    const fits = kept.every((k) => {
      const dx = (Math.abs(p.lon - k.lon) * 111_320 * cos) / mpp;
      const dy = (Math.abs(p.lat - k.lat) * 110_540) / mpp;
      return dx > (pinSize(p.name).w + pinSize(k.name).w) / 2 || dy > pinSize(p.name).h;
    });
    if (fits) kept.push(p);
  }
  return kept;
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
