import type { Vehicle } from "@twc/contracts";
import type { Shape } from "./shapes";
import { standingAtStops } from "./stops-at";

/** A bus by its predicted arrivals, as ingest keeps them (from the ETA rows that name it). */
export interface IngestBusTimes {
  plate: string;
  subRouteUid: string;
  direction: number;
  /** When the poll was made (epoch ms). */
  polledAt: number;
  /** Epoch ms it is due at each stop. */
  stops: Array<{ stopUid: string; at: number }>;
}

/** m/s for a city bus between stops, when its times give no pace; and the most a pace may be. */
const DEFAULT_PACE = 6;
const MAX_PACE = 15;
/**
 * How late a bus not yet past the first stop after its terminal can be for it when polled. The
 * operator keeps saying "due now" until it leaves, so a bus far later than that is still at the
 * terminal; one a little late is on its way; in between, it is standing at that first stop. Picked
 * on a week of Hsinchu bus times against GPS (Nov 15–18, times-judge-cli.ts) and checked on the
 * days after (Nov 19–22): waiting buses a median 226 m off at poll ages 0–240 s, mean 588 m,
 * against 510 m and 906 m when every bus over 30 s late was put at the terminal.
 */
const ON_ITS_WAY_LATE_S = 90;
const AT_TERMINAL_LATE_S = 240;
/** How far ahead a track goes; the app asks again well before it runs out. */
const AHEAD_S = 120;
const STEP_S = 4;

export interface TimesPlace {
  /** Meters along the shape. */
  along: number;
  waiting: boolean;
}

/** `[epoch s, meters along, stop index]` for each stop the bus is timed to, in route order. */
function timedStops(bus: IngestBusTimes, shape: Shape): Array<[number, number, number]> {
  const index = new Map(shape.stops.map((s, i) => [s.stopId, i]));
  const byStop = new Map<number, [number, number, number]>();
  for (const s of bus.stops) {
    const k = index.get(`tw:${s.stopUid}`) ?? index.get(s.stopUid);
    const stop = k === undefined ? undefined : shape.stops[k];
    if (k !== undefined && stop) byStop.set(k, [s.at / 1000, stop.along, k]);
  }
  return [...byStop.values()].sort((a, b) => a[1] - b[1]);
}

/**
 * Where a bus is at `t` (epoch s) from its predicted arrivals: between the two stops whose times
 * bracket `t`; before its first one, that far back at the pace its times imply (never behind the
 * stop before it); after its last one, there. Null when none of its stops are on the shape.
 */
export function placeFromTimes(bus: IngestBusTimes, shape: Shape, t: number): TimesPlace | null {
  const pts = timedStops(bus, shape);
  const first = pts[0];
  if (!first) return null;
  const [t0, a0, k0] = first;
  const start = shape.stops[0]?.along ?? 0;
  const late = bus.polledAt / 1000 - t0;
  if (k0 <= 1 && late > AT_TERMINAL_LATE_S) return { along: start, waiting: true };
  if (k0 <= 1 && late > ON_ITS_WAY_LATE_S) return { along: a0, waiting: true };
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ta, aa] = pts[i] as [number, number, number];
    const [tb, ab] = pts[i + 1] as [number, number, number];
    if (t >= ta && t <= tb) return { along: tb > ta ? aa + ((t - ta) / (tb - ta)) * (ab - aa) : aa, waiting: false };
  }
  if (t < t0) {
    const second = pts[1];
    const pace = second && second[0] > t0 ? Math.min(MAX_PACE, (second[1] - a0) / (second[0] - t0)) : DEFAULT_PACE;
    const floor = shape.stops[Math.max(0, k0 - 1)]?.along ?? start;
    return { along: Math.max(a0 - (t0 - t) * pace, floor), waiting: false };
  }
  return { along: (pts.at(-1) as [number, number, number])[1], waiting: false };
}

/** The labels a bus on this shape carries (route number, colours, where it goes). */
export function busLabels(shape: Shape, nameEn: string | undefined) {
  const end = shape.stops.at(-1);
  return {
    routeId: shape.routeId,
    ...(shape.shortName ? { name: shape.shortName } : {}),
    ...(nameEn ? { nameEn } : {}),
    ...(shape.color ? { color: shape.color } : {}),
    ...(shape.textColor ? { textColor: shape.textColor } : {}),
    ...(end ? { headsign: end.name, ...(end.nameEn ? { headsignEn: end.nameEn } : {}) } : {}),
  };
}

/** A bus on the map from its predicted arrivals, with a track for the next two minutes. */
export function timesBusVehicle(
  bus: IngestBusTimes,
  shape: Shape,
  nowMs: number,
  locale: string,
  nameEn: string | undefined,
): Vehicle | null {
  const now = nowMs / 1000;
  const here = placeFromTimes(bus, shape, now);
  if (!here) return null;
  const knots: Array<[number, number]> = [[now, here.along]];
  if (!here.waiting) {
    let along = here.along;
    for (let t = now + STEP_S; t <= now + AHEAD_S; t += STEP_S) {
      along = Math.max(along, placeFromTimes(bus, shape, t)?.along ?? along);
      knots.push([t, along]);
    }
  }
  const moving = (knots.at(-1)?.[1] ?? 0) - here.along > 1;
  const atStops = standingAtStops(moving ? knots : knots.slice(0, 1), shape.stops, 20, now + AHEAD_S);
  const next = shape.stops.find((s) => s.along > here.along + 15);
  const nextAt = next && bus.stops.find((s) => `tw:${s.stopUid}` === next.stopId || s.stopUid === next.stopId)?.at;
  const en = locale !== "zh-TW";
  return {
    id: `bus:${bus.plate}`,
    mode: "BUS",
    ...busLabels(shape, nameEn),
    plate: bus.plate,
    live: true,
    fromTimes: true,
    ...(here.waiting ? { waiting: true } : {}),
    seenAt: new Date(bus.polledAt).toISOString(),
    bearing: Math.round(shape.line.bearingAt(here.along)),
    track: shape.line.track(moving ? knots : knots.slice(0, 1)),
    ...(atStops.length ? { atStops } : {}),
    ...(next
      ? {
          next: {
            stopId: next.stopId,
            name: en && next.nameEn ? next.nameEn : next.name,
            ...(nextAt && !here.waiting ? { at: Math.round(nextAt / 1000) } : {}),
          },
        }
      : {}),
  };
}
