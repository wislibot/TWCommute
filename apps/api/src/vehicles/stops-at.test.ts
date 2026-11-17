import { describe, expect, it } from "vitest";
import type { ShapeStop } from "./shapes";
import { standingAtStops } from "./stops-at";

const stop = (along: number): ShapeStop => ({ stopId: `s${along}`, name: "", lat: 0, lon: 0, along });
const stops = [stop(0), stop(500), stop(1200)];

describe("standingAtStops", () => {
  it("finds a train's dwell at a station, and not its run between them", () => {
    const knots: Array<[number, number]> = [
      [100, 400],
      [104, 500],
      [108, 500],
      [112, 500],
      [116, 560],
    ];
    expect(standingAtStops(knots, stops, 30, 220)).toEqual([[104, 112]]);
  });

  it("does not count standing still away from a stop (a red light)", () => {
    expect(
      standingAtStops(
        [
          [0, 300],
          [4, 300],
        ],
        stops,
        25,
        60,
      ),
    ).toEqual([]);
  });

  it("holds a vehicle that ends its track at a stop until the track's horizon", () => {
    expect(standingAtStops([[50, 1190]], stops, 25, 170)).toEqual([[50, 170]]);
  });
});
