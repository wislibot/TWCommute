import { describe, expect, it } from "vitest";
import type { IngestClient } from "../lib/ingest-client";
import { RailTimetable } from "../vehicles/rail";
import { ShapeCache } from "../vehicles/shapes";
import { headwayBands, riderStop, routeView, stopProgress } from "./service";

// Route 16 one way: three stops 1 km apart along latitude 24.8.
const km = 1000 / (111_320 * Math.cos((24.8 * Math.PI) / 180));
const stops = [0, 1, 2].map((i) => ({
  gtfsId: `tw:HSZ00${i}`,
  name: `站${i}`,
  nameEn: null,
  lat: 24.8,
  lon: 121 + i * km,
}));
const route = (id: string) => ({
  gtfsId: id,
  shortName: "16",
  longName: null,
  color: null,
  textColor: null,
  mode: "BUS",
  patterns: [{ code: `${id}:p`, headsign: null, geometry: stops.map(({ lat, lon }) => ({ lat, lon })), stops }],
});
const NOW = Date.UTC(2026, 10, 15, 2, 0, 0); // 10:00 in Taipei
const otp = {
  query: async <T>(q: string, v: Record<string, unknown>): Promise<T> => {
    if (q.includes("stoptimesForServiceDate"))
      return {
        stop: {
          stoptimesForServiceDate: [
            {
              pattern: { route: { gtfsId: "tw:HSZ016_0" } },
              stoptimes: [{ scheduledDeparture: 9 * 3600 }, { scheduledDeparture: 7 * 3600 }],
            },
            { pattern: { route: { gtfsId: "tw:OTHER_0" } }, stoptimes: [{ scheduledDeparture: 8 * 3600 }] },
          ],
        },
      } as T;
    if (q.includes("route(id"))
      return { route: ["tw:HSZ016_9", "tw:THB560801_1"].includes(String(v.id)) ? null : route(String(v.id)) } as T;
    if (q.includes("routes(name"))
      return {
        routes: [
          { gtfsId: "tw:THB560801_0", shortName: "16" },
          { gtfsId: "tw:HSZ5608_1", shortName: "16" },
          { gtfsId: "tw:THB560802_1", shortName: "16" },
        ],
      } as T;
    throw new Error(`unexpected query ${q}`);
  },
};
// A bus 1.5 km in, going east at 10 m/s, seen 10 s ago; and one of another route.
const fix = (along: number, s: number) => ({
  lat: 24.8,
  lon: 121 + (along / 1000) * km,
  time: NOW - s * 1000,
  speed: 10,
});
const ingest = {
  busEta: async (qs: Array<{ stopUid: string }>) =>
    qs.map((q, i) => ({
      stopUid: q.stopUid,
      routeUid: "HSZ016",
      direction: 0,
      etaSeconds: i === 2 ? 60 : null,
      stopStatus: i === 2 ? 0 : 3,
      isLastBus: false,
      asOf: new Date(NOW).toISOString(),
    })),
  vehicles: async () => ({
    buses: [
      { plate: "KKA-1", subRouteUid: "HSZ016", direction: 0, fixes: [fix(1200, 40), fix(1400, 20), fix(1500, 10)] },
      { plate: "KKA-2", subRouteUid: "HSZ099", direction: 0, fixes: [fix(500, 10)] },
    ],
    tra: [],
    traAt: null,
    pending: false,
  }),
  headways: async () => [],
} as unknown as Pick<IngestClient, "busEta" | "vehicles" | "headways">;
const deps = { otp, ingest, shapes: new ShapeCache(otp), rail: new RailTimetable(otp), now: () => new Date(NOW) };

describe("route view", () => {
  it("places a stop index between stops", () => {
    const s = [{ along: 0 }, { along: 100 }, { along: 300 }];
    expect(stopProgress(s, -5)).toBe(0);
    expect(stopProgress(s, 50)).toBe(0.5);
    expect(stopProgress(s, 200)).toBe(1.5);
    expect(stopProgress(s, 400)).toBe(2);
  });

  it("takes the rider's stop, else the nearest one", () => {
    const s = stops.map((x) => ({ stopId: x.gtfsId, lat: x.lat, lon: x.lon }));
    expect(riderStop(s, { stopId: "tw:HSZ001" })).toBe(1);
    expect(riderStop(s, { near: { lat: 24.801, lon: 121 + 0.9 * km } })).toBe(1);
    // At the end of the line: the last stop to board at, not the end itself.
    expect(riderStop(s, { near: { lat: 24.801, lon: 121 + 1.9 * km } })).toBe(1);
    expect(riderStop(s, {})).toBeUndefined();
    // Reading the route from another city: no stop of it is theirs.
    expect(riderStop(s, { near: { lat: 25.0478, lon: 121.517 } })).toBeUndefined();
    expect(riderStop(s, { near: { lat: 24.815, lon: 121 + 0.9 * km } })).toBe(1);
  });

  it("writes headways as clock times", () => {
    expect(headwayBands([{ start: 6 * 3600, end: 24.5 * 3600, headwaySecs: 600 }])).toEqual([
      { from: "06:00", to: "00:30", minutes: 10 },
    ]);
  });

  it("gives a bus route's stops, ETAs, its own buses between stops, and the day's times at the rider's stop", async () => {
    const view = await routeView("tw:HSZ016_0", { stopId: "tw:HSZ002" }, "en", deps);
    expect(view?.route).toMatchObject({ id: "tw:HSZ016_0", mode: "BUS", name: "16", headsign: "站2" });
    expect(view?.reverseId).toBe("tw:HSZ016_1");
    expect(view?.you).toBe(2);
    expect(view?.stops.map((s) => [s.at, s.live, s.noService])).toEqual([
      [undefined, undefined, true],
      [undefined, undefined, true],
      [NOW / 1000 + 60, true, undefined],
    ]);
    // Only route 16's bus, 1.5 km + 10 s at its pace: just past the middle of stops 1 and 2.
    expect(view?.vehicles.map((v) => v.plate)).toEqual(["KKA-1"]);
    expect(view?.vehicles[0]?.progress).toBeCloseTo(1.6, 1);
    expect(view?.times).toEqual(["2026-11-14T23:00:00.000Z", "2026-11-15T01:00:00.000Z"]);
    expect(view?.headways).toBeUndefined();
  });

  it("gives a rider who is not near the route no stop of their own, and the times it sets off", async () => {
    const asked: unknown[] = [];
    const watched = {
      ...deps,
      otp: {
        query: <T>(q: string, v: Record<string, unknown>) => {
          if (q.includes("stoptimesForServiceDate")) asked.push(v.id);
          return otp.query<T>(q, v);
        },
      },
    };
    watched.shapes = new ShapeCache(watched.otp);
    const view = await routeView("tw:HSZ016_0", { near: { lat: 25.0478, lon: 121.517 } }, "en", watched);
    expect(view?.you).toBeUndefined();
    expect(asked).toEqual(["tw:HSZ000"]);
    expect(view?.times).toEqual(["2026-11-14T23:00:00.000Z", "2026-11-15T01:00:00.000Z"]);
  });

  it("finds the way back of an intercity route under its own sub-route", async () => {
    const view = await routeView("tw:THB560801_0", {}, "en", deps);
    expect(view?.reverseId).toBe("tw:THB560802_1");
  });

  it("has no view of a route OTP does not know", async () => {
    expect(await routeView("tw:HSZ016_9", {}, "en", deps)).toBeNull();
  });
});
