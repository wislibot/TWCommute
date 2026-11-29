import type { RouteHeadway, RouteStop, RouteVehicle, RouteView } from "@twc/contracts";
import { feedId, localId, routeLabel, routeNameEn, stationEn, tdxRouteKey } from "../lib/ids";
import type { IngestClient, IngestVehicles } from "../lib/ingest-client";
import type { OtpClient } from "../otp/client";
import { mapMode } from "../plan/map";
import { lookupEtas } from "../stops/service";
import { alongAt, busProgress, DEFAULT_PACE } from "../vehicles/bus";
import { placeFromTimes, timesBusVehicle } from "../vehicles/eta-bus";
import { meters } from "../vehicles/line";
import {
  arrivalAt,
  boardRange,
  type RailTimetable,
  type RailTrip,
  railProgress,
  roughPosition,
  taipeiDate,
} from "../vehicles/rail";
import { busVehicle, railVehicle, shapeNameEn } from "../vehicles/service";
import type { Shape, ShapeCache, ShapeStop } from "../vehicles/shapes";

export interface RouteDeps {
  otp: Pick<OtpClient, "query">;
  ingest: Pick<IngestClient, "busEta" | "vehicles" | "headways">;
  shapes: ShapeCache;
  rail: RailTimetable;
  now?: () => Date;
}

/** Where the rider is: the stop they came from, or where they stand. */
export interface RouteRider {
  stopId?: string;
  near?: { lat: number; lon: number };
}

/** The ingest answers boxes up to 1° across; a longer route has its buses looked for near the rider. */
const MAX_BOX = 0.98;
/** TDX stop status: 3 the last bus has gone, 4 not running today. */
const NO_SERVICE = new Set([3, 4]);
/** TDX stop status 1: the next bus has not left yet. */
const NOT_YET = 1;
const NO_VEHICLES: IngestVehicles = { buses: [], tra: [], traAt: null, pending: false };

const TIMES_QUERY = `query($id: String!, $date: String!) {
  stop(id: $id) { stoptimesForServiceDate(date: $date, omitNonPickups: true) {
    pattern { route { gtfsId } } stoptimes { scheduledDeparture } } }
}`;
interface TimesData {
  stop: {
    stoptimesForServiceDate: Array<{
      pattern: { route: { gtfsId: string } } | null;
      stoptimes: Array<{ scheduledDeparture: number | null } | null> | null;
    } | null> | null;
  } | null;
}

/** A stop index from meters along the route: 3.4 is 40% of the way from the fourth stop to the fifth. */
export function stopProgress(stops: readonly Pick<ShapeStop, "along">[], along: number): number {
  const first = stops[0];
  if (!first || along <= first.along) return 0;
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i]?.along ?? 0;
    const b = stops[i + 1]?.along ?? a;
    if (along < b) return b > a ? i + (along - a) / (b - a) : i;
  }
  return stops.length - 1;
}

/** A rider farther than this from every stop of a route is not near it: about half an hour's walk. */
const BOARD_WITHIN_M = 2000;

/**
 * The rider's stop: the one they came from, or the nearest (to board at) to where they stand. None
 * for a rider who is not near the route: someone in Taipei reading a Hsinchu route has no stop on it.
 */
export function riderStop(stops: readonly Pick<ShapeStop, "stopId" | "lat" | "lon">[], rider: RouteRider) {
  if (rider.stopId) {
    const i = stops.findIndex((s) => s.stopId === rider.stopId);
    if (i >= 0) return i;
  }
  const near = rider.near;
  if (!near) return undefined;
  let best: number | undefined;
  let bestM = BOARD_WITHIN_M;
  // Not the last stop: nobody boards where the route ends.
  stops.slice(0, -1).forEach((s, i) => {
    const m = meters([near.lon, near.lat], [s.lon, s.lat]);
    if (m < bestM) [best, bestM] = [i, m];
  });
  return best;
}

