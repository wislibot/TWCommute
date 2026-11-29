import { gunzipSync } from "node:zlib";
import type { OtpClient } from "../otp/client";
import { Line, type LngLat } from "./line";
import { type Shape, toShape } from "./shapes";

/**
 * Bus lines and stops that Taipei's 公共運輸處 publishes for free for Taipei and New Taipei
 * (政府資料開放授權條款, attribution required; see docs/FREE_FEEDS.md), with both directions of every
 * route. TDX's GTFS has only one direction for many of these routes (615 is TPE104710_0 alone). A bus
 * going the other way then had no line: the map hid it or drew it backwards, ~40% of buses in
 * map-replay on 2026-11-26.
 */
export const CITY_SHAPE_FEEDS = {
  TPE: "https://tcgbusfs.blob.core.windows.net/blobbus",
  NWT: "https://tcgbusfs.blob.core.windows.net/ntpcbus",
} as const;
type Code = keyof typeof CITY_SHAPE_FEEDS;

/** `tw:TPE104710_1`: city code, sub-route (GetRoute's pathAttributeId, the GPS feed's RouteID), direction. */
const ROUTE_ID = /^tw:(TPE|NWT)(\d+)_([01])$/;
/** Farther than this from the line, a stop is not on it (another variant's stop). */
const STOP_OFF_M = 60;
const DAY_MS = 24 * 3600_000;
const RETRY_MS = 3600_000;

type Id = number | string;
interface RouteRow {
  Id: Id;
  nameZh: string;
  pathAttributeId: Id;
  pathAttributeName?: string;
}
interface ShapeRow {
  RouteID: Id;
  SubRouteID: Id;
  GoBack: Id;
  wkt: string;
}
interface StopRow {
  Id: Id;
  routeId: Id;
  nameZh: string;
  nameEn?: string;
  seqNo: Id;
  longitude: Id;
  latitude: Id;
  goBack: Id;
  stopLocationId?: Id;
}
interface CityStop {
  id: string;
  name: string;
  nameEn?: string;
  seq: number;
  lon: number;
  lat: number;
  pole: string;
}

/** One city's files, indexed: sub-routes by id, lines by `route|sub-route|direction`, stops by `route|direction`. */
export interface CityFeed {
  routes: Map<string, { routeId: string; name: string; subName?: string }>;
  lines: Map<string, string>;
  stops: Map<string, CityStop[]>;
  /** City stop ids at each pole (GetStop's stopLocationId): each route and direction has its own. */
  poles: Map<string, string[]>;
  /** The GTFS's stop ids, when known: a city stop missing from it is shown as one at its pole. */
  known?: ReadonlySet<string>;
}

const rowsOf = <T>(gz: Uint8Array): T[] => {
  const data = JSON.parse(gunzipSync(gz).toString("utf8")) as T[] | { BusInfo?: T[] };
  return Array.isArray(data) ? data : (data.BusInfo ?? []);
};

export function parseCityFeed(routesGz: Uint8Array, linesGz: Uint8Array, stopsGz: Uint8Array): CityFeed {
  const routes = new Map(
    rowsOf<RouteRow>(routesGz).map((r) => [
      String(r.pathAttributeId),
      { routeId: String(r.Id), name: r.nameZh, ...(r.pathAttributeName ? { subName: r.pathAttributeName } : {}) },
    ]),
  );
  const lines = new Map(rowsOf<ShapeRow>(linesGz).map((s) => [`${s.RouteID}|${s.SubRouteID}|${s.GoBack}`, s.wkt]));
  const stops = new Map<string, CityStop[]>();
  const poles = new Map<string, string[]>();
  for (const s of rowsOf<StopRow>(stopsGz)) {
    const pole = String(s.stopLocationId ?? `stop${s.Id}`);
    poles.set(pole, [...(poles.get(pole) ?? []), String(s.Id)]);
    const key = `${s.routeId}|${s.goBack}`;
    const list = stops.get(key) ?? [];
    list.push({
      id: String(s.Id),
      name: s.nameZh,
      ...(s.nameEn ? { nameEn: s.nameEn } : {}),
      seq: Number(s.seqNo),
      lon: Number(s.longitude),
      lat: Number(s.latitude),
      pole,
    });
    stops.set(key, list);
  }
  for (const list of stops.values()) list.sort((a, b) => a.seq - b.seq);
  return { routes, lines, stops, poles };
}

/** `LINESTRING (lon lat, …)`, or a MULTILINESTRING's parts joined end to end. */
function wktPoints(wkt: string): LngLat[] {
  return wkt
    .replace(/^[A-Z]+\s*/, "")
    .replace(/[()]/g, "")
    .split(",")
    .map((p) => p.trim().split(/\s+/).map(Number) as LngLat)
    .filter(([lon, lat]) => Number.isFinite(lon) && Number.isFinite(lat));
}

