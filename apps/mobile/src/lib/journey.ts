import polyline from "@mapbox/polyline";
import type { Itinerary, Leg, LegStop } from "@twc/contracts";
import { snap, type WalkPath, walkPath } from "./walk";

/**
 * Following a planned trip leg by leg, from the phone's GPS: walk to the stop, wait for the
 * vehicle, ride while counting stops down, get off, and walk on. Pure, so it can be tested on
 * recorded or made-up traces; the journey screen and the notification only show what it says.
 */

/** Where the rider is in a leg. Walks (and bike rides) are "walk"; a transit leg is "wait", then "ride". */
export type Stage = "walk" | "wait" | "ride" | "arrived";

export interface Fix {
  lat: number;
  lon: number;
  /** Meters, the fix's own radius. */
  accuracy?: number;
  /** Meters per second, when the phone knows it. */
  speed?: number | null;
  /** Epoch ms. */
  time: number;
}

export interface JourneyState {
  leg: number;
  stage: Stage;
  /** Meters along the current leg's line. */
  along: number;
  /** When the last usable fix came (or the journey started), epoch ms. */
  fixAt: number;
  /** The last fix, to tell speed when the phone does not. */
  prev?: { lat: number; lon: number; time: number };
  /** Alerts already given in this leg, so each fires once. */
  soon: boolean;
  now: boolean;
  missed: boolean;
}

export type JourneyEvent =
  | { type: "board"; leg: number }
  | { type: "getOffSoon"; leg: number }
  | { type: "getOffNow"; leg: number }
  | { type: "alight"; leg: number }
  | { type: "legDone"; leg: number }
  | { type: "missed"; leg: number }
  | { type: "arrived" };

/** Close enough to the end of a walk (or the boarding stop) to be there. */
export const REACH_METERS = 30;
/** Moved this far down the line, fast, from the boarding stop: on board. */
const BOARD_AHEAD_METERS = 60;
/** Faster than a brisk walk: in a vehicle. */
const VEHICLE_SPEED = 3.5;
/** Slower than this at the last stop: off the vehicle. */
const STOPPED_SPEED = 2;
/** A ride fix this far off the line is not trusted (GPS in a tunnel, between tall buildings). */
const RIDE_OFF_METERS = 80;
/** No usable fix for this long (underground): follow the timetable instead. */
export const GPS_LOST_MS = 45_000;
/** Still at the stop this long after the vehicle left: it was missed. */
const MISSED_AFTER_MS = 4 * 60_000;
/** Warn before the last stop this far out, for long rides between stops (rail). */
const SOON_METERS = 700;
/** "Get off now": this close to the last stop. */
const NOW_METERS = 250;

export const isTransit = (leg: Leg) => leg.mode !== "WALK" && leg.mode !== "BICYCLE";
export const legStart = (leg: Leg) => Date.parse(leg.start.estimated ?? leg.start.scheduled);
export const legEnd = (leg: Leg) => Date.parse(leg.end.estimated ?? leg.end.scheduled);

export interface PreparedLeg {
  leg: Leg;
  path: WalkPath;
  /** Transit legs: meters along `path` of each stop in `leg.stops`. */
  stopAt: number[];
  /** Meters of the whole trip before this leg. */
  offset: number;
}

/** Each leg's line measured once, with its stops placed on it. */
export function prepare(it: Itinerary): PreparedLeg[] {
  let offset = 0;
  return it.legs.map((leg) => {
    const points =
      leg.geometry ??
      polyline.encode(
        [
          [leg.from.lat, leg.from.lon],
          [leg.to.lat, leg.to.lon],
        ],
        5,
      );
    const path = walkPath({ points, steps: [], distance: leg.distanceMeters, duration: leg.durationSeconds });
    let from = 0;
    const stopAt = (leg.stops ?? []).map((s) => {
      from = snap(path, s, from).along;
      return from;
    });
    const p = { leg, path, stopAt, offset };
    offset += path.distance;
    return p;
  });
}

export function startJourney(legs: PreparedLeg[], now: number): JourneyState {
  return enter(legs, 0, now);
}

function enter(legs: PreparedLeg[], leg: number, fixAt: number, prev?: JourneyState["prev"]): JourneyState {
  const next = legs[leg];
  return {
    leg,
    ...(prev ? { prev } : {}),
    stage: !next ? "arrived" : isTransit(next.leg) ? "wait" : "walk",
    along: 0,
    fixAt,
    soon: false,
    now: false,
    missed: false,
  };
}