/** Frequency bands as clock times: 6:00–9:00 every 10 minutes. */
export function headwayBands(list: ReadonlyArray<{ start: number; end: number; headwaySecs: number }>): RouteHeadway[] {
  const clock = (s: number) => {
    const h = Math.floor(s / 3600) % 24;
    const m = Math.floor((s % 3600) / 60);
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  };
  return list.map((b) => ({ from: clock(b.start), to: clock(b.end), minutes: Math.round(b.headwaySecs / 60) }));
}

/** A box around `pts`, at most `MAX_BOX` across, kept around `focus` when the route is longer. */
function boxAround(pts: ReadonlyArray<readonly [number, number]>, focus?: { lat: number; lon: number }) {
  const lons = pts.map((p) => p[0]);
  const lats = pts.map((p) => p[1]);
  const b = {
    minLon: Math.min(...lons),
    maxLon: Math.max(...lons),
    minLat: Math.min(...lats),
    maxLat: Math.max(...lats),
  };
  const clamp = (lo: number, hi: number, c: number) =>
    hi - lo <= MAX_BOX ? [lo - 0.005, hi + 0.005] : [c - MAX_BOX / 2, c + MAX_BOX / 2];
  const c = focus ?? { lat: (b.minLat + b.maxLat) / 2, lon: (b.minLon + b.maxLon) / 2 };
  const [minLon, maxLon] = clamp(b.minLon, b.maxLon, c.lon) as [number, number];
  const [minLat, maxLat] = clamp(b.minLat, b.maxLat, c.lat) as [number, number];
  return { minLon, maxLon, minLat, maxLat };
}

const round5 = (x: number) => Math.round(x * 1e5) / 1e5;
const shapeOf = (s: Shape) => s.line.pts.map(([lon, lat]) => [round5(lon), round5(lat)] as [number, number]);
const stopOf = (s: ShapeStop): RouteStop => ({
  id: s.stopId,
  name: s.name,
  ...((s.nameEn ?? stationEn(s.stopId)) ? { nameEn: s.nameEn ?? stationEn(s.stopId) } : {}),
  lat: s.lat,
  lon: s.lon,
});

/** Today's departures of `routeId` from a stop, as ISO times in order. */
async function timesAt(stopId: string | undefined, routeId: string, now: number, deps: Pick<RouteDeps, "otp">) {
  if (!stopId) return [];
  const date = taipeiDate(now);
  const data = await deps.otp.query<TimesData>(TIMES_QUERY, { id: stopId, date: date.replaceAll("-", "") });
  // Like tripsForDate, times count from the service date's midnight in Taipei (no daylight saving).
  const midnight = Date.parse(`${date}T00:00:00+08:00`) / 1000;
  return (data.stop?.stoptimesForServiceDate ?? [])
    .filter((p) => p?.pattern?.route.gtfsId === routeId)
    .flatMap((p) => p?.stoptimes ?? [])
    .map((st) => st?.scheduledDeparture)
    .filter((s): s is number => typeof s === "number")
    .sort((a, b) => a - b)
    .map((s) => new Date((midnight + s) * 1000).toISOString());
}

/**
 * A route as the app's route screen shows it: its stops, when the next vehicle reaches each one,
 * the vehicles on it and between which stops, and the day's times at the rider's stop (the first
 * stop's, for a rider who is not near the route). Null when
 * OTP does not know the route. Only data already polled is used: no new TDX requests.
 */
export async function routeView(
  routeId: string,
  rider: RouteRider,
  locale: string,
  deps: RouteDeps,
): Promise<RouteView | null> {
  const now = (deps.now?.() ?? new Date()).getTime() / 1000;
  const shape = await deps.shapes.route(routeId);
  if (!shape) return null;
  const mode = mapMode(shape.mode);
  return mode === "RAIL"
    ? railRoute(routeId, shape, rider, locale, now, deps)
    : busRoute(routeId, shape, rider, locale, now, deps);
}

