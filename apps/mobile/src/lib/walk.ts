import type { WalkRoute, WalkStep } from "@twc/contracts";
import { decodeLine } from "./geo";

type LngLat = [number, number];
interface Point {
  lat: number;
  lon: number;
}

/** Off the path by more than this (or the fix's own accuracy, if worse) means the rider took another way. */
export const OFF_ROUTE_METERS = 35;
/** This close to the end, or to the last meters of the path, the rider has arrived. */
export const ARRIVED_METERS = 20;
/** Buzz this far before a turn, so the rider can look up from the phone and take it. */
export const TURN_WARNING_METERS = 25;

/** Meters east and north of `origin`: flat is exact enough over a walk of a few kilometres. */
function project(p: Point, origin: Point): { x: number; y: number } {
  const m = 111_320;
  return { x: (p.lon - origin.lon) * m * Math.cos((origin.lat * Math.PI) / 180), y: (p.lat - origin.lat) * m };
}

/** A walk ready to follow: the path, how far along it each point and each step's turn is. */
export interface WalkPath {
  line: LngLat[];
  /** Meters from the start to each point of `line`. */
  along: number[];
  steps: (WalkStep & { at: number })[];
  distance: number;
  /** Meters per second, from OTP's own estimate, so remaining time matches the first one shown. */
  speed: number;
}

export function walkPath(route: WalkRoute): WalkPath {
  const line = decodeLine(route.points);
  const along = [0];
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1] as LngLat;
    const b = line[i] as LngLat;
    const d = project({ lon: b[0], lat: b[1] }, { lon: a[0], lat: a[1] });
    along.push((along[i - 1] as number) + Math.hypot(d.x, d.y));
  }
  const distance = along.at(-1) ?? 0;
  const path: WalkPath = {
    line,
    along,
    steps: [],
    distance,
    speed: route.duration > 0 ? route.distance / route.duration : 1.2,
  };
  let from = 0;
  // Steps come in order, so each is looked for after the one before it (a path can pass a corner twice).
  path.steps = route.steps.map((s) => {
    const at = snap(path, s, from).along;
    from = at;
    return { ...s, at };
  });
  return path;
}

/** Where on the path a point is: meters along it and meters off it. Prefers points after `from`. */
export function snap(path: WalkPath, p: Point, from = 0): { along: number; off: number } {
  let best = { along: 0, off: Number.POSITIVE_INFINITY, score: Number.POSITIVE_INFINITY };
  for (let i = 1; i < path.line.length; i++) {
    const a = path.line[i - 1] as LngLat;
    const b = path.line[i] as LngLat;
    const origin = { lon: a[0], lat: a[1] };
    const end = project({ lon: b[0], lat: b[1] }, origin);
    const q = project(p, origin);
    const len2 = end.x * end.x + end.y * end.y;
    const t = len2 > 0 ? Math.max(0, Math.min(1, (q.x * end.x + q.y * end.y) / len2)) : 0;
    const off = Math.hypot(q.x - t * end.x, q.y - t * end.y);
    const along = (path.along[i - 1] as number) + t * Math.sqrt(len2);
    // Going back over walked ground counts against a match, so a fix near a corner passed twice
    // keeps the rider where they are, not where they were.
    const score = off + (along < from - OFF_ROUTE_METERS ? 1000 : 0);
    if (score < best.score) best = { along, off, score };
  }
  return { along: best.along, off: best.off };
}

export interface WalkProgress {
  /** Meters along the path. */
  along: number;
  /** Meters off it. */
  off: number;
  offRoute: boolean;
  arrived: boolean;
  /** The step being walked now. */
  current: number;
  /** The next turn, and meters to it; null once only the destination is left. */
  next: { index: number; meters: number } | null;
  remainingMeters: number;
  remainingSeconds: number;
}

/**
 * Where the rider is on the walk. `from` is how far along they were at the last fix, so the
 * position only moves backwards when they really walk back; `accuracy` is the fix's radius.
 */
export function progress(path: WalkPath, p: Point, from = 0, accuracy = 0): WalkProgress {
  const { along, off } = snap(path, p, from);
  const remainingMeters = Math.max(0, path.distance - along);
  const end = path.line.at(-1);
  const d = end ? project(p, { lon: end[0], lat: end[1] }) : null;
  const toEnd = d ? Math.hypot(d.x, d.y) : Number.POSITIVE_INFINITY;
  const arrived = toEnd <= ARRIVED_METERS || (remainingMeters <= ARRIVED_METERS && off <= OFF_ROUTE_METERS);
  let current = 0;
  for (let i = 0; i < path.steps.length; i++) if ((path.steps[i]?.at ?? 0) <= along + 5) current = i;
  const nextStep = path.steps[current + 1];
  return {
    along,
    off,
    offRoute: !arrived && off > Math.max(OFF_ROUTE_METERS, accuracy),
    arrived,
    current,
    next: nextStep ? { index: current + 1, meters: Math.max(0, nextStep.at - along) } : null,
    remainingMeters,
    remainingSeconds: remainingMeters / path.speed,
  };
}

/** The walk still ahead, from the rider's point on the path to the end, for drawing. */
export function aheadLine(path: WalkPath, along: number): LngLat[] {
  const i = path.along.findIndex((a) => a > along);
  if (i <= 0) return i === 0 ? path.line : (path.line.slice(-1) as LngLat[]);
  const a = path.line[i - 1] as LngLat;
  const b = path.line[i] as LngLat;
  const t = (along - (path.along[i - 1] as number)) / ((path.along[i] as number) - (path.along[i - 1] as number) || 1);
  return [[a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], ...path.line.slice(i)];
}