/** A sub-route's shape in one direction from the city's files; its own variant's line when it has one. */
export function cityShape(feed: CityFeed, code: string, routeId: string): Shape | null {
  const m = ROUTE_ID.exec(routeId);
  if (!m || m[1] !== code) return null;
  const [, , sub, dir] = m;
  const route = feed.routes.get(sub as string);
  if (!route) return null;
  const wkt = feed.lines.get(`${route.routeId}|${sub}|${dir}`) ?? feed.lines.get(`${route.routeId}|-1|${dir}`);
  const pts = wkt ? wktPoints(wkt) : [];
  if (pts.length < 2) return null;
  const line = new Line(pts);
  const stops = (feed.stops.get(`${route.routeId}|${dir}`) ?? []).filter(
    (s) => line.project([s.lon, s.lat]).off <= STOP_OFF_M,
  );
  const ownId = (s: CityStop) => `tw:${code}${s.id}`;
  // The GTFS has no stops for the direction it lacks; another route's stop at the same pole has a board.
  const shownId = (s: CityStop) => {
    const { known } = feed;
    if (!known || known.has(ownId(s))) return ownId(s);
    return (
      feed.poles
        .get(s.pole)
        ?.map((id) => `tw:${code}${id}`)
        .find((id) => known.has(id)) ?? ownId(s)
    );
  };
  const shape = toShape(
    {
      gtfsId: routeId,
      shortName: route.name,
      longName: route.subName ?? route.name,
      color: null,
      textColor: null,
      mode: "BUS",
    },
    {
      code: routeId,
      headsign: null,
      geometry: pts.map(([lon, lat]) => ({ lon, lat })),
      stops: stops.map((s) => ({
        gtfsId: shownId(s),
        name: s.name,
        nameEn: s.nameEn ?? null,
        lat: s.lat,
        lon: s.lon,
      })),
    },
  );
  // Bus ETAs are kept under the city's own stop ids.
  shape?.stops.forEach((st, i) => {
    const own = stops[i] ? ownId(stops[i]) : st.stopId;
    if (st.stopId !== own) st.etaStopId = own;
  });
  return shape;
}

/** Both cities' files, fetched when first needed and again daily; a failed refresh keeps the last ones. */
export class CityShapes {
  private loaded = new Map<Code, { at: number; feed: CityFeed | null }>();
  private pending = new Map<Code, Promise<CityFeed | null>>();

  constructor(
    /** Asked for the GTFS's stop ids, so city stops show as stops the app can open. */
    private readonly otp?: Pick<OtpClient, "query">,
    private readonly fetchFn: typeof fetch = fetch,
    private readonly now: () => number = Date.now,
  ) {}

  async shape(routeId: string): Promise<Shape | null> {
    const code = ROUTE_ID.exec(routeId)?.[1] as Code | undefined;
    if (!code) return null;
    const feed = await this.feed(code);
    return feed ? cityShape(feed, code, routeId) : null;
  }

  private feed(code: Code): Promise<CityFeed | null> {
    const hit = this.loaded.get(code);
    const now = this.now();
    if (hit && now - hit.at < DAY_MS) return Promise.resolve(hit.feed);
    let next = this.pending.get(code);
    if (!next) {
      next = this.load(code)
        .catch(() => null)
        .then((feed) => {
          this.pending.delete(code);
          // Asked again in an hour when the files could not be read.
          this.loaded.set(code, { at: feed ? now : now - DAY_MS + RETRY_MS, feed: feed ?? hit?.feed ?? null });
          return feed ?? hit?.feed ?? null;
        });
      this.pending.set(code, next);
    }
    return hit?.feed ? Promise.resolve(hit.feed) : next;
  }

  private async load(code: Code): Promise<CityFeed> {
    const get = async (name: string) => {
      const res = await this.fetchFn(`${CITY_SHAPE_FEEDS[code]}/${name}.gz`, { signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
      return new Uint8Array(await res.arrayBuffer());
    };
    const [routes, lines, stops, known] = await Promise.all([
      get("GetRoute"),
      get("GetBusShape"),
      get("GetStop"),
      this.otp
        ?.query<{ stops: Array<{ gtfsId: string }> | null }>("{ stops { gtfsId } }", {})
        .then((d) => new Set((d.stops ?? []).map((s) => s.gtfsId).filter((id) => id.startsWith(`tw:${code}`))))
        .catch(() => undefined),
    ]);
    return { ...parseCityFeed(routes, lines, stops), ...(known ? { known } : {}) };
  }
}