async function busRoute(
  routeId: string,
  shape: Shape,
  rider: RouteRider,
  locale: string,
  now: number,
  deps: RouteDeps,
): Promise<RouteView> {
  const key = tdxRouteKey(routeId);
  const reverseId = await reverseOf(routeId, shape, deps);
  const you = riderStop(shape.stops, rider);
  const youStop = you !== undefined ? shape.stops[you] : undefined;
  const pts = shapeOf(shape);

  const [reverse, etas, live, times] = await Promise.all([
    reverseId ? deps.shapes.route(reverseId) : null,
    key
      ? lookupEtas(
          shape.stops.map((s) => ({
            stopUid: localId(s.etaStopId ?? s.stopId) ?? s.stopId,
            subRouteUid: key.subRouteUid,
            ...(key.direction !== undefined ? { direction: key.direction } : {}),
          })),
          deps.ingest,
        )
      : [],
    deps.ingest.vehicles(boxAround(pts, youStop)).catch(() => NO_VEHICLES),
    // With no stop of the rider's, the times the route sets off.
    timesAt((youStop ?? shape.stops[0])?.stopId, routeId, now, deps).catch(() => []),
  ]);
  const headways =
    times.length === 0 ? headwayBands(await deps.ingest.headways(localId(routeId) ?? routeId).catch(() => [])) : [];

  const stops = shape.stops.map((s, i): RouteStop => {
    const eta = etas[i];
    const out = stopOf(s);
    if (eta && eta.etaSeconds !== null)
      return { ...out, at: Math.round(Date.parse(eta.asOf) / 1000 + eta.etaSeconds), live: true };
    if (eta && NO_SERVICE.has(eta.stopStatus)) return { ...out, noService: true };
    return eta?.stopStatus === NOT_YET ? { ...out, notYet: true } : out;
  });

  const vehicles: RouteVehicle[] = [];
  for (const bus of live.buses) {
    if (bus.subRouteUid !== key?.subRouteUid) continue;
    const v = busVehicle(bus, [shape, reverse], locale);
    if (!v || v.routeId !== routeId) continue;
    const p = busProgress(shape.line, bus.fixes, DEFAULT_PACE);
    const last = bus.fixes.at(-1);
    const along = p
      ? alongAt(shape.line, p, now, DEFAULT_PACE)
      : last
        ? shape.line.project([last.lon, last.lat]).along
        : 0;
    vehicles.push({ ...v, progress: Math.round(stopProgress(shape.stops, along) * 100) / 100 });
  }
  // Cities without GPS: this route's buses from their predicted arrivals.
  for (const bus of live.busTimes ?? []) {
    if (`tw:${bus.subRouteUid}_${bus.direction}` !== routeId) continue;
    const v = timesBusVehicle(bus, shape, now * 1000, locale, shapeNameEn(shape));
    const here = placeFromTimes(bus, shape, now);
    if (v && here) vehicles.push({ ...v, progress: Math.round(stopProgress(shape.stops, here.along) * 100) / 100 });
  }

  const end = shape.stops.at(-1);
  const nameEn = routeNameEn({ shortName: shape.shortName, longName: shape.longName });
  return {
    route: {
      id: routeId,
      mode: mapMode(shape.mode),
      ...(shape.shortName ? { name: shape.shortName } : {}),
      ...(nameEn ? { nameEn } : {}),
      ...(shape.color ? { color: shape.color } : {}),
      ...(end ? { headsign: end.name, ...(end.nameEn ? { headsignEn: end.nameEn } : {}) } : {}),
    },
    ...(reverse ? { reverseId } : {}),
    shape: pts,
    stops,
    ...(you !== undefined ? { you } : {}),
    vehicles: vehicles.sort((a, b) => a.progress - b.progress),
    times,
    ...(headways.length > 0 ? { headways } : {}),
  };
}

const SAME_NAME_QUERY = "query($name: String!) { routes(name: $name) { gtfsId shortName } }";

/**
 * The route the other way: the same sub-route with the other direction (city buses: HSZ0160_0 and
 * _1), else a route of the same number and operator going the other way (intercity buses give each
 * direction its own sub-route: 5608 is THB560801_0 one way and THB560802_1 back).
 */