function meters(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const m = 111_320;
  const x = (b.lon - a.lon) * m * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot(x, (b.lat - a.lat) * m);
}

/** Where a ride is by the timetable: between the stop times, else between the leg's ends. */
function scheduledAlong(p: PreparedLeg, now: number): number {
  const stops = p.leg.stops ?? [];
  const times = stops.map((s) => (s.time ? Date.parse(s.time) : Number.NaN));
  if (stops.length >= 2 && times.every((t) => !Number.isNaN(t))) {
    if (now <= (times[0] as number)) return 0;
    for (let i = 1; i < times.length; i++) {
      const t0 = times[i - 1] as number;
      const t1 = times[i] as number;
      if (now <= t1) {
        const f = t1 > t0 ? (now - t0) / (t1 - t0) : 1;
        const a0 = p.stopAt[i - 1] as number;
        return a0 + f * ((p.stopAt[i] as number) - a0);
      }
    }
    return p.path.distance;
  }
  const s = legStart(p.leg);
  const e = legEnd(p.leg);
  return e > s ? Math.max(0, Math.min(1, (now - s) / (e - s))) * p.path.distance : 0;
}

/** Ride alerts by position: one stop before the last (or 700 m out), and as it comes up. */
function rideAlerts(p: PreparedLeg, s: JourneyState, events: JourneyEvent[]): JourneyState {
  const last = p.stopAt.at(-1) ?? p.path.distance;
  const beforeLast = p.stopAt.length >= 3 ? (p.stopAt.at(-2) as number) : 0;
  const left = last - s.along;
  let next = s;
  if (!s.soon && (s.along >= beforeLast - REACH_METERS || left <= SOON_METERS)) {
    events.push({ type: "getOffSoon", leg: s.leg });
    next = { ...next, soon: true };
  }
  if (!s.now && left <= NOW_METERS) {
    events.push({ type: "getOffNow", leg: s.leg });
    next = { ...next, now: true, soon: true };
  }
  return next;
}

/**
 * One step of the journey: a new fix (or none, as time passes underground) moves the rider on.
 * Never moves back a leg; `skip` is the rider's own way out when it gets things wrong.
 */
export function advance(
  legs: PreparedLeg[],
  state: JourneyState,
  fix: Fix | null,
  now: number,
  /** Live departure of the vehicle being waited for, epoch ms, when the app knows better than the plan. */
  departAt?: number,
): { state: JourneyState; events: JourneyEvent[] } {
  const events: JourneyEvent[] = [];
  let s = state;
  if (fix && fix.speed == null && s.prev && fix.time > s.prev.time) {
    fix = { ...fix, speed: meters(s.prev, fix) / ((fix.time - s.prev.time) / 1000) };
  }
  // A few passes, so one fix can finish a walk and board in the same step (GPS came back on the train).
  for (let pass = 0; pass < 4 && s.stage !== "arrived"; pass++) {
    const before = s;
    s = step(legs, s, fix, now, events, s.leg === state.leg ? departAt : undefined);
    if (s === before) break;
  }
  if (fix && (fix.accuracy ?? 0) <= 100) s = { ...s, prev: { lat: fix.lat, lon: fix.lon, time: fix.time } };
  return { state: s, events };
}

