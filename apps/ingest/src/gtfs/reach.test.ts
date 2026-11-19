import { describe, expect, it } from "vitest";
import { reachArea } from "./reach";
import { parseBBox } from "./region";

const box = parseBBox("120.85,24.67,121.80,25.30");

describe("reachArea", () => {
  it("is the box alone when every stop is inside", () => {
    expect(reachArea(box, [{ lat: 25.0478, lon: 121.517 }]).geometry.coordinates).toHaveLength(1);
  });

  it("adds the streets around an outside stop as one strip per grid row", () => {
    // Taichung Station: its cell and the eight around it, as three 0.03°-wide strips.
    const area = reachArea(box, [{ lat: 24.1374, lon: 120.6869 }]);
    const strips = area.geometry.coordinates.slice(1);
    expect(strips).toHaveLength(3);
    for (const [ring] of strips) {
      const lons = ring?.map(([lon]) => lon) ?? [];
      expect(Math.max(...lons) - Math.min(...lons)).toBeCloseTo(0.03, 6);
      expect(Math.min(...lons)).toBeLessThan(120.6869);
      expect(Math.max(...lons)).toBeGreaterThan(120.6869);
    }
  });

  it("merges neighbouring stops' cells into the same strips", () => {
    const one = reachArea(box, [{ lat: 24.1374, lon: 120.6869 }]);
    const two = reachArea(box, [
      { lat: 24.1374, lon: 120.6869 },
      { lat: 24.1374, lon: 120.6969 },
    ]);
    expect(two.geometry.coordinates).toHaveLength(one.geometry.coordinates.length);
  });
});
