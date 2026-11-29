import type { RouteView } from "@twc/contracts";

/**
 * The two moments of a wait the rider must not miss (docs/design/feedback, idea 2): the vehicle is
 * one stop away, and it is here. Pure, so they can be tested without a phone.
 */
export type WaitMoment = "approach" | "arrive";

/** The vehicle being waited for: the nearest one still before the rider's stop on the route. */
export function awaited(route: Pick<RouteView, "vehicles" | "you"> | undefined): {
  /** Stops still to come before the rider's, as a fraction: 0.4 is 40% of the last gap left. */
  away: number;
  plate?: string;
  live: boolean;
} | null {
  if (!route || route.you === undefined) return null;
  let best: { away: number; plate?: string; live: boolean } | null = null;
  for (const v of route.vehicles) {
    const away = route.you - v.progress;
    // A little past the stop still counts: it is at the stop, doors open.
    if (away < -0.05) continue;
    if (!best || away < best.away) best = { away: Math.max(0, away), plate: v.plate, live: v.live };
  }
  return best;
}

/**
 * Which moment has come. From the live vehicle when there is one: one stop away once it has left the
 * stop before the rider's; "here" when it is almost at the stop, early enough on a bus to wave it
 * down (Taipei's buses stop for riders who wave). Without a vehicle, from the departure time.
 */
export function waitMoment(input: { now: number; departAt?: number; away?: number; bus: boolean }): WaitMoment | null {
  const { now, departAt, away, bus } = input;
  if (away !== undefined) {
    if (away <= (bus ? 0.35 : 0.1)) return "arrive";
    if (away <= 1) return "approach";
    return null;
  }
  if (departAt === undefined) return null;
  const left = (departAt - now) / 1000;
  if (left <= (bus ? 60 : 30)) return "arrive";
  if (left <= (bus ? 150 : 120)) return "approach";
  return null;
}

/**
 * The cue to play for this moment, given those already played in this wait: each fires once, and
 * a rider who reaches the stop as the bus pulls in gets "here" without "one stop away" first.
 */
export function nextWaitCue(moment: WaitMoment | null, played: ReadonlySet<WaitMoment>): WaitMoment | null {
  if (!moment || played.has(moment) || played.has("arrive")) return null;
  return moment;
}
