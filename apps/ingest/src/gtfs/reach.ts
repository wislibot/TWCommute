import { parseCsv } from "./csv";
import type { BBox } from "./region";

/** Grid cell for the map around stops outside the region: 0.01° is about 1 km. */
export const REACH_CELL = 0.01;

type Ring = [number, number][];

/**
 * The map area a region needs: its box, plus the streets around every stop outside it that its
 * trips still serve (intercity buses and trains are kept whole). Each outside stop brings its grid
 * cell and the eight around it, about 1-1.5 km of streets, so riders can start or end there.
 * Cells in a row are merged into one rectangle, giving osmium a few thousand polygons, not tens.
 */
export function reachArea(box: BBox, stops: Iterable<{ lat: number; lon: number }>, cell = REACH_CELL) {
  const inBox = (s: { lat: number; lon: number }) =>
    s.lon >= box.minLon && s.lon <= box.maxLon && s.lat >= box.minLat && s.lat <= box.maxLat;
  const rows = new Map<number, Set<number>>();
  for (const s of stops) {
    if (inBox(s) || !Number.isFinite(s.lat) || !Number.isFinite(s.lon)) continue;
    const [x, y] = [Math.floor(s.lon / cell), Math.floor(s.lat / cell)];
    for (let dy = -1; dy <= 1; dy++) {
      let row = rows.get(y + dy);
      if (!row) {
        row = new Set();
        rows.set(y + dy, row);
      }
      for (let dx = -1; dx <= 1; dx++) row.add(x + dx);
    }
  }
  const round = (v: number) => Math.round(v * 1e6) / 1e6;
  const rect = (w: number, s: number, e: number, n: number): Ring[] => [
    [
      [w, s],
      [e, s],
      [e, n],
      [w, n],
      [w, s],
    ].map(([a, b]) => [round(a as number), round(b as number)] as [number, number]),
  ];
  const polygons: Ring[][] = [rect(box.minLon, box.minLat, box.maxLon, box.maxLat)];
  for (const [y, xs] of [...rows].sort((a, b) => a[0] - b[0])) {
    const sorted = [...xs].sort((a, b) => a - b);
    let start = sorted[0] as number;
    for (let i = 1; i <= sorted.length; i++) {
      const x = sorted[i];
      if (x !== undefined && x === (sorted[i - 1] as number) + 1) continue;
      polygons.push(rect(start * cell, y * cell, ((sorted[i - 1] as number) + 1) * cell, (y + 1) * cell));
      if (x !== undefined) start = x;
    }
  }
  return {
    type: "Feature" as const,
    properties: { name: "region and the streets around its outside stops" },
    geometry: { type: "MultiPolygon" as const, coordinates: polygons },
  };
}

/** Stop coordinates from a stops.txt. */
export function stopCoordinates(stopsTxt: string): { lat: number; lon: number }[] {
  return parseCsv(stopsTxt)
    .filter((r) => r.stop_lat && r.stop_lon)
    .map((r) => ({ lat: Number(r.stop_lat), lon: Number(r.stop_lon) }));
}
