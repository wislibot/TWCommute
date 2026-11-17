import type { BBox } from "@twc/contracts";
import { cityFromUid } from "@twc/fares";
import { routeUidFilter } from "@twc/tdx";
import { parseCsv } from "./csv";
import { editRecords } from "./csv-bytes";
import { buildTraIndex, emptyTraIndex, readTraStopPatterns, type TraIndex } from "./tra-index";
import { basename, readGtfsBytes, readGtfsFiles } from "./zip";

/** Where a stop comes on a variant's trips: the lowest and highest stop_sequence seen. */
export interface StopPosition {
  first: number;
  last: number;
}

/**
 * Bus sub-routes stopping at each stop, as `<SubRouteUID>|<Direction>` → position, keyed by
 * StopUID, from the GTFS (TDX layout: stop_id = StopUID, route_id = `<SubRouteUID>_<Direction>`).
 * Lets a Taipei ETA row, which names only its route, be matched to the one variant that serves its
 * stop, and tells whether a variant reaches the rider's stop after the boarding stop.
 */
export type BusStopRoutes = Map<string, Map<string, StopPosition>>;

function addPosition(out: BusStopRoutes, stop: string, key: string, first: number, last: number): void {
  let variants = out.get(stop);
  if (!variants) {
    variants = new Map();
    out.set(stop, variants);
  }
  const seen = variants.get(key);
  if (!seen) variants.set(key, { first, last });
  else {
    seen.first = Math.min(seen.first, first);
    seen.last = Math.max(seen.last, last);
  }
}

/** A stretch of the day a route runs every `headwaySecs` (frequencies.txt; times are seconds after midnight). */
export interface Headway {
  start: number;
  end: number;
  headwaySecs: number;
}

/** Headways per GTFS route_id, for routes that run every few minutes rather than to a timetable. */
export type RouteHeadways = Map<string, Headway[]>;

export interface GtfsIndexes {
  tra: TraIndex;
  busStopRoutes: BusStopRoutes;
  headways: RouteHeadways;
  /** The area each city's bus stops cover (city from the stop id, `HSZ303809` → Hsinchu). */
  cityExtents: Map<string, BBox>;
}

/** Grow each city's area to hold every stop of `stopsTxt` that belongs to a city. */
export function addCityExtents(out: Map<string, BBox>, stopsTxt: string): void {
  for (const r of parseCsv(stopsTxt)) {
    const city = cityFromUid(r.stop_id);
    const lat = Number(r.stop_lat);
    const lon = Number(r.stop_lon);
    if (!city || !(lat > 20 && lon > 115)) continue;
    const e = out.get(city);
    out.set(
      city,
      e
        ? {
            minLat: Math.min(e.minLat, lat),
            minLon: Math.min(e.minLon, lon),
            maxLat: Math.max(e.maxLat, lat),
            maxLon: Math.max(e.maxLon, lon),
          }
        : { minLat: lat, minLon: lon, maxLat: lat, maxLon: lon },
    );
  }
}

const clock = (hms: string | undefined) => {
  const [h, m, sec] = (hms ?? "").split(":").map(Number);
  return (h ?? Number.NaN) * 3600 + (m ?? 0) * 60 + (sec ?? 0);
};

/**
 * Each route's headways, merged across its trips (a route often lists the same band on every
 * service day's trip), in time order.
 */
export function buildHeadways(files: { trips?: string; frequencies?: string }): RouteHeadways {
  const out: RouteHeadways = new Map();
  if (!files.frequencies) return out;
  const routeOf = new Map<string, string>();
  for (const t of parseCsv(files.trips ?? "")) if (t.trip_id && t.route_id) routeOf.set(t.trip_id, t.route_id);
  for (const f of parseCsv(files.frequencies)) {
    const route = routeOf.get(f.trip_id ?? "");
    const h = { start: clock(f.start_time), end: clock(f.end_time), headwaySecs: Number(f.headway_secs) };
    if (!route || !Number.isFinite(h.start) || !Number.isFinite(h.end) || !(h.headwaySecs > 0)) continue;
    const list = out.get(route) ?? [];
    if (!list.some((x) => x.start === h.start && x.end === h.end && x.headwaySecs === h.headwaySecs)) list.push(h);
    out.set(route, list);
  }
  for (const list of out.values()) list.sort((a, b) => a.start - b.start);
  return out;
}

/** GTFS route types for buses: basic 3, extended 700-799 (bus) and 200-299 (coach). */
const isBusRouteType = (type: string | undefined) => {
  const n = Number(type);
  return n === 3 || (n >= 700 && n < 800) || (n >= 200 && n < 300);
};

