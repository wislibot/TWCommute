import { lineColor } from "../lib/ids";
import type { OtpClient } from "../otp/client";
import { Line, type LngLat } from "./line";

export interface ShapeStop {
  stopId: string;
  name: string;
  nameEn?: string;
  lat: number;
  lon: number;
  /** Meters along the line. */
  along: number;
  /** The stop's id in bus ETAs when not `stopId`: a city stop the GTFS lacks, shown as its pole's GTFS stop. */
  etaStopId?: string;
}

/** A route's (or a trip pattern's) shape, its stops on it, and how it is labelled. */
export interface Shape {
  routeId: string;
  mode: string;
  shortName?: string;
  longName?: string;
  color?: string;
  textColor?: string;
  headsign?: string;
  line: Line;
  stops: ShapeStop[];
}

interface OtpPattern {
  code: string;
  headsign: string | null;
  geometry: Array<{ lat: number; lon: number }> | null;
  stops: Array<{ gtfsId: string; name: string; nameEn: string | null; lat: number; lon: number }>;
}
interface OtpRoute {
  gtfsId: string;
  shortName: string | null;
  longName: string | null;
  color: string | null;
  textColor: string | null;
  mode: string | null;
}

const PATTERN_FIELDS = `code headsign geometry { lat lon } stops { gtfsId name nameEn: name(language: "en") lat lon }`;
const ROUTE_FIELDS = "gtfsId shortName longName color textColor mode";
const ROUTE_QUERY = `query($id: String!) { route(id: $id) { ${ROUTE_FIELDS} patterns { ${PATTERN_FIELDS} } } }`;
const STATION_PATTERNS_QUERY = `query($id: String!) { stop(id: $id) { patterns { ${PATTERN_FIELDS} route { ${ROUTE_FIELDS} } } } }`;
/** A shape that is only its stops joined up: no more points than stops (OTP's stand-in for none). */
const straightHops = (p: Pick<OtpPattern, "geometry" | "stops">) => (p.geometry?.length ?? 0) <= p.stops.length + 1;
const PATTERN_QUERY = `query($id: String!) { pattern(id: $id) { ${PATTERN_FIELDS} route { ${ROUTE_FIELDS} } } }`;

export function toShape(route: OtpRoute, pattern: OtpPattern): Shape | null {
  const pts = (pattern.geometry ?? []).map((g) => [g.lon, g.lat] as LngLat);
  if (pts.length < 2) return null;
  const line = new Line(pts);
  const placed = line.placeStops(pattern.stops.map((s) => [s.lon, s.lat] as LngLat));
  const stops = pattern.stops.map((s, i) => {
    const along = placed[i] ?? 0;
    return {
      stopId: s.gtfsId,
      name: s.name,
      ...(s.nameEn && s.nameEn !== s.name ? { nameEn: s.nameEn } : {}),
      lat: s.lat,
      lon: s.lon,
      along,
    };
  });
  return {
    routeId: route.gtfsId,
    mode: route.mode ?? "BUS",
    ...(route.shortName ? { shortName: route.shortName } : {}),
    ...(route.longName ? { longName: route.longName } : {}),
    ...(lineColor(route.gtfsId, route.color, route.shortName)
      ? { color: lineColor(route.gtfsId, route.color, route.shortName) }
      : {}),
    ...(route.textColor ? { textColor: `#${route.textColor}` } : {}),
    ...(pattern.headsign ? { headsign: pattern.headsign } : {}),
    line,
    stops,
  };
}

/** Shapes change only with the timetable; a missing one is asked for again after an hour. */
const TTL_MS = 12 * 3600_000;
const MISS_TTL_MS = 3600_000;
const MAX_ENTRIES = 3000;

/** Route and pattern shapes from OTP, each fetched once and kept. */
export class ShapeCache {
  private entries = new Map<string, { at: number; value: Promise<Shape | null> }>();
  /** Shaped patterns per station, for expresses without a shape (kept with the timetable's day). */
  private stations = new Map<string, Promise<Shape[]>>();

  constructor(
    private readonly otp: Pick<OtpClient, "query">,
    private readonly now: () => number = Date.now,
    /** Where a bus route OTP does not have is looked for next (city files with its other direction). */
    private readonly fallback?: (routeId: string) => Promise<Shape | null>,
  ) {}

