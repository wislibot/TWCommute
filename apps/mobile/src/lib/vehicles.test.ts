import type { Vehicle } from "@twc/contracts";
import { describe, expect, it } from "vitest";
import { atStopAt, positionAt } from "./vehicles";

const bus: Vehicle = {
  id: "bus:A",
  mode: "BUS",
  routeId: "tw:R_0",
  live: true,
  seenAt: "2026-11-14T10:00:00Z",
  bearing: 45,
  // East 100 s, then north.
  track: [
    [121, 24.8, 1000],
    [121.01, 24.8, 1100],
    [121.01, 24.81, 1200],
  ],
};

describe("atStopAt", () => {
  it("is true only inside the spans the server gave", () => {
    const v = { atStops: [[100, 140]] as Array<[number, number]> };
    expect([99, 100, 120, 140, 141].map((t) => atStopAt(v, t))).toEqual([false, true, true, true, false]);
    expect(atStopAt({}, 120)).toBe(false);
  });
});

describe("positionAt", () => {
  it("moves along the track and faces the way it goes", () => {
    const p = positionAt(bus, 1050);
    expect(p.lon).toBeCloseTo(121.005);
    expect(p.lat).toBeCloseTo(24.8);
    expect(p.bearing).toBeCloseTo(90, 0);
    expect(positionAt(bus, 1150).bearing).toBeCloseTo(0, 0);
  });

  it("waits at the ends of its track", () => {
    expect(positionAt(bus, 900)).toEqual({ lon: 121, lat: 24.8, bearing: 45 });
    const end = positionAt(bus, 9999);
    expect([end.lon, end.lat]).toEqual([121.01, 24.81]);
    expect(end.bearing).toBeCloseTo(0, 0);
  });
});
