import type { RouteStop, RouteView } from "@twc/contracts";

/** What a stop's row says on the right: minutes to the next bus, a train's clock time, or why there is none. */
export type StopWhen =
  | { kind: "arriving" }
  | { kind: "minutes"; minutes: number }
  | { kind: "time"; at: number; passed: boolean }
  | { kind: "none" }
  | { kind: "notYet" }
  | { kind: "unknown" };

/**
 * A bus stop shows the minutes TDX predicts (from an hour out, the clock time). A train's stops all
 * show their times, the ones it has left greyed.
 */
export function stopWhen(
  stop: RouteStop,
  i: number,
  view: Pick<RouteView, "route" | "vehicles">,
  nowMs: number,
): StopWhen {
  const now = nowMs / 1000;
  if (view.route.mode === "RAIL") {
    if (stop.at === undefined) return { kind: "unknown" };
    const train = view.vehicles[0];
    return { kind: "time", at: stop.at, passed: train ? train.progress > i : stop.at < now };
  }
  if (stop.at !== undefined) {
    // Under a minute away is "arriving", as TDX's own signs say (進站中).
    if (stop.at - now < 60) return { kind: "arriving" };
    const minutes = Math.ceil((stop.at - now) / 60);
    return minutes > 60 ? { kind: "time", at: stop.at, passed: false } : { kind: "minutes", minutes };
  }
  if (stop.noService) return { kind: "none" };
  return stop.notYet ? { kind: "notYet" } : { kind: "unknown" };
}

/** Index of the next of the day's `times` (ISO) at or after now, or -1 when all have gone. */
export function nextTime(times: readonly string[], nowMs: number): number {
  return times.findIndex((t) => Date.parse(t) >= nowMs - 30_000);
}