async function reverseOf(routeId: string, shape: Shape, deps: Pick<RouteDeps, "otp" | "shapes">) {
  const key = tdxRouteKey(routeId);
  const feed = feedId(routeId);
  if (key?.direction === undefined || !feed) return undefined;
  const back = 1 - key.direction;
  const same = `${feed}:${key.subRouteUid}_${back}`;
  if (await deps.shapes.route(same)) return same;
  if (!shape.shortName) return undefined;
  const operator = /^[A-Z]+/.exec(key.subRouteUid)?.[0];
  const data = await deps.otp
    .query<{ routes: Array<{ gtfsId: string; shortName: string | null }> | null }>(SAME_NAME_QUERY, {
      name: shape.shortName,
    })
    .catch(() => ({ routes: null }));
  return (data.routes ?? []).find((r) => {
    const k = tdxRouteKey(r.gtfsId);
    return (
      r.shortName === shape.shortName &&
      feedId(r.gtfsId) === feed &&
      k?.direction === back &&
      /^[A-Z]+/.exec(k.subRouteUid)?.[0] === operator
    );
  })?.gtfsId;
}

/** A train (TDX gives each train its own route): its stops with the times it reaches them, and where it is. */
async function railRoute(
  routeId: string,
  routeShape: Shape,
  rider: RouteRider,
  locale: string,
  now: number,
  deps: RouteDeps,
): Promise<RouteView> {
  const trip: RailTrip | undefined = await deps.rail.trip(routeId, now);
  const shape = (trip && (await deps.shapes.pattern(trip.pattern))) || routeShape;
  const you = riderStop(shape.stops, rider);
  const label = routeLabel(routeId, shape.shortName ?? trip?.shortName, trip?.headsign, {
    longName: shape.longName ?? trip?.longName ?? null,
  });
  const thsr = /THSR_0*(\d+)_/.exec(routeId)?.[1];
  const lastId = shape.stops.at(-1)?.stopId;
  const headsign = thsr ? shape.stops.at(-1)?.name : label.headsign;
  const headsignEn = (lastId && stationEn(lastId)) || label.headsignEn;

  let stops = shape.stops.map(stopOf);
  const vehicles: RouteVehicle[] = [];
  if (trip && trip.stopIds.length === shape.stops.length) {
    const start = trip.serviceDay + (trip.dep[0] ?? 0);
    const live =
      now >= start - 600
        ? await deps.ingest.vehicles(box(roughPosition(trip, 0))).catch(() => NO_VEHICLES)
        : NO_VEHICLES;
    const ageS = live.traAt ? Math.max(0, now - live.traAt / 1000) : Number.POSITIVE_INFINITY;
    const trainNo = /TRA_([0-9A-Za-z]+)_/.exec(routeId)?.[1];
    const row = trainNo && ageS < 600 ? live.tra.find((r) => r.TrainNo === trainNo) : undefined;
    const delay = row ? row.DelayTime * 60 : 0;
    stops = stops.map((s, k) => ({ ...s, at: arrivalAt(trip, k, delay), ...(row ? { live: true } : {}) }));
    const s = railProgress(trip, now, delay, row ? boardRange(trip, row, ageS) : null);
    if (now >= start - 60 && s < trip.stopIds.length - 1) {
      const v = railVehicle(trip, shape, now, { ...(row ? { row } : {}), ageS }, locale);
      if (v) vehicles.push({ ...v, progress: Math.round(s * 100) / 100 });
    }
  }
  return {
    route: {
      id: routeId,
      mode: "RAIL",
      ...(thsr ? { name: thsr } : label.shortName ? { name: label.shortName } : {}),
      ...(label.trainClass ? { trainClass: label.trainClass } : {}),
      ...(shape.color ? { color: shape.color } : {}),
      ...(headsign ? { headsign } : {}),
      ...(headsignEn ? { headsignEn } : {}),
    },
    shape: shapeOf(shape),
    stops,
    ...(you !== undefined ? { you } : {}),
    vehicles,
    times: [],
  };
}

/** A small box: the TRA board comes with any box, and a small one wakes no city's buses. */
const box = ([lon, lat]: readonly [number, number]) => ({
  minLon: lon - 0.005,
  maxLon: lon + 0.005,
  minLat: lat - 0.005,
  maxLat: lat + 0.005,
});
