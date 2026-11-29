import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { CityShapes, cityShape, parseCityFeed } from "./city-shapes";
import { ShapeCache } from "./shapes";

const gz = (v: unknown) => new Uint8Array(gzipSync(JSON.stringify(v)));
// Route 10471 (615): its main sub-route 104710 and a half-way variant 162543. Like the real files,
// GetRoute and GetStop wrap their rows in BusInfo, GetBusShape is a bare array, numbers are mixed.
const routes = {
  BusInfo: [
    { Id: 10471, nameZh: "615", pathAttributeId: 104710, pathAttributeName: "615" },
    { Id: 10471, nameZh: "615", pathAttributeId: 162543, pathAttributeName: "615去程半" },
  ],
};
const lines = [
  // Out along one street; back on a parallel one 300 m north (a one-way pair).
  { RouteID: "10471", SubRouteID: "-1", GoBack: "0", wkt: "LINESTRING (121.50 25.04, 121.52 25.04)" },
  { RouteID: "10471", SubRouteID: "-1", GoBack: "1", wkt: "LINESTRING (121.52 25.043, 121.50 25.043)" },
  // The variant turns back halfway.
  {
    RouteID: 10471,
    SubRouteID: 162543,
    GoBack: 0,
    wkt: "MULTILINESTRING ((121.50 25.04, 121.505 25.04), (121.505 25.04, 121.51 25.04))",
  },
];
const stop = (Id: number, goBack: string, seqNo: string, lon: number, lat: number) => ({
  Id,
  routeId: 10471,
  nameZh: `站${Id}`,
  nameEn: `Stop ${Id}`,
  seqNo,
  goBack,
  stopLocationId: 100 + Id,
  longitude: String(lon),
  latitude: String(lat),
});
const stops = {
  BusInfo: [
    stop(3, "0", "2", 121.519, 25.04),
    stop(1, "0", "0", 121.501, 25.04),
    stop(2, "0", "1", 121.509, 25.04),
    stop(9, "1", "10", 121.519, 25.043),
    stop(8, "1", "11", 121.501, 25.043),
  ],
};
const feed = parseCityFeed(gz(routes), gz(lines), gz(stops));

describe("cityShape", () => {
  it("gives the direction TDX lacks its own street and stops, in order", () => {
    const back = cityShape(feed, "TPE", "tw:TPE104710_1");
    expect(back?.routeId).toBe("tw:TPE104710_1");
    expect(back?.shortName).toBe("615");
    expect(back?.line.pts[0]).toEqual([121.52, 25.043]);
    expect(back?.stops.map((s) => s.stopId)).toEqual(["tw:TPE9", "tw:TPE8"]);
    expect(back?.stops[0]?.nameEn).toBe("Stop 9");
    const out = cityShape(feed, "TPE", "tw:TPE104710_0");
    expect(out?.stops.map((s) => s.stopId)).toEqual(["tw:TPE1", "tw:TPE2", "tw:TPE3"]);
    expect(out?.stops.map((s) => Math.round(s.along / 100))).toEqual([1, 9, 19]);
  });

  it("puts a variant on its own line, without the stops past where it turns", () => {
    const half = cityShape(feed, "TPE", "tw:TPE162543_0");
    expect(half?.line.pts).toHaveLength(4);
    expect(half?.stops.map((s) => s.stopId)).toEqual(["tw:TPE1", "tw:TPE2"]);
    // No line of its own that way: the route's.
    expect(cityShape(feed, "TPE", "tw:TPE162543_1")?.line.pts[0]).toEqual([121.52, 25.043]);
  });

  it("shows a stop the GTFS lacks as the GTFS stop at its pole, keeping its own id for ETAs", () => {
    // Stop 9 (the way back) shares its pole with stop 70 of another route, which the GTFS has.
    const twin = { ...stop(70, "0", "0", 121.519, 25.043), routeId: 10999, stopLocationId: 109 };
    const withTwin = parseCityFeed(gz(routes), gz(lines), gz({ BusInfo: [...stops.BusInfo, twin] }));
    const back = cityShape({ ...withTwin, known: new Set(["tw:TPE70", "tw:TPE1"]) }, "TPE", "tw:TPE104710_1");
    expect(back?.stops.map((s) => [s.stopId, s.etaStopId])).toEqual([
      ["tw:TPE70", "tw:TPE9"],
      ["tw:TPE8", undefined],
    ]);
    // A stop the GTFS has keeps its id.
    expect(cityShape({ ...withTwin, known: new Set(["tw:TPE1"]) }, "TPE", "tw:TPE104710_0")?.stops[0]).toMatchObject({
      stopId: "tw:TPE1",
    });
  });

  it("knows only its own city's sub-routes", () => {
    expect(cityShape(feed, "TPE", "tw:TPE999999_0")).toBeNull();
    expect(cityShape(feed, "NWT", "tw:TPE104710_1")).toBeNull();
    expect(cityShape(feed, "TPE", "tw:HSZ0160_1")).toBeNull();
  });
});

describe("CityShapes", () => {
  it("fetches a city's three files once, and only that city's", async () => {
    const asked: string[] = [];
    const files: Record<string, unknown> = { GetRoute: routes, GetBusShape: lines, GetStop: stops };
    const fetchFn = (async (url: string) => {
      asked.push(url);
      const name = /\/(\w+)\.gz$/.exec(url)?.[1] ?? "";
      return new Response(gz(files[name]));
    }) as unknown as typeof fetch;
    const city = new CityShapes(undefined, fetchFn);
    const [a, b] = await Promise.all([city.shape("tw:TPE104710_1"), city.shape("tw:TPE104710_0")]);
    expect(a?.stops).toHaveLength(2);
    expect(b?.stops).toHaveLength(3);
    expect(asked).toHaveLength(3);
    expect(asked.every((u) => u.includes("/blobbus/"))).toBe(true);
  });

  it("is asked by ShapeCache only for routes OTP does not have", async () => {
    const otp = { query: async () => ({ route: null }) as never };
    const asked: string[] = [];
    const shapes = new ShapeCache(otp, Date.now, async (id) => {
      asked.push(id);
      return cityShape(feed, "TPE", id);
    });
    expect((await shapes.route("tw:TPE104710_1"))?.stops).toHaveLength(2);
    const known = {
      query: async () =>
        ({
          route: {
            gtfsId: "tw:TPE104710_0",
            shortName: "615",
            longName: "615",
            color: null,
            textColor: null,
            mode: "BUS",
            patterns: [
              {
                code: "p",
                headsign: null,
                geometry: [
                  { lon: 121.5, lat: 25.04 },
                  { lon: 121.52, lat: 25.04 },
                ],
                stops: [],
              },
            ],
          },
        }) as never,
    };
    await new ShapeCache(known, Date.now, async (id) => {
      asked.push(id);
      return null;
    }).route("tw:TPE104710_0");
    expect(asked).toEqual(["tw:TPE104710_1"]);
  });
});
