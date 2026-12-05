import { describe, expect, it } from "vitest";
import { placesFirst } from "./search-order";

const r = (kind: string, name: string) => ({ kind, name });

describe("placesFirst", () => {
  it("puts a place before the bus stop named after it, and moves nothing else", () => {
    const got = placesFirst([
      r("stop", "National Palace Museum"),
      r("place", "National Palace Museum Post Office"),
      r("stop", "National Palace Museum (I)"),
      r("place", "National Palace Museum"),
      r("place", "Zhishan Garden"),
    ]);
    expect(got.map((x) => `${x.kind} ${x.name}`)).toEqual([
      "place National Palace Museum",
      "stop National Palace Museum",
      "place National Palace Museum Post Office",
      "stop National Palace Museum (I)",
      "place Zhishan Garden",
    ]);
  });
  it("leaves a station, and a place that already leads, where they are", () => {
    const list = [
      r("station", "Ximen"),
      r("place", "Ximen"),
      r("place", "Longshan Temple"),
      r("stop", "Longshan Temple"),
    ];
    expect(placesFirst(list)).toEqual(list);
  });
});
