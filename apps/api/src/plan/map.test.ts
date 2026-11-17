import { describe, expect, it } from "vitest";
import { parseIsoDuration } from "../lib/duration";
import { itineraryWithVia } from "../otp/fixtures";
import { mapItinerary } from "./map";

describe("TRA station names in plans", () => {
  const leg = itineraryWithVia.legs[1];
  const train = leg && {
    ...leg,
    from: { ...leg.from, name: "新竹", stop: { gtfsId: "tw:TRA_1210", code: null } },
  };
  const tra = { ...itineraryWithVia, legs: [train ?? null] };

  it("uses the English name outside Chinese, which the GTFS lacks", () => {
    expect(mapItinerary(tra, "t", "en").legs[0]?.from.name).toBe("Hsinchu");
    expect(mapItinerary(tra, "t", "zh-TW").legs[0]?.from.name).toBe("新竹");
    expect(mapItinerary(tra, "t").legs[0]?.from.name).toBe("新竹");
  });
});

describe("mapItinerary", () => {
  const it0 = mapItinerary(itineraryWithVia, "x-0");

  it("maps modes, routes and realtime flags", () => {
    expect(it0.legs.map((l) => l.mode)).toEqual(["BICYCLE", "SUBWAY", "WALK", "WALK", "BUS"]);
    const mrt = it0.legs[1];
    expect(mrt?.route).toMatchObject({
      id: "trtc:R",
      shortName: "淡水信義線",
      color: "#E3002C",
      agencyName: "臺北捷運",
    });
    expect(mrt?.realtime).toBe("live");
    expect(mrt?.start).toMatchObject({ estimated: "2026-10-11T09:10:00+08:00", delaySeconds: 60 });
    expect(it0.legs[4]?.realtime).toBe("scheduled");
  });

  it("exposes rental stations with availability", () => {
    expect(it0.legs[0]?.rentedBike).toBe(true);
    expect(it0.legs[0]?.from.bikeStation).toMatchObject({ stationId: "youbike2:TPE500101001", bikesAvailable: 2 });
    expect(it0.legs[0]?.to.bikeStation).toMatchObject({ docksAvailable: 0 });
  });
});

describe("parseIsoDuration", () => {
  it("parses common forms", () => {
    expect(parseIsoDuration("PT1M30S")).toBe(90);
    expect(parseIsoDuration("-PT2M")).toBe(-120);
    expect(parseIsoDuration("P1DT1H")).toBe(90000);
    expect(parseIsoDuration("nope")).toBeUndefined();
  });
});

describe("stops along a ride", () => {
  const mrt = itineraryWithVia.legs[1];
  const call = (gtfsId: string, name: string, nameEn: string, arrival: string, live?: string) => ({
    stopLocation: { gtfsId, name, nameEn, lat: 25.04, lon: 121.52 },
    schedule: { time: { arrival, departure: arrival } },
    realTime: live ? { arrival: { time: live } } : null,
  });
  const ride = mrt && {
    ...mrt,
    stopCalls: [
      call("trtc:R10", "台北車站", "Taipei Main Station", "2026-10-11T09:10:00+08:00"),
      { stopLocation: {}, schedule: null, realTime: null },
      call(
        "trtc:R09",
        "中正紀念堂",
        "Chiang Kai-Shek Memorial Hall",
        "2026-10-11T09:12:00+08:00",
        "2026-10-11T09:13:00+08:00",
      ),
    ],
  };
  const trip = { ...itineraryWithVia, legs: [ride ?? null, itineraryWithVia.legs[2] ?? null] };

  it("lists each stop with its time, the live one first, and skips calls that are not stops", () => {
    const [leg, walk] = mapItinerary(trip, "s", "zh-TW").legs;
    expect(leg?.stops).toEqual([
      { stopId: "trtc:R10", name: "台北車站", lat: 25.04, lon: 121.52, time: "2026-10-11T09:10:00+08:00" },
      { stopId: "trtc:R09", name: "中正紀念堂", lat: 25.04, lon: 121.52, time: "2026-10-11T09:13:00+08:00" },
    ]);
    expect(walk?.stops).toBeUndefined();
  });

  it("names stops in English outside Chinese", () => {
    expect(mapItinerary(trip, "s", "en").legs[0]?.stops?.map((s) => s.name)).toEqual([
      "Taipei Main Station",
      "Chiang Kai-Shek Memorial Hall",
    ]);
  });
});
