import { describe, expect, it } from "vitest";
import { meters } from "./line";
import { ShapeCache } from "./shapes";

const route = { gtfsId: "tw:TRA_1", shortName: "1", longName: null, color: null, textColor: null, mode: "RAIL" };
const st = (id: string, lon: number, lat: number) => ({ gtfsId: id, name: id, nameEn: null, lat, lon });
const [A, B, C] = [st("A", 121.0, 24.8), st("B", 121.01, 24.81), st("C", 121.02, 24.8)];
// The real rails bend south between A and C through B; a local stops at all three.
const rails = [
  [121.0, 24.8],
  [121.005, 24.795],
  [121.01, 24.81],
  [121.015, 24.795],
  [121.02, 24.8],
].map(([lon, lat]) => ({ lon: lon as number, lat: lat as number }));
const local = { code: "local", headsign: null, geometry: rails, stops: [A, B, C], route };
// The express skips B and has no shape: OTP's straight line A–C.
const express = { code: "express", headsign: null, geometry: [A, C], stops: [A, C], route };

function cache() {
  const asked: string[] = [];
  const otp = {
    query: async (q: string, v: { id: string }) => {
      asked.push(v.id);
      if (q.includes("pattern(id")) return { pattern: v.id === "express" ? express : local } as never;
      return { stop: { patterns: [express, local] } } as never;
    },
  };
  return { shapes: new ShapeCache(otp), asked };
}

describe("ShapeCache rail patterns", () => {
  it("puts an express without a shape on a local's rails", async () => {
    const shape = await cache().shapes.pattern("express");
    const pts = shape?.line.pts ?? [];
    expect(pts.length).toBeGreaterThan(2);
    // It passes station B's rails rather than cutting straight from A to C.
    expect(Math.min(...pts.map((p) => meters(p, [121.01, 24.81])))).toBeLessThan(1);
    expect(shape?.stops.map((s) => s.stopId)).toEqual(["A", "C"]);
  });

  it("keeps a pattern that has its own shape as it is", async () => {
    const shape = await cache().shapes.pattern("local");
    expect(shape?.line.pts).toHaveLength(5);
  });
});
