import type { Itinerary } from "@twc/contracts";
import { describe, expect, it } from "vitest";
import { addPastTrip, byDay, MAX_PAST_TRIPS, pastTrip, taipeiDay } from "./trips";

const place = (name: string, lat = 25.04, lon = 121.5) => ({ name, lat, lon });
const leg = (mode: string, from: string, to: string, route?: { shortName: string; color?: string }) =>
  ({
    mode,
    from: place(from),
    to: place(to, 25.03, 121.56),
    start: { scheduled: "" },
    end: { scheduled: "" },
    durationSeconds: 60,
    distanceMeters: 100,
    realtime: false,
    rentedBike: false,
    ...(route ? { route: { id: route.shortName, ...route } } : {}),
  }) as unknown as Itinerary["legs"][number];

const itinerary = (start: string, end: string): Itinerary => ({
  id: "it1",
  start,
  end,
  durationSeconds: 1440,
  transfers: 1,
  walkDistanceMeters: 300,
  legs: [
    leg("WALK", "Current location", "Taipei Main Station"),
    leg("SUBWAY", "Taipei Main Station", "Taipei 101", { shortName: "R", color: "E3002C" }),
    leg("WALK", "Taipei 101", "Taipei 101 Mall"),
  ],
});

describe("pastTrip", () => {
  it("keeps the rides, not the walks, and the place the rider searched for", () => {
    const to = { lat: 25.0339, lon: 121.5645, label: "Taipei 101" };
    const trip = pastTrip(itinerary("2026-11-22T08:12:00+08:00", "2026-11-22T08:36:00+08:00"), to);
    expect(trip.rides).toEqual([{ mode: "SUBWAY", shortName: "R", trainClass: undefined, color: "E3002C" }]);
    expect(trip.to).toBe(to);
    expect(trip.fromName).toBe("Current location");
    expect(trip.end - trip.start).toBe(24 * 60_000);
  });

  it("falls back to where the last leg ends when the destination is not known", () => {
    const trip = pastTrip(itinerary("2026-11-22T08:12:00+08:00", "2026-11-22T08:36:00+08:00"), null);
    expect(trip.to).toEqual({ lat: 25.03, lon: 121.56, label: "Taipei 101 Mall" });
  });
});

describe("addPastTrip", () => {
  const a = pastTrip(itinerary("2026-11-22T08:12:00+08:00", "2026-11-22T08:36:00+08:00"), null);
  it("puts the newest first and replaces the same trip started twice", () => {
    const b = { ...a, id: "b" };
    expect(addPastTrip(addPastTrip([], a), b).map((t) => t.id)).toEqual(["b", a.id]);
    expect(addPastTrip([b, a], a).map((t) => t.id)).toEqual([a.id, "b"]);
  });
  it(`keeps at most ${MAX_PAST_TRIPS}`, () => {
    let list = [a];
    for (let i = 0; i < MAX_PAST_TRIPS + 5; i++) list = addPastTrip(list, { ...a, id: String(i) });
    expect(list).toHaveLength(MAX_PAST_TRIPS);
  });
});

describe("byDay", () => {
  it("groups by Taipei's day, so 23:30 Taipei is not the next day in UTC", () => {
    const late = pastTrip(itinerary("2026-11-21T23:30:00+08:00", "2026-11-21T23:50:00+08:00"), null);
    const morning = pastTrip(itinerary("2026-11-22T08:12:00+08:00", "2026-11-22T08:36:00+08:00"), null);
    const early = pastTrip(itinerary("2026-11-21T07:00:00+08:00", "2026-11-21T07:20:00+08:00"), null);
    const days = byDay([
      { ...late, id: "late" },
      { ...early, id: "early" },
      { ...morning, id: "morning" },
    ]);
    expect(days.map((d) => [d.day, d.trips.map((t) => t.id)])).toEqual([
      ["2026-11-22", ["morning"]],
      ["2026-11-21", ["late", "early"]],
    ]);
    expect(taipeiDay(Date.parse("2026-11-21T16:30:00Z"))).toBe("2026-11-22");
  });
});
