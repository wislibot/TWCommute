import type { TdxBusPosition } from "@twc/tdx";
import { describe, expect, it } from "vitest";
import { VehicleStore } from "./store";

const at = (s: number) => new Date(Date.UTC(2026, 10, 14, 10, 0, s)).toISOString();
const row = (over: Partial<TdxBusPosition> = {}): TdxBusPosition => ({
  PlateNumb: "289-U7",
  SubRouteUID: "HSZ016002",
  Direction: 1,
  BusPosition: { PositionLat: 24.8057, PositionLon: 120.9692 },
  Speed: 36,
  Azimuth: 144,
  DutyStatus: 0,
  BusStatus: 0,
  GPSTime: at(0),
  ...over,
});
const all = { minLat: 24, minLon: 120, maxLat: 26, maxLon: 122 };

describe("VehicleStore", () => {
  it("keeps each bus's recent fixes in order, in m/s", () => {
    let now = Date.parse(at(10));
    const store = new VehicleStore(() => now);
    store.setBuses("Hsinchu", [row()]);
    now += 20_000;
    store.setBuses("Hsinchu", [row({ GPSTime: at(20), BusPosition: { PositionLat: 24.806, PositionLon: 120.97 } })]);
    // The same fix polled again is not a new one.
    store.setBuses("Hsinchu", [row({ GPSTime: at(20), BusPosition: { PositionLat: 24.806, PositionLon: 120.97 } })]);
    const [bus] = store.busesIn(all);
    expect(bus?.fixes.map((f) => f.time)).toEqual([Date.parse(at(0)), Date.parse(at(20))]);
    expect(bus?.fixes[0]?.speed).toBe(10);
    expect(bus?.fixes[0]?.bearing).toBe(144);
  });

  it("drops ended trips, incidents, stale fixes, and history from an earlier route", () => {
    let now = Date.parse(at(10));
    const store = new VehicleStore(() => now);
    store.setBuses("Hsinchu", [
      row(),
      row({ PlateNumb: "A", DutyStatus: 2 }),
      row({ PlateNumb: "B", BusStatus: 1 }),
      row({ PlateNumb: "C", GPSTime: "2026-11-14T09:00:00Z" }),
    ]);
    expect(store.busesIn(all).map((b) => b.plate)).toEqual(["289-U7"]);
    now += 15_000;
    store.setBuses("Hsinchu", [row({ GPSTime: at(15), SubRouteUID: "HSZ016001", Direction: 0 })]);
    expect(store.busesIn(all)[0]?.fixes).toHaveLength(1);
  });

  it("asks only for cities seen near the map, and for those never polled", () => {
    const store = new VehicleStore(() => Date.parse(at(10)));
    const cities = ["Hsinchu", "Taipei"];
    const hsinchu = { minLat: 24.79, minLon: 120.95, maxLat: 24.82, maxLon: 120.99 };
    expect(store.citiesFor(hsinchu, cities)).toEqual(cities);
    store.setBuses("Hsinchu", [row()]);
    store.setBuses("Taipei", [row({ PlateNumb: "T", BusPosition: { PositionLat: 25.04, PositionLon: 121.5 } })]);
    expect(store.citiesFor(hsinchu, cities)).toEqual(["Hsinchu"]);
    expect(store.busesIn(hsinchu).map((b) => b.plate)).toEqual(["289-U7"]);
  });
});
