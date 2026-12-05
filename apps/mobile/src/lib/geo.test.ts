import { describe, expect, it } from "vitest";
import {
  bikeLevel,
  bikesOutOfService,
  boundsOf,
  decodeLine,
  distanceMeters,
  MIN_STOP_ZOOM,
  nearestExits,
  STOP_DOT_DP,
  stopArea,
  stopDots,
} from "./geo";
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

describe("stopArea", () => {
  // A phone's map of Taipei Main at zoom 15: about 780 m across and 1.7 km tall.
  const view = { minLat: 25.0397, minLon: 121.5131, maxLat: 25.0553, maxLon: 121.5209 };

  it("asks for the whole view and a little around it, in whole cells", () => {
    const area = stopArea(view, 15.2);
    expect(area?.box?.minLat).toBeLessThanOrEqual(view.minLat);
    expect(area?.box?.minLon).toBeLessThanOrEqual(view.minLon);
    expect(area?.box?.maxLat).toBeGreaterThanOrEqual(view.maxLat);
    expect(area?.box?.maxLon).toBeGreaterThanOrEqual(view.maxLon);
    // No more than a cell (150 m at this zoom) past each edge.
    const cell = 360 / 2 ** 18;
    expect((area?.box?.maxLat ?? 0) - view.maxLat).toBeLessThan(cell + 1e-6);
    expect(view.minLon - (area?.box?.minLon ?? 0)).toBeLessThan(cell + 1e-6);
    // The middle is the view's, to within a cell, and the radius reaches the view's corner.
    expect(Math.abs((area?.lat ?? 0) - (view.minLat + view.maxLat) / 2)).toBeLessThan(cell);
    expect(Math.abs((area?.lon ?? 0) - (view.minLon + view.maxLon) / 2)).toBeLessThan(cell);
    const corner = distanceMeters(area ?? { lat: 0, lon: 0 }, { lat: view.maxLat, lon: view.maxLon });
    expect(area?.radius).toBeGreaterThanOrEqual(corner);
    expect(area?.radius).toBeLessThan(corner + 300);
  });
  it("asks the same after a small pan, so the answer it has is reused", () => {
    const moved = { ...view, minLat: view.minLat + 0.0002, maxLat: view.maxLat + 0.0002 };
    expect(stopArea(moved, 15.2)).toEqual(stopArea(view, 15.2));
    const far = { ...view, minLat: view.minLat + 0.004, maxLat: view.maxLat + 0.004 };
    expect(stopArea(far, 15.2)).not.toEqual(stopArea(view, 15.2));
  });
  it("puts the middle in the part of the map a sheet leaves in view", () => {
    // Home's sheet covers the bottom 56%: the rider sees the top 44%, whose middle is 22% down.
    const area = stopArea(view, 15.2, 0.56);
    const box = area?.box ?? view;
    expect(area?.lat).toBeCloseTo(box.maxLat - (box.maxLat - box.minLat) * 0.22, 5);
    expect(area?.radius).toBe(600);
  });
  it("asks for nothing when the map is too far out for stops", () => {
    expect(stopArea(view, 13.9)).toBeNull();
    expect(stopArea(view, MIN_STOP_ZOOM)).not.toBeNull();
  });
  it("sends no box wider than the server answers: a tilted map sees far", () => {
    // A phone tilted all the way at zoom 14 sees three screens' height of ground.
    const tilted = { minLat: 25.0, minLon: 121.5, maxLat: 25.109, maxLon: 121.52 };
    expect(stopArea(tilted, 14)).toMatchObject({ box: undefined, radius: 1500 });
    const flat = { minLat: 25.0, minLon: 121.5, maxLat: 25.031, maxLon: 121.514 };
    expect(stopArea(flat, 14)?.box).toBeDefined();
  });
  it("never asks a nearest-stops server for more than it answers", () => {
    const wide = { minLat: 25.0, minLon: 121.48, maxLat: 25.06, maxLon: 121.56 };
    expect(stopArea(wide, 14)?.radius).toBe(1500);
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
  // The plain way to say it: merge the closest overlapping pair until none overlap. Right, and far
  // too slow for a map's whole view (it looks at every pair again after every merge). The two can
  // differ only on an exact tie in distance next to a pole of three or more records: the plain way
  // moves such a pole by a rounding error when it merges its records, which settles the tie.
  function plain(stops: { id: string; lat: number; lon: number }[], zoom: number) {
    const dots = stops.map((s) => ({ ids: [s.id], lat: s.lat, lon: s.lon, n: 1 }));
    for (;;) {
      let pair: [number, number] | null = null;
      let best = Infinity;
      for (let i = 0; i < dots.length; i++)
        for (let j = i + 1; j < dots.length; j++) {
          const [a, b] = [dots[i], dots[j]] as [(typeof dots)[number], (typeof dots)[number]];
          const d = (a.lat - b.lat) ** 2 + (a.lon - b.lon) ** 2;
          const cos = Math.cos((a.lat * Math.PI) / 180);
          const mpp = (40_075_016 * cos) / (512 * 2 ** zoom);
          const gap = Math.hypot(((a.lon - b.lon) * 111_320 * cos) / mpp, ((a.lat - b.lat) * 110_540) / mpp);
          if (d < best && gap < STOP_DOT_DP) [best, pair] = [d, [i, j]];
        }
      if (!pair) return dots;
      const [a, b] = [dots[pair[0]], dots[pair[1]]] as [(typeof dots)[number], (typeof dots)[number]];
      a.lat = (a.lat * a.n + b.lat * b.n) / (a.n + b.n);
      a.lon = (a.lon * a.n + b.lon * b.n) / (a.n + b.n);
      a.n += b.n;
      a.ids.push(...b.ids);
      dots.splice(pair[1], 1);
    }
  }
  /** A city's stops, made up: poles along streets 60 to 200 m apart, each with one to four records. */
  function city(poles: number, seed: number) {
    let x = seed;
    const rnd = () => {
      x = (x * 1_103_515_245 + 12_345) % 2_147_483_648;
      return x / 2_147_483_648;
    };
    const out: { id: string; lat: number; lon: number }[] = [];
    for (let p = 0; p < poles; p++) {
      const lat = 25.03 + Math.round(rnd() * 20) * 0.0012 + rnd() * 0.0004;
      const lon = 121.5 + Math.round(rnd() * 12) * 0.0016 + rnd() * 0.0004;
      for (let r = 0; r <= rnd() * 3; r++) out.push({ id: `p${p}r${r}`, lat, lon });
    }
    return out;
  }

  it("gives the dots the plain way gives, on a made-up city at every zoom", () => {
    for (const seed of [1, 2, 3]) {
      const stops = city(70, seed);
      for (const zoom of [14, 14.5, 15, 16, 17.5, 19]) {
        const want = plain(stops, zoom);
        const got = stopDots(stops, zoom);
        expect(got.map((d) => d.ids)).toEqual(want.map((d) => d.ids));
        got.forEach((d, i) => {
          expect(d.lat).toBeCloseTo(want[i]?.lat ?? 0, 9);
          expect(d.lon).toBeCloseTo(want[i]?.lon ?? 0, 9);
        });
      }
    }
  });
  it("keeps up with every stop on a map of central Taipei", () => {
    // 1,500 records is the most the server answers for one view.
    const stops = city(800, 7).slice(0, 1500);
    expect(stops).toHaveLength(1500);
    const start = performance.now();
    for (const zoom of [14, 15, 16]) expect(stopDots(stops, zoom).length).toBeGreaterThan(20);
    // About 40 ms for the three on a laptop; the plain way takes 280 ms for 400 records and eight
    // times that for each doubling.
    expect(performance.now() - start).toBeLessThan(1000);
  });
  it("draws one pole once however far in, and splits a street's two sides when zoomed in", () => {
    expect(stopDots(square.slice(0, 3), 20)).toHaveLength(1);
    // 新竹下站: four records on two poles about 20 m apart.
    expect(stopDots(square.slice(9), 15)).toHaveLength(1);
    expect(stopDots(square.slice(9), 18.5).length).toBeGreaterThan(1);
  });
});

describe("nearestExits", () => {
  // Three exits going east from the rider, about 100 m apart; only the farthest has a lift.
  const exit = (ref: string, east: number, lift: boolean) => ({ ref, lat: 25.033, lon: 121.57 + east * 0.001, lift });
  const here = { lat: 25.033, lon: 121.57 };
  it("gives the nearest exit, and the nearest with a lift when that one has none", () => {
    const exits = [exit("3", 3, true), exit("1", 1, false), exit("2", 2, false)];
    expect(nearestExits(exits, here).map((x) => x.exit.ref)).toEqual(["1", "3"]);
    expect(nearestExits([exit("1", 1, true), exit("2", 2, true)], here).map((x) => x.exit.ref)).toEqual(["1"]);
    expect(nearestExits([exit("1", 1, false)], here).map((x) => x.exit.ref)).toEqual(["1"]);
  });
  it("says nothing from across town or without exits", () => {
    expect(nearestExits([exit("1", 30, true)], here)).toEqual([]);
    expect(nearestExits([], here)).toEqual([]);
  });
});
