import polyline from "@mapbox/polyline";
import type { WalkRoute } from "@twc/contracts";
import { describe, expect, it } from "vitest";
import { aheadLine, progress, walkPath } from "./walk";

// About 1 m in degrees at Hsinchu's latitude.
const M_LAT = 1 / 111_320;
const M_LON = 1 / (111_320 * Math.cos((24.8 * Math.PI) / 180));
const at = (east: number, north: number) => ({ lat: 24.8 + north * M_LAT, lon: 120.97 + east * M_LON });

function route(points: { lat: number; lon: number }[], steps: WalkRoute["steps"]): WalkRoute {
  return {
    distance: 300,
    duration: 250,
    points: polyline.encode(
      points.map((p) => [p.lat, p.lon]),
      5,
    ),
    steps,
  };
}

// East 200 m along 中華路, then left (north) 100 m to the stop.
const L = walkPath(
  route(
    [at(0, 0), at(200, 0), at(200, 100)],
    [
      { ...at(0, 0), turn: "DEPART", street: "中華路", distance: 200 },
      { ...at(200, 0), turn: "LEFT", street: "東門街", distance: 100 },
    ],
  ),
);

describe("following a walk", () => {
  it("measures the path and finds each turn on it", () => {
    expect(L.distance).toBeCloseTo(300, -1);
    expect(L.steps.map((s) => Math.round(s.at))).toEqual([0, 200]);
  });

  it("counts down to the next turn", () => {
    const p = progress(L, at(150, 3));
    expect(p.current).toBe(0);
    expect(p.next?.index).toBe(1);
    expect(p.next?.meters).toBeCloseTo(50, -1);
    expect(p.offRoute).toBe(false);
  });

  it("moves to the next step once round the corner", () => {
    const p = progress(L, at(201, 40), 200);
    expect(p.current).toBe(1);
    expect(p.next).toBeNull();
    expect(p.remainingMeters).toBeCloseTo(60, -1);
    // OTP's own pace: 300 m in 250 s.
    expect(p.remainingSeconds).toBeCloseTo(50, -1);
  });

  it("notices a wrong way, but not GPS drift", () => {
    expect(progress(L, at(100, 20)).offRoute).toBe(false);
    expect(progress(L, at(100, 60)).offRoute).toBe(true);
    // A fix that is itself only good to 80 m cannot say the rider left the path.
    expect(progress(L, at(100, 60), 0, 80).offRoute).toBe(false);
  });

  it("arrives near the end", () => {
    expect(progress(L, at(200, 92), 180).arrived).toBe(true);
    expect(progress(L, at(200, 60), 180).arrived).toBe(false);
  });

  it("keeps a rider on the way back on the way back", () => {
    // Out 100 m east and back: the same spot is 50 m and 150 m along.
    const out = walkPath(
      route(
        [at(0, 0), at(100, 0), at(0, 0)],
        [
          { ...at(0, 0), turn: "DEPART", distance: 100 },
          { ...at(100, 0), turn: "UTURN_LEFT", distance: 100 },
        ],
      ),
    );
    expect(progress(out, at(50, 1), 0).along).toBeCloseTo(50, -1);
    expect(progress(out, at(50, 1), 140).along).toBeCloseTo(150, -1);
  });

  it("draws only what is left to walk", () => {
    const ahead = aheadLine(L, 100);
    expect(ahead).toHaveLength(3);
    expect(ahead[0]?.[0]).toBeCloseTo(at(100, 0).lon, 6);
  });
});
