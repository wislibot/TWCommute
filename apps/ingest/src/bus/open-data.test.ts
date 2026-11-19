import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { OpenBusEtaFeed, parseOpenBusEta, parseOpenBusPositions, parseStopDirections } from "./open-data";

const gz = (o: unknown) => new Uint8Array(gzipSync(JSON.stringify(o)));
const stops = gz({
  BusInfo: [
    { Id: 36407, routeId: 10442, goBack: "1" },
    { Id: 187095, routeId: 10471, goBack: "0" },
  ],
});
const etas = gz({
  EssentialInfo: { UpdateTime: "2026/11/10 23:20:30" },
  BusInfo: [
    { RouteID: 10442, StopID: 36407, EstimateTime: "120", GoBack: "0" },
    { RouteID: 10471, StopID: 187095, EstimateTime: "-3", GoBack: "3" },
    { RouteID: 10471, StopID: 999, EstimateTime: "-4", GoBack: "2" },
  ],
});

describe("parseOpenBusEta", () => {
  it("maps rows to TDX ETAs, taking the direction from the stop list", () => {
    const rows = parseOpenBusEta("TPE", etas, parseStopDirections(stops));
    expect(rows).toEqual([
      {
        StopUID: "TPE36407",
        StopID: "36407",
        RouteUID: "TPE10442",
        RouteID: "10442",
        Direction: 1,
        EstimateTime: 120,
        StopStatus: 0,
        SrcUpdateTime: "2026-11-10T23:20:30+08:00",
      },
      expect.objectContaining({ StopUID: "TPE187095", Direction: 0, EstimateTime: undefined, StopStatus: 3 }),
    ]);
  });

  it("rejects an empty feed", () => {
    expect(() => parseOpenBusEta("TPE", gz({ BusInfo: [] }), new Map())).toThrow(/no rows/);
  });
});

describe("parseOpenBusPositions", () => {
  // Rows as GetBusData.gz serves them (2026-11-18): every value a string, local Taipei time.
  const gps = gz({
    EssentialInfo: { UpdateTime: "2026/11/18 22:57:15" },
    BusInfo: [
      {
        BusID: "010-U3",
        RouteID: "108440",
        GoBack: "1",
        Latitude: "25.051843",
        Longitude: "121.543825",
        Speed: "1",
        Azimuth: "089",
        DutyStatus: "1",
        BusStatus: "0",
        DataTime: "2026-11-18 22:58:29",
      },
      { BusID: "", RouteID: "1", GoBack: "0", Latitude: "25", Longitude: "121" },
      { BusID: "KKA-1", RouteID: "2", GoBack: "2", Latitude: "x", Longitude: "121" },
    ],
  });

  it("maps fixes to TDX positions on the route the city's id names", () => {
    expect(parseOpenBusPositions("TPE", gps)).toEqual([
      {
        PlateNumb: "010-U3",
        RouteUID: "TPE108440",
        SubRouteUID: "TPE108440",
        Direction: 1,
        BusPosition: { PositionLat: 25.051843, PositionLon: 121.543825 },
        Speed: 1,
        Azimuth: 89,
        DutyStatus: 1,
        BusStatus: 0,
        GPSTime: "2026-11-18T22:58:29+08:00",
      },
    ]);
  });

  it("rejects a feed with no usable buses", () => {
    expect(() => parseOpenBusPositions("TPE", gz({ BusInfo: [] }))).toThrow(/no rows/);
  });
});

describe("OpenBusEtaFeed", () => {
  it("loads the stop list once, then polls ETAs", async () => {
    const urls: string[] = [];
    const fetch = (async (url: string) => {
      urls.push(url);
      return new Response(url.endsWith("GetStop.gz") ? stops : etas);
    }) as unknown as typeof globalThis.fetch;
    const feed = new OpenBusEtaFeed("NewTaipei", fetch);
    expect((await feed.eta())[0]?.StopUID).toBe("NWT36407");
    await feed.eta();
    expect(urls.map((u) => u.split("/").pop())).toEqual(["GetStop.gz", "GetEstimateTime.gz", "GetEstimateTime.gz"]);
  });
});
