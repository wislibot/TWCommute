import type { Itinerary, Leg } from "@twc/contracts";
import { describe, expect, it } from "vitest";
import { leaveSoon, nextPlaces } from "./commute";

const home = { lat: 24.8, lon: 120.97, label: "Home" };
const work = { lat: 24.78, lon: 121.0, label: "Work" };
const school = { lat: 24.79, lon: 120.99, label: "School" };

describe("nextPlaces", () => {
  it("goes out in the morning and back home later", () => {
    expect(nextPlaces({ home, work, school }, 8, null)).toEqual(["work", "school", "home"]);
    expect(nextPlaces({ home, work, school }, 18, null)).toEqual(["home", "work", "school"]);
    expect(nextPlaces({ home, work }, 1, null)).toEqual(["home", "work"]);
  });

  it("leaves out the place you are at", () => {
    expect(nextPlaces({ home, work }, 18, { lat: 24.8001, lon: 120.9701 })).toEqual(["work"]);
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
