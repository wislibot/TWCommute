import type { Departure, StopSummary } from "@twc/contracts";
import { describe, expect, it } from "vitest";
import { groupStopsByName, minutesFromNow, nextByRoute, pickPlaces, placeFrom, vehicleAt } from "./departures";

const stop = (id: string, name: string, distanceMeters: number, mode: StopSummary["modes"][number] = "BUS") => ({
  id,
  name,
  lat: 24.8,
  lon: 120.97,
  distanceMeters,
  modes: [mode],
});

const dep = (route: string, at: string, extra: Partial<Departure> = {}): Departure => ({
  routeId: `tw:${route}`,
  routeShortName: route,
  mode: "BUS",
  headsign: "竹東",
  scheduled: at,
  realtime: "scheduled",
  ...extra,
});

describe("nearby departures", () => {
  it("groups same-name stops, nearest first, within a budget of stop ids", () => {
    const groups = groupStopsByName(
      [
        stop("a", "新竹站", 90),
        stop("b", "新竹轉運站", 140),
        stop("c", "新竹站", 150),
        stop("d", "火車站", 160, "RAIL"),
      ],
      3,
    );
    expect(groups.map((g) => [g.name, g.ids])).toEqual([
      ["新竹站", ["a", "c"]],
      ["新竹轉運站", ["b"]],
    ]);
  });

  it("says which way a place's buses drive off only when all its poles agree", () => {
    const at = (id: string, name: string, bearing?: number) => ({ ...stop(id, name, 100), bearing });
    const groups = groupStopsByName(
      [
        // One pole, a record per route, one of them with no bearing: east.
        at("a1", "捷運忠孝敦化站", 90),
        at("a2", "捷運忠孝敦化站"),
        at("a3", "捷運忠孝敦化站", 90),
        // Both sides of the road in one dot: no single way.
        at("b1", "頂好市場", 90),
        at("b2", "頂好市場", 270),
        at("b3", "頂好市場", 90),
        at("c1", "安和路口"),
      ],
      10,
      // Past a place's board budget its poles still count: the third record is not kept, but is heard.
      2,
    );
    expect(groups.map((g) => [g.name, g.bearing])).toEqual([
      ["捷運忠孝敦化站", 90],
      ["頂好市場", undefined],
      ["安和路口", undefined],
    ]);
  });

  it("caps each place's stops, so a pole with a stop per route leaves room for the station beside it", () => {
    const pole = Array.from({ length: 8 }, (_, i) => stop(`bus${i}`, "臺北車站(忠孝)", 111));
    const groups = groupStopsByName(
      [
        stop("tra", "臺北", 20, "RAIL"),
        ...pole,
        stop("r10", "台北車站", 190, "SUBWAY"),
        stop("bl12", "台北車站", 190, "SUBWAY"),
      ],
      10,
      4,
    );
    expect(groups.map((g) => [g.name, g.ids.length])).toEqual([
      ["臺北", 1],
      ["臺北車站(忠孝)", 4],
      ["台北車站", 2],
    ]);
  });

  it("shows the nearest place of each kind first, so the metro behind two bus poles makes it, in distance order", () => {
    const groups = groupStopsByName(
      [
        stop("tra", "臺北", 3, "RAIL"),
        stop("hsr", "台北", 14, "RAIL"),
        stop("z1", "臺北車站(鄭州)", 171),
        stop("x1", "臺北車站(忠孝)", 228),
        stop("r10", "台北車站", 262, "SUBWAY"),
      ],
      10,
      4,
    );
    expect(pickPlaces(groups, 4).map((g) => g.name)).toEqual(["臺北", "台北", "臺北車站(鄭州)", "台北車站"]);
  });

  it("keeps the next departure per route and direction, live times first", () => {
    const now = Date.parse("2026-10-24T07:00:00Z");
    const deps = [
      dep("182", "2026-10-24T07:20:00Z"),
      dep("182", "2026-10-24T07:05:00Z"),
      dep("5608", "2026-10-24T07:30:00Z", {
        realtime: "live",
        live: { etaSeconds: 240, asOf: "2026-10-24T07:00:00Z", source: "tdx-eta" },
      }),
      dep("182", "2026-10-24T07:10:00Z", { headsign: "清華大學" }),
      dep("1", "2026-10-24T06:50:00Z"),
    ];
    const next = nextByRoute(deps, now, 5);
    expect(next.map((d) => `${d.routeShortName}>${d.headsign}`)).toEqual(["5608>竹東", "182>竹東", "182>清華大學"]);
    expect(next.map((d) => minutesFromNow(d, now))).toEqual([4, 5, 10]);
    expect(nextByRoute(deps, now, 1)).toHaveLength(1);
  });
});

describe("vehicleAt", () => {
  const now = Date.parse("2026-11-12T10:00:00+08:00");
  const dep = (minutes: number): Departure => ({
    routeId: "r",
    mode: "BUS",
    scheduled: new Date(now + minutes * 60_000).toISOString(),
    realtime: "scheduled",
    line: {
      stops: [
        { name: "A", offsetSeconds: -600 },
        { name: "B", offsetSeconds: -300 },
        { name: "You", offsetSeconds: 0 },
        { name: "D", offsetSeconds: 120 },
      ],
      boardIndex: 2,
    },
  });

  it("puts the vehicle between the stops its time falls between", () => {
    expect(vehicleAt(dep(5), now)).toBe(1);
    expect(vehicleAt(dep(2.5), now)).toBeCloseTo(1.5);
  });

  it("is at your stop once due, and before the strip when further away", () => {
    expect(vehicleAt(dep(0), now)).toBe(2);
    expect(vehicleAt(dep(15), now)).toBe(-1);
    expect(vehicleAt({ ...dep(5), line: undefined }, now)).toBeNull();
  });

  it("waits at your stop when the trip starts there", () => {
    const d = dep(15);
    expect(vehicleAt({ ...d, line: { stops: d.line?.stops.slice(2) ?? [], boardIndex: 0 } }, now)).toBe(0);
  });
});

describe("a place tapped on a map", () => {
  const place = { name: "新竹站", lat: 24.8016, lon: 120.9716, ids: ["a"], modes: ["BUS" as const] };
  const rider = { lat: 24.8, lon: 120.97 };

  it("is as far as the walk Home shows for it, when it is one of the stops around the rider", () => {
    const around = [{ ...stop("z", "新竹站", 310), lat: 24.80162, lon: 120.97161 }];
    // The map measured it from its own middle: 40 m is not how far the rider is from it.
    expect(placeFrom({ ...place, distanceMeters: 40 }, rider, around).distanceMeters).toBe(310);
  });
  it("is the straight line away when it is not around the rider, even with a namesake that is", () => {
    const around = [stop("z", "新竹站", 310)];
    const far = { ...place, lat: 24.83, lon: 121.0, distanceMeters: 40 };
    expect(Math.round((placeFrom(far, rider, around).distanceMeters ?? 0) / 100)).toBe(45);
  });
  it("shows no distance without the rider's position", () => {
    expect(placeFrom({ ...place, distanceMeters: 40 }, null, []).distanceMeters).toBeUndefined();
  });
});
