import type { RouteStop, RouteView } from "@twc/contracts";
import { describe, expect, it } from "vitest";
import { nextTime, stopWhen } from "./route";

const NOW = Date.UTC(2026, 10, 15, 2, 0, 0);
const stop = (x: Partial<RouteStop>): RouteStop => ({ id: "s", name: "站", lat: 0, lon: 0, ...x });
const bus = { route: { id: "r", mode: "BUS" }, vehicles: [] } as Pick<RouteView, "route" | "vehicles">;

describe("route stops", () => {
  it("counts a bus's minutes down, then says it is arriving", () => {
    expect(stopWhen(stop({ at: NOW / 1000 + 250, live: true }), 0, bus, NOW)).toEqual({ kind: "minutes", minutes: 5 });
    expect(stopWhen(stop({ at: NOW / 1000 + 20, live: true }), 0, bus, NOW)).toEqual({ kind: "arriving" });
    expect(stopWhen(stop({ at: NOW / 1000 + 7200 }), 0, bus, NOW)).toMatchObject({ kind: "time", passed: false });
    expect(stopWhen(stop({ noService: true }), 0, bus, NOW)).toEqual({ kind: "none" });
    expect(stopWhen(stop({ notYet: true }), 0, bus, NOW)).toEqual({ kind: "notYet" });
    expect(stopWhen(stop({}), 0, bus, NOW)).toEqual({ kind: "unknown" });
  });

  it("greys a train's stops behind it", () => {
    const train = {
      route: { id: "r", mode: "RAIL" },
      vehicles: [{ progress: 1.5 }],
    } as unknown as Pick<RouteView, "route" | "vehicles">;
    expect(stopWhen(stop({ at: NOW / 1000 - 60 }), 1, train, NOW)).toMatchObject({ kind: "time", passed: true });
    expect(stopWhen(stop({ at: NOW / 1000 + 60 }), 2, train, NOW)).toMatchObject({ kind: "time", passed: false });
  });

  it("finds the next time of the day", () => {
    const times = ["2026-11-15T01:00:00.000Z", "2026-11-15T02:10:00.000Z"];
    expect(nextTime(times, NOW)).toBe(1);
    expect(nextTime(times, NOW + 3 * 3600_000)).toBe(-1);
  });
});
