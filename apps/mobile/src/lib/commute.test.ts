import type { Itinerary, Leg } from "@twc/contracts";
import { describe, expect, it } from "vitest";
import { leaveSoon, nextPlaces } from "./commute";

const dorm = { id: "a", name: "宿舍", lat: 24.8, lon: 120.97 };
const lab = { id: "b", name: "Lab", lat: 24.78, lon: 121.0 };
const gym = { id: "c", name: "체육관", lat: 24.79, lon: 120.99 };
const ids = (places: { id: string }[]) => places.map((p) => p.id);

describe("nextPlaces", () => {
  it("keeps the saved order until the rider has habits", () => {
    expect(ids(nextPlaces([dorm, lab, gym], [], 8, null))).toEqual(["a", "b", "c"]);
  });

  it("puts first where the rider usually goes at this time of day", () => {
    const trips = [
      { id: "b", hour: 8 },
      { id: "b", hour: 9 },
      { id: "a", hour: 18 },
      { id: "a", hour: 19 },
      { id: "c", hour: 23 },
    ];
    expect(ids(nextPlaces([dorm, lab, gym], trips, 8, null))).toEqual(["b", "a", "c"]);
    expect(ids(nextPlaces([dorm, lab, gym], trips, 18, null))).toEqual(["a", "b", "c"]);
    // 23:00 is within 2 hours of 01:00 across midnight.
    expect(ids(nextPlaces([dorm, lab, gym], trips, 1, null))).toEqual(["c", "a", "b"]);
  });

  it("leaves out the place you are at", () => {
    expect(ids(nextPlaces([dorm, lab], [], 18, { lat: 24.8001, lon: 120.9701 }))).toEqual(["b"]);
  });
});

const leg = (mode: Leg["mode"], start: string, end: string): Leg =>
  ({
    mode,
    from: { name: "a", lat: 0, lon: 0 },
    to: { name: "b", lat: 0, lon: 0 },
    start: { scheduled: start },
    end: { scheduled: end },
    durationSeconds: 60,
    distanceMeters: 100,
    realtime: "scheduled",
    rentedBike: false,
  }) as Leg;
const trip = (id: string, legs: Leg[]): Itinerary => ({
  id,
  start: legs[0]?.start.scheduled ?? "",
  end: legs.at(-1)?.end.scheduled ?? "",
  durationSeconds: 0,
  transfers: 0,
  walkDistanceMeters: 0,
  legs,
});

describe("leaveSoon", () => {
  const now = Date.parse("2026-11-17T08:00:00+08:00");
  it("picks the soonest arrival that has not left, and names its first ride", () => {
    const gone = trip("gone", [leg("WALK", "2026-11-17T07:50:00+08:00", "2026-11-17T07:55:00+08:00")]);
    const slow = trip("slow", [
      leg("WALK", "2026-11-17T08:02:00+08:00", "2026-11-17T08:06:00+08:00"),
      leg("BUS", "2026-11-17T08:06:00+08:00", "2026-11-17T08:50:00+08:00"),
    ]);
    const fast = trip("fast", [
      leg("WALK", "2026-11-17T08:04:00+08:00", "2026-11-17T08:08:00+08:00"),
      leg("RAIL", "2026-11-17T08:08:00+08:00", "2026-11-17T08:30:00+08:00"),
    ]);
    const r = leaveSoon([gone, slow, fast], now);
    expect(r?.itinerary.id).toBe("fast");
    expect(r?.leaveInMinutes).toBe(4);
    expect(r?.ride?.mode).toBe("RAIL");
  });

  it("is null when nothing leaves", () => {
    expect(leaveSoon([], now)).toBeNull();
  });
});
