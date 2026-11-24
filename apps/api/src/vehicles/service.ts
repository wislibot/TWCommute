import type { BBox, Vehicle } from "@twc/contracts";
import { lineCode, routeLabel, routeNameEn, stationEn } from "../lib/ids";
import type { IngestClient } from "../lib/ingest-client";
import { mapMode } from "../plan/map";
import { type BusFix, type BusProgress, busProgress, busTrack, DEFAULT_PACE, NOT_IN_SERVICE_M } from "./bus";
import { busLabels, timesBusVehicle } from "./eta-bus";
import type { Knot } from "./line";
import {
  arrivalAt,
  type BoardRow,
  boardRange,
  type RailTimetable,
  type RailTrip,
  railProgress,
  roughPosition,
} from "./rail";
import type { Shape, ShapeCache } from "./shapes";
import { standingAtStops } from "./stops-at";

/** The OTP feed id of TDX's national GTFS (stop `tw:TRA_1210`, route `tw:HSZ016002_1`). */
const FEED = "tw";
/** Buses only on a map zoomed in this far (degrees across); trains on any map. */
export const MAX_BUS_SPAN = 0.25;
/** How far ahead a train's track goes; the app asks again well before it runs out. */
const RAIL_AHEAD_S = 120;
/** How near a stop a standing train or bus counts as at it (a platform is long; a bus pulls in). */
const RAIL_AT_STOP_M = 30;
const BUS_AT_STOP_M = 25;
const RAIL_STEP_S = 4;

export interface IngestBus {
  plate: string;
  subRouteUid: string;
  direction: number;
  fixes: BusFix[];
}

export interface VehicleDeps {
  ingest: Pick<IngestClient, "vehicles">;
  shapes: ShapeCache;
  rail: RailTimetable;
  now?: () => Date;
}

const iso = (epochS: number) => new Date(epochS * 1000).toISOString();
const inBox = (b: BBox, [lon, lat]: [number, number], m = 0) =>
  lat >= b.minLat - m && lat <= b.maxLat + m && lon >= b.minLon - m && lon <= b.maxLon + m;

/** The stop a vehicle `along` meters into its shape comes to next. */
function nextStop(shape: Shape, along: number) {
  return shape.stops.find((s) => s.along > along + 15);
}

/**
 * A bus on the map, on the first of `shapes` its GPS fits: its own route, then the way back (some
 * buses report the wrong direction). One that fits neither but is near its route stands where its
 * GPS put it; one far from it is not running it (going back to the depot) and is left off.
 */
export function busVehicle(bus: IngestBus, shapes: ReadonlyArray<Shape | null>, locale: string): Vehicle | null {
  const last = bus.fixes.at(-1);
  if (!last) return null;
  let shape: Shape | null = null;
  let progress: BusProgress | null = null;
  for (const s of shapes) {
    progress = s ? busProgress(s.line, bus.fixes, DEFAULT_PACE) : null;
    if (progress) {
      shape = s;
      break;
    }
  }
  if (!progress) {
    shape = shapes[0] ?? null;
    if (!shape || shape.line.project([last.lon, last.lat]).off > NOT_IN_SERVICE_M) return null;
  }
  const en = locale !== "zh-TW";
  // Off its route or with no shape: where its GPS put it, standing still.
  const track: Knot[] =
    shape && progress
      ? busTrack(shape.line, progress, DEFAULT_PACE)
      : [[last.lon, last.lat, Math.round(last.time / 100) / 10]];
  const next = shape && progress ? nextStop(shape, progress.along) : undefined;
  // Standing (no pace) by one of its stops; a bus on the move passes them.
  const atStops =
    shape && progress && progress.pace === 0
      ? standingAtStops(
          [[progress.time, progress.along]],
          shape.stops,
          BUS_AT_STOP_M,
          progress.time + DEFAULT_PACE.horizonS,
        )
      : [];
  return {
    id: `bus:${bus.plate}`,
    mode: "BUS",
    ...(shape ? busLabels(shape, shapeNameEn(shape)) : { routeId: `${FEED}:${bus.subRouteUid}_${bus.direction}` }),
    plate: bus.plate,
    live: true,
    seenAt: new Date(last.time).toISOString(),
    bearing: Math.round(shape && progress ? shape.line.bearingAt(progress.along) : (last.bearing ?? 0)),
    track,
    ...(atStops.length ? { atStops } : {}),
    ...(next ? { next: { stopId: next.stopId, name: en && next.nameEn ? next.nameEn : next.name } } : {}),
  };
}

export const shapeNameEn = (shape: Shape) => routeNameEn({ shortName: shape.shortName, longName: shape.longName });

/** THSR route ids carry the train number: `tw:THSR_0842_1`. */
const thsrTrainNo = (routeId: string) => /THSR_0*(\d+)_/.exec(routeId)?.[1];

