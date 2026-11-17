import type { Knot, Line, LngLat } from "./line";

/** One GPS fix as ingest keeps it: epoch ms, m/s, degrees. */
export interface BusFix {
  lat: number;
  lon: number;
  time: number;
  speed?: number;
  bearing?: number;
}

/**
 * How fast a bus is taken to keep moving after its last fix:
 * - `hold`: it stays where it was seen;
 * - `gps`: at the speed its GPS last reported;
 * - `history`: at its pace along the route over the last minute or two (stops and lights included);
 * - `blend`: the mean of the two.
 */
export type PaceModel = "hold" | "gps" | "history" | "blend";

export interface PaceOptions {
  model: PaceModel;
  /** Seconds after the last fix to keep moving it; then it waits for the next fix. */
  horizonS: number;
}

/**
 * Chosen by replaying 15 minutes of Hsinchu GPS (replay-cli.ts, 2026-11-14, 751 fixes 40 s apart):
 * blend 60 s put buses a median 45 m from their next fix (p90 180 m), against 93 m (p90 343 m)
 * for holding them where last seen; gps alone 44 m (p90 193 m), history alone 53 m (p90 229 m).
 */
export const DEFAULT_PACE: PaceOptions = { model: "blend", horizonS: 60 };

/** Farther off the route than this, a fix is not on it (a detour, a garage, a wrong route). */
export const MAX_OFF_ROUTE_M = 80;
/** Farther than this from its route, a bus is not running it (going back to the depot). */
export const NOT_IN_SERVICE_M = 300;
/** History older than this says little about the pace now. */
const HISTORY_S = 150;
/** Faster than any bus in town; a larger number is a GPS jump. */
const MAX_PACE = 22;

export interface BusProgress {
  /** Meters along the route at the last fix, and when (epoch s). */
  along: number;
  time: number;
  /** Meters a second it is taken to keep moving. */
  pace: number;
}

/**
 * Where a bus is on its route at its last fix, and its pace. Fixes are placed on the line in
 * order, each from the last one's place on, so a loop route does not send a bus back to its start.
 * Null when the last fix is off the route.
 */
export function busProgress(line: Line, fixes: readonly BusFix[], opts: PaceOptions): BusProgress | null {
  const last = fixes.at(-1);
  if (!last || line.pts.length < 2) return null;
  const placed: Array<{ along: number; time: number }> = [];
  let from = 0;
  for (const f of fixes) {
    const p = line.project([f.lon, f.lat] as LngLat, from);
    if (p.off > MAX_OFF_ROUTE_M) continue;
    placed.push({ along: p.along, time: f.time / 1000 });
    from = p.along;
  }
  const end = placed.at(-1);
  if (!end || end.time !== last.time / 1000) return null;
  const gps = Math.min(last.speed ?? 0, MAX_PACE);
  const old = placed.find((p) => end.time - p.time <= HISTORY_S && end.time - p.time >= 20);
  const history = old ? Math.min(Math.max(0, (end.along - old.along) / (end.time - old.time)), MAX_PACE) : undefined;
  const pace =
    opts.model === "hold"
      ? 0
      : opts.model === "gps"
        ? gps
        : opts.model === "history"
          ? (history ?? gps)
          : history === undefined
            ? gps
            : (history + gps) / 2;
  return { along: end.along, time: end.time, pace };
}

/** Meters along the route at `t` (epoch s). */
export function alongAt(line: Line, p: BusProgress, t: number, opts: PaceOptions): number {
  const dt = Math.min(Math.max(0, t - p.time), opts.horizonS);
  return Math.min(p.along + p.pace * dt, line.length);
}

/** The bus's track from its last fix to the end of the horizon, along the streets. */
export function busTrack(line: Line, p: BusProgress, opts: PaceOptions): Knot[] {
  const endAlong = alongAt(line, p, p.time + opts.horizonS, opts);
  if (endAlong - p.along < 1) return line.track([[p.time, p.along]]);
  const endTime = p.time + (endAlong - p.along) / p.pace;
  return line.track([
    [p.time, p.along],
    [endTime, endAlong],
  ]);
}
