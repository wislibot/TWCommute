import type { Vehicle } from "@twc/contracts";
import { HSR_TINT, legColor, vehicleKind } from "@/lib/modes";

type Knot = Vehicle["track"][number];

/** Degrees from north, a to b. */
function bearing(a: Knot, b: Knot): number {
  const rad = Math.PI / 180;
  const x = (b[0] - a[0]) * Math.cos(((a[1] + b[1]) / 2) * rad);
  return (Math.atan2(x, b[1] - a[1]) / rad + 360) % 360;
}

/**
 * Where a vehicle is at `t` (epoch s) on its track, and which way it faces. Before the track it
 * waits at its start, after it at its end: the server's next answer moves it on.
 */
export function positionAt(v: Vehicle, t: number): { lon: number; lat: number; bearing: number } {
  const track = v.track;
  const first = track[0] as Knot;
  const last = track.at(-1) as Knot;
  if (track.length === 1 || t <= first[2]) return { lon: first[0], lat: first[1], bearing: v.bearing ?? 0 };
  if (t >= last[2]) {
    const prev = track.at(-2) as Knot;
    return { lon: last[0], lat: last[1], bearing: bearing(prev, last) };
  }
  let i = 0;
  while (i < track.length - 2 && (track[i + 1] as Knot)[2] <= t) i++;
  const a = track[i] as Knot;
  const b = track[i + 1] as Knot;
  const f = b[2] > a[2] ? (t - a[2]) / (b[2] - a[2]) : 0;
  const moved = a[0] !== b[0] || a[1] !== b[1];
  return {
    lon: a[0] + (b[0] - a[0]) * f,
    lat: a[1] + (b[1] - a[1]) * f,
    bearing: moved ? bearing(a, b) : (v.bearing ?? 0),
  };
}

/** The route number the map shows on a vehicle: its English name outside Chinese. */
export function vehicleName(v: Vehicle, english: boolean): string {
  return (english && v.nameEn) || v.name || "";
}

/** Standing at one of its stops at `t` (epoch seconds), as the server planned its track. */
export const atStopAt = (v: Pick<Vehicle, "atStops">, t: number) =>
  v.atStops?.some(([from, to]) => t >= from && t <= to) ?? false;

/** The vehicles as map points at `t`, coloured by their line. */
export function vehiclesGeoJson(
  vehicles: readonly Vehicle[],
  t: number,
  dark: boolean,
  english: boolean,
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: "FeatureCollection",
    features: vehicles.map((v) => {
      const p = positionAt(v, t);
      const kind = vehicleKind(v.mode, v.routeId);
      return {
        type: "Feature",
        id: v.id,
        properties: {
          // HSR trains are white with THSR's orange line, whatever colour the route has.
          color: kind === "hsr" ? HSR_TINT : legColor(v.mode, v.color, dark),
          bearing: p.bearing,
          name: vehicleName(v, english),
          live: v.live,
          atStop: atStopAt(v, t),
          // Which sprite: a bus, a metro train, a TRA train or the HSR.
          kind,
        },
        geometry: { type: "Point", coordinates: [p.lon, p.lat] },
      };
    }),
  };
}

/** Seconds since the vehicle was last seen, for "seen 20 s ago". */
export const seenAgo = (v: Vehicle, nowMs: number) => Math.max(0, Math.round((nowMs - Date.parse(v.seenAt)) / 1000));