export function railVehicle(
  trip: RailTrip,
  shape: Shape,
  now: number,
  board: { row?: BoardRow; ageS: number },
  locale: string,
): Vehicle | null {
  const delay = board.row ? board.row.DelayTime * 60 : 0;
  const range = board.row ? boardRange(trip, board.row, board.ageS) : null;
  if (shape.stops.length !== trip.stopIds.length) return null;
  const alongOf = (s: number) => {
    const k = Math.min(Math.floor(s), shape.stops.length - 1);
    const a = shape.stops[k]?.along ?? 0;
    const b = shape.stops[Math.min(k + 1, shape.stops.length - 1)]?.along ?? a;
    return a + (b - a) * (s - k);
  };
  const knots: Array<[number, number]> = [];
  let along = -1;
  for (let t = now; t <= now + RAIL_AHEAD_S; t += RAIL_STEP_S) {
    // Never backwards: the board can hold a train, but not send it back.
    along = Math.max(along, alongOf(railProgress(trip, t, delay, range)));
    knots.push([t, along]);
  }
  // Standing still for the whole window: one knot.
  const moving = (knots.at(-1)?.[1] ?? 0) - (knots[0]?.[1] ?? 0) > 1;
  const track = shape.line.track(moving ? knots : knots.slice(0, 1));
  const atStops = standingAtStops(moving ? knots : knots.slice(0, 1), shape.stops, RAIL_AT_STOP_M, now + RAIL_AHEAD_S);
  const s = railProgress(trip, now, delay, range);
  const k = Number.isInteger(s) ? s + 1 : Math.ceil(s);
  const nextId = trip.stopIds[k];
  const nextName = shape.stops[k];
  const en = locale !== "zh-TW";
  const label = routeLabel(trip.routeId, trip.shortName, trip.headsign, { longName: trip.longName });
  const thsr = thsrTrainNo(trip.routeId);
  const lastId = trip.stopIds.at(-1);
  const headsign = thsr ? shape.stops.at(-1)?.name : label.headsign;
  const headsignEn = (lastId && stationEn(lastId)) ?? label.headsignEn;
  const live = Boolean(board.row);
  return {
    id: `rail:${trip.tripId}`,
    mode: mapMode(trip.mode ?? "RAIL"),
    routeId: trip.routeId,
    ...(thsr
      ? { name: thsr }
      : lineCode(trip.routeId)
        ? { name: lineCode(trip.routeId) }
        : label.shortName
          ? { name: label.shortName }
          : {}),
    ...(label.trainClass ? { trainClass: label.trainClass } : {}),
    ...(headsign ? { headsign } : {}),
    ...(headsignEn ? { headsignEn } : {}),
    ...(trip.color ? { color: trip.color } : {}),
    ...(trip.textColor ? { textColor: trip.textColor } : {}),
    live,
    seenAt: iso(live ? now - board.ageS : now),
    ...(board.row ? { delaySeconds: delay } : {}),
    bearing: Math.round(shape.line.bearingAt(alongOf(s))),
    track,
    ...(atStops.length ? { atStops } : {}),
    ...(nextId && nextName
      ? {
          next: {
            stopId: nextId,
            name: (en && (stationEn(nextId) ?? nextName.nameEn)) || nextName.name,
            at: arrivalAt(trip, k, delay),
          },
        }
      : {}),
  };
}

/** Every bus and train on a map of `b`, each with a track the app moves it along. */
export async function vehiclesIn(
  b: BBox,
  locale: string,
  deps: VehicleDeps,
): Promise<{ vehicles: Vehicle[]; pending?: boolean }> {
  const nowMs = (deps.now?.() ?? new Date()).getTime();
  const now = nowMs / 1000;
  const [live, running] = await Promise.all([deps.ingest.vehicles(b), deps.rail.running(now)]);
  const showBuses = b.maxLat - b.minLat <= MAX_BUS_SPAN && b.maxLon - b.minLon <= MAX_BUS_SPAN;

  const buses = showBuses
    ? await Promise.all(
        live.buses.map(async (bus) => {
          const route = (d: number) => deps.shapes.route(`${FEED}:${bus.subRouteUid}_${d}`);
          return busVehicle(bus, await Promise.all([route(bus.direction), route(1 - bus.direction)]), locale);
        }),
      )
    : [];

  // Cities without GPS: buses from their predicted arrivals.
  const timed = showBuses
    ? await Promise.all(
        (live.busTimes ?? []).map(async (bus) => {
          const shape = await deps.shapes.route(`${FEED}:${bus.subRouteUid}_${bus.direction}`);
          return shape ? timesBusVehicle(bus, shape, nowMs, locale, shapeNameEn(shape)) : null;
        }),
      )
    : [];

  const boardAge = live.traAt ? Math.max(0, (nowMs - live.traAt) / 1000) : Number.POSITIVE_INFINITY;
  const board = new Map(live.tra.map((r) => [r.TrainNo, r]));
  const trains = await Promise.all(
    running.map(async (trip) => {
      const trainNo = /TRA_([0-9A-Za-z]+)_/.exec(trip.routeId)?.[1];
      const row = trainNo && boardAge < 600 ? board.get(trainNo) : undefined;
      const delay = row ? row.DelayTime * 60 : 0;
      const s = railProgress(trip, now, delay, row ? boardRange(trip, row, boardAge) : null);
      // A train past its last stop is done; the rough place picks the trains near the map.
      if (s >= trip.stopIds.length - 1 || !inBox(b, roughPosition(trip, s), 0.03)) return null;
      const shape = await deps.shapes.pattern(trip.pattern);
      return shape ? railVehicle(trip, shape, now, { ...(row ? { row } : {}), ageS: boardAge }, locale) : null;
    }),
  );

  const vehicles = [...buses, ...timed, ...trains].filter(
    (v): v is Vehicle => v?.track.some(([lon, lat]) => inBox(b, [lon, lat], 0.01)) ?? false,
  );
  return { vehicles, ...(live.pending ? { pending: true } : {}) };
}