function step(
  legs: PreparedLeg[],
  s: JourneyState,
  fix: Fix | null,
  now: number,
  events: JourneyEvent[],
  departAt?: number,
) {
  const p = legs[s.leg];
  if (!p) return s.stage === "arrived" ? s : { ...s, stage: "arrived" as const };
  const usable = fix && (fix.accuracy ?? 0) <= 100 ? fix : null;
  const lost = !usable && now - s.fixAt > GPS_LOST_MS;
  const done = (): JourneyState => {
    events.push({ type: "legDone", leg: s.leg });
    const n = enter(legs, s.leg + 1, s.fixAt, s.prev);
    if (n.stage === "arrived") events.push({ type: "arrived" });
    return n;
  };

  if (s.stage === "walk") {
    if (usable) {
      const { along } = snap(p.path, usable, s.along);
      const reach = Math.max(REACH_METERS, Math.min(usable.accuracy ?? 0, 50));
      const at = { ...s, along: Math.max(s.along, along), fixAt: usable.time };
      if (meters(usable, p.leg.to) <= reach) return done();
      // Already riding the next leg (the walk's end was missed, e.g. GPS came back on board).
      const n = legs[s.leg + 1];
      if (n && isTransit(n.leg) && onBoard(n, usable, 0)) return done();
      return at;
    }
    // Underground with no fix: the walk is over when the timetable says the next leg starts.
    const n = legs[s.leg + 1];
    if (lost && n && now >= legStart(n.leg)) return done();
    if (lost && !n && now >= legEnd(p.leg)) return done();
    return s;
  }

  if (s.stage === "wait") {
    const dep = departAt ?? legStart(p.leg);
    if (usable && onBoard(p, usable, 0)) {
      events.push({ type: "board", leg: s.leg });
      return { ...s, stage: "ride" as const, along: snap(p.path, usable, 0).along, fixAt: usable.time };
    }
    if (lost && now >= dep + 60_000) {
      events.push({ type: "board", leg: s.leg });
      return { ...s, stage: "ride" as const, along: scheduledAlong(p, now) };
    }
    const at = usable ? { ...s, fixAt: usable.time } : s;
    const nearStop = usable && meters(usable, p.leg.from) <= 150;
    if (!at.missed && nearStop && now > dep + MISSED_AFTER_MS) {
      events.push({ type: "missed", leg: s.leg });
      return { ...at, missed: true };
    }
    return at;
  }

  // Riding.
  const last = p.stopAt.at(-1) ?? p.path.distance;
  let r = s;
  if (usable) {
    const m = snap(p.path, usable, s.along);
    if (m.off <= Math.max(RIDE_OFF_METERS, usable.accuracy ?? 0)) r = { ...s, along: Math.max(s.along, m.along) };
    r = { ...r, fixAt: usable.time };
    r = rideAlerts(p, r, events);
    // Off: at the last stop and slow, or walked away from the line after it.
    const speed = usable.speed ?? 0;
    const atEnd = last - r.along <= 80 || meters(usable, p.leg.to) <= 60;
    if (atEnd && (speed < STOPPED_SPEED || m.off > RIDE_OFF_METERS)) {
      events.push({ type: "alight", leg: s.leg });
      return done();
    }
    return r;
  }
  if (lost) {
    r = { ...s, along: Math.max(s.along, scheduledAlong(p, now)) };
    r = rideAlerts(p, r, events);
    if (now >= legEnd(p.leg) + 60_000) {
      events.push({ type: "alight", leg: s.leg });
      return done();
    }
  }
  return r;
}

/** Moving down this leg's line, past the boarding stop, at vehicle speed. */
function onBoard(p: PreparedLeg, fix: Fix, from: number): boolean {
  const m = snap(p.path, fix, from);
  const start = p.stopAt[0] ?? 0;
  const fast = (fix.speed ?? 0) >= VEHICLE_SPEED;
  return fast && m.off <= 50 && m.along - start >= BOARD_AHEAD_METERS;
}

/** The rider's own "next step", for when GPS gets it wrong. */
export function skip(legs: PreparedLeg[], s: JourneyState): JourneyState {
  if (s.stage === "wait") return { ...s, stage: "ride", along: 0 };
  return enter(legs, s.leg + 1, s.fixAt, s.prev);
}

/** What is left of a ride: stops to go, the next one, and the one to get off at. */
export function rideLeft(p: PreparedLeg, along: number): { stops: number; next?: LegStop; last?: LegStop } {
  const stops = p.leg.stops ?? [];
  const i = p.stopAt.findIndex((a) => a > along + REACH_METERS);
  return { stops: i < 0 ? 0 : stops.length - i, next: i < 0 ? undefined : stops[i], last: stops.at(-1) };
}

/** Share of the whole trip behind the rider, 0–1, by distance. */
export function tripDone(legs: PreparedLeg[], s: JourneyState): number {
  const total = legs.reduce((n, p) => n + p.path.distance, 0);
  if (s.stage === "arrived" || total <= 0) return 1;
  const p = legs[s.leg];
  return p ? Math.min(1, (p.offset + Math.min(s.along, p.path.distance)) / total) : 1;
}
