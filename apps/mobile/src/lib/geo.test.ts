import { describe, expect, it } from "vitest";
import { bikeLevel, bikesOutOfService, boundsOf, decodeLine, distanceMeters, STOP_DOT_DP, stopDots } from "./geo";
import { legColor, textOn } from "./modes";

describe("geo", () => {
  it("decodes polylines to [lon, lat]", () => {
    expect(decodeLine("_p~iF~ps|U_ulLnnqC")).toEqual([
      [-120.2, 38.5],
      [-120.95, 40.7],
    ]);
  });
  it("computes bounds", () => {
    expect(
      boundsOf([
        [121.5, 25.0],
        [121.6, 25.1],
      ]),
    ).toEqual([121.5, 25.0, 121.6, 25.1]);
    expect(boundsOf([])).toBeNull();
  });
  it("buckets bike availability", () => {
    expect(bikeLevel({ bikes: 0, status: "active" })).toBe("none");
    expect(bikeLevel({ bikes: 2, status: "active" })).toBe("few");
    expect(bikeLevel({ bikes: 9, status: "active" })).toBe("ok");
    expect(bikeLevel({ bikes: 9, status: "suspended" })).toBe("unknown");
  });
  it("measures distances", () => {
    // 新竹 → 竹北 TRA stations: 4.18 km north and 3.83 km east, about 5.7 km apart.
    const d = distanceMeters({ lat: 24.80157, lon: 120.97157 }, { lat: 24.83919, lon: 121.00946 });
    expect(Math.round(d / 100)).toBe(57);
  });
  it("detects YouBike out of service", () => {
    expect(bikesOutOfService([{ status: "closed" }, { status: "suspended" }, { status: "unknown" }])).toBe(true);
    expect(bikesOutOfService([{ status: "closed" }, { status: "active" }])).toBe(false);
    expect(bikesOutOfService([{ status: "unknown" }])).toBe(false);
    expect(bikesOutOfService([])).toBe(false);
  });
});

describe("modes", () => {
  it("prefers valid route colors and picks readable text", () => {
    expect(legColor("SUBWAY", "#E3002C")).toBe("#E3002C");
    expect(legColor("BUS", "bad")).toBe("#0F7B3F");
    expect(legColor("RAIL", undefined, true)).toBe("#3A6BC4");
    expect(textOn("#FFFF00")).toBe("#000000");
    expect(textOn("#0070BD")).toBe("#FFFFFF");
  });
});

describe("stopDots", () => {
  // Hsinchu station square as TDX lists it (2026-11-14): one record per route and operator.
  const square = [
    [24.803483, 120.971034],
    [24.803483, 120.971034],
    [24.803483, 120.971034],
    [24.8034633, 120.97112],
    [24.803445, 120.971127],
    [24.80332, 120.9711],
    [24.803222, 120.971186],
    [24.8027, 120.971313],
    [24.8024, 120.97239],
    [24.80047, 120.96938],
    [24.80047, 120.96938],
    [24.800579, 120.969267],
    [24.80067, 120.96925],
  ].map(([lat, lon], i) => ({ id: `s${i}`, lat: lat as number, lon: lon as number }));
  const gapDp = (a: { lat: number; lon: number }, b: { lat: number; lon: number }, zoom: number) =>
    distanceMeters(a, b) / ((40_075_016 * Math.cos((a.lat * Math.PI) / 180)) / (512 * 2 ** zoom));

  it("never leaves two dots overlapping, and keeps every stop", () => {
    for (const zoom of [13, 14, 15, 16, 17, 18, 19]) {
      const dots = stopDots(square, zoom);
      expect(dots.flatMap((d) => d.ids).sort()).toEqual(square.map((s) => s.id).sort());
      for (const a of dots)
        for (const b of dots) if (a !== b) expect(gapDp(a, b, zoom)).toBeGreaterThanOrEqual(STOP_DOT_DP - 0.5);
    }
  });
  it("draws one pole once however far in, and splits a street's two sides when zoomed in", () => {
    expect(stopDots(square.slice(0, 3), 20)).toHaveLength(1);
    // 新竹下站: four records on two poles about 20 m apart.
    expect(stopDots(square.slice(9), 15)).toHaveLength(1);
    expect(stopDots(square.slice(9), 18.5).length).toBeGreaterThan(1);
  });
});