export function buildBusStopRoutes(files: { routes?: string; trips?: string }, stopTimes: Uint8Array): BusStopRoutes {
  const busRoutes = new Map<string, string>();
  for (const r of parseCsv(files.routes ?? "")) {
    const m = /^(.+)_(\d+)$/.exec(r.route_id ?? "");
    if (m && isBusRouteType(r.route_type)) busRoutes.set(r.route_id ?? "", `${m[1]}|${m[2]}`);
  }
  const keyByTrip = new Map<string, string>();
  for (const t of parseCsv(files.trips ?? "")) {
    const key = busRoutes.get(t.route_id ?? "");
    if (key && t.trip_id) keyByTrip.set(t.trip_id, key);
  }
  const out: BusStopRoutes = new Map();
  if (keyByTrip.size === 0) return out;
  editRecords(stopTimes, ["trip_id", "stop_id", "stop_sequence"], (v) => {
    const key = keyByTrip.get(v.trip_id ?? "");
    const seq = Number(v.stop_sequence);
    if (!key || !v.stop_id || !Number.isFinite(seq)) return undefined;
    addPosition(out, v.stop_id, key, seq, seq);
    return undefined;
  });
  return out;
}

/** An intercity (公路客運) sub-route key: its RouteUID (THB5608) plus 2 characters, then `|<Direction>`. */
const INTERCITY_SUB_ROUTE = /^(THB[A-Z0-9]+)[A-Z0-9]{2}\|/;

/**
 * Longest `$filter` query parameter (as the TDX client encodes it) to send: about 61 routes. TDX
 * answered that many correctly (a 2,019-character URL, Oct 2026); with more, poll the whole feed.
 */
export const MAX_ROUTE_FILTER_CHARS = 1_800;

/**
 * Intercity RouteUIDs serving the stops in the index (sub-route THB560801 → route THB5608), sorted,
 * to poll ETAs for only those routes. Null when the `$filter` would make the request URL too long.
 */
export function intercityRouteUids(busStopRoutes: BusStopRoutes): string[] | null {
  const routes = new Set<string>();
  for (const variants of busStopRoutes.values()) {
    for (const key of variants.keys()) {
      const m = INTERCITY_SUB_ROUTE.exec(key);
      if (m?.[1]) routes.add(m[1]);
    }
  }
  const sorted = [...routes].sort();
  const encoded = new URLSearchParams({ $filter: routeUidFilter(sorted) }).toString();
  return encoded.length > MAX_ROUTE_FILTER_CHARS ? null : sorted;
}

/**
 * Read a TDX GTFS zip once and build what ingest looks up at runtime: the TRA index (from the inner
 * feed with the most TRA trains, with its stop patterns) and which bus sub-routes serve each stop.
 */
export function loadGtfsIndexes(zip: Uint8Array): GtfsIndexes {
  const files = readGtfsFiles(zip, ["agency.txt", "routes.txt", "trips.txt", "stops.txt", "frequencies.txt"]);
  const feeds = new Map<string, Record<string, string>>();
  for (const [path, text] of files) {
    const dir = path.slice(0, path.length - basename(path).length);
    const feed = feeds.get(dir) ?? {};
    feed[basename(path).replace(".txt", "")] = text;
    feeds.set(dir, feed);
  }
  const stopTimes = readGtfsBytes(zip, ["stop_times.txt"]);

  let tra = emptyTraIndex();
  let traDir = "";
  const busStopRoutes: BusStopRoutes = new Map();
  const headways: RouteHeadways = new Map();
  const cityExtents = new Map<string, BBox>();
  for (const [dir, feed] of feeds) {
    if (feed.stops) addCityExtents(cityExtents, feed.stops);
    for (const [route, list] of buildHeadways(feed)) headways.set(route, list);
    const idx = buildTraIndex(feed);
    if (idx.tripIdsByTrainNo.size > tra.tripIdsByTrainNo.size) {
      tra = idx;
      traDir = dir;
    }
    const bytes = stopTimes.get(`${dir}stop_times.txt`);
    if (!bytes) continue;
    for (const [stop, variants] of buildBusStopRoutes(feed, bytes)) {
      for (const [key, pos] of variants) addPosition(busStopRoutes, stop, key, pos.first, pos.last);
    }
  }
  const traStopTimes = stopTimes.get(`${traDir}stop_times.txt`);
  if (tra.tripIdsByTrainNo.size > 0 && traStopTimes) {
    tra.stopsByTripId = readTraStopPatterns(traStopTimes, new Set([...tra.tripIdsByTrainNo.values()].flat()));
  }
  return { tra, busStopRoutes, headways, cityExtents };
}

/** The TRA index of a TDX GTFS zip. */
export function buildTraIndexFromZip(zip: Uint8Array): TraIndex {
  return loadGtfsIndexes(zip).tra;
}