  /** A bus route's shape: its pattern with the most stops (TDX gives each variant its own route). */
  route(routeId: string): Promise<Shape | null> {
    return this.get(`r:${routeId}`, async () => {
      const data = await this.otp.query<{ route: (OtpRoute & { patterns: OtpPattern[] }) | null }>(ROUTE_QUERY, {
        id: routeId,
      });
      const r = data.route;
      const best = r?.patterns.reduce<OtpPattern | undefined>(
        (a, p) => (!a || p.stops.length > a.stops.length ? p : a),
        undefined,
      );
      if (r && best) return this.shaped(r, best);
      return this.fallback ? this.fallback(routeId) : null;
    });
  }

  pattern(code: string): Promise<Shape | null> {
    return this.get(`p:${code}`, async () => {
      const data = await this.otp.query<{ pattern: (OtpPattern & { route: OtpRoute }) | null }>(PATTERN_QUERY, {
        id: code,
      });
      const p = data.pattern;
      if (!p) return null;
      return this.shaped(p.route, p);
    });
  }

  /** The pattern's shape, on the rails when it is a train that came without one. */
  private async shaped(route: OtpRoute, p: OtpPattern): Promise<Shape | null> {
    const rail = route.mode !== "BUS" && route.mode !== null;
    return toShape(route, rail && straightHops(p) ? { ...p, geometry: await this.alongRails(p) } : p);
  }

  /**
   * TDX's timetable has no shape for many expresses (自強, 莒光): OTP draws them station to station in
   * straight lines, across town. Each hop is taken instead from a pattern that has a real shape and
   * stops at both stations (a local train), and stays straight only where none does.
   */
  private async alongRails(p: OtpPattern): Promise<Array<{ lat: number; lon: number }>> {
    const out: LngLat[] = [];
    for (let i = 0; i + 1 < p.stops.length; i++) {
      const [a, b] = [p.stops[i], p.stops[i + 1]] as [OtpPattern["stops"][number], OtpPattern["stops"][number]];
      const hop = (await this.hop(a.gtfsId, b.gtfsId)) ?? [
        [a.lon, a.lat],
        [b.lon, b.lat],
      ];
      out.push(...(out.length ? hop.slice(1) : hop));
    }
    return out.map(([lon, lat]) => ({ lat, lon }));
  }

  /** The rails from station `a` to `b`, from a shaped pattern serving both in that order. */
  private async hop(a: string, b: string): Promise<LngLat[] | null> {
    const donors = await this.stationShapes(a);
    for (const d of donors) {
      const i = d.stops.findIndex((s) => s.stopId === a);
      const j = d.stops.findIndex((s, k) => k > i && s.stopId === b);
      const [from, to] = [d.stops[i]?.along, d.stops[j]?.along];
      if (i >= 0 && j > i && from !== undefined && to !== undefined && to > from) return d.line.slice(from, to);
    }
    return null;
  }

  /** The shaped rail patterns through a station, those with the most stops (locals) first. */
  private stationShapes(stationId: string): Promise<Shape[]> {
    let hit = this.stations.get(stationId);
    if (!hit) {
      hit = this.otp
        .query<{ stop: { patterns: Array<OtpPattern & { route: OtpRoute }> } | null }>(STATION_PATTERNS_QUERY, {
          id: stationId,
        })
        .then((d) =>
          (d.stop?.patterns ?? [])
            .filter((p) => !straightHops(p))
            .sort((x, y) => y.stops.length - x.stops.length)
            .slice(0, 4)
            .map((p) => toShape(p.route, p))
            .filter((x): x is Shape => x !== null),
        )
        .catch(() => {
          // Asked again next time: OTP may only have been restarting.
          this.stations.delete(stationId);
          return [];
        });
      this.stations.set(stationId, hit);
    }
    return hit;
  }

  private get(key: string, load: () => Promise<Shape | null>): Promise<Shape | null> {
    const now = this.now();
    const hit = this.entries.get(key);
    if (hit && now - hit.at < TTL_MS) return hit.value;
    if (this.entries.size >= MAX_ENTRIES) this.entries.delete(this.entries.keys().next().value as string);
    const value = load().catch(() => null);
    this.entries.set(key, { at: now, value });
    // A miss (or an error) is kept only for an hour.
    void value.then((v) => {
      if (!v) this.entries.set(key, { at: now - TTL_MS + MISS_TTL_MS, value });
    });
    return value;
  }
}
