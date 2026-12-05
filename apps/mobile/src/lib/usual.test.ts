import type { Itinerary, Leg } from "@twc/contracts";
import { describe, expect, it } from "vitest";
import { complete, firm, orderRoutes, usualFor, wayOf, wayToAsk, withStart, withUsual } from "./usual";
import planned from "./usual.fixture.json";

const day = "2026-12-03T";
const iso = (hm: string) => `${day}${hm}:00+08:00`;
const now = Date.parse(iso("08:00"));

const HOME = { name: "Home", lat: 25.048, lon: 121.517 };
const WORK = { name: "Work", lat: 25.033, lon: 121.565 };
const stop = (name: string, lat: number, lon: number) => ({
  name,
  lat,
  lon,
  stopId: `s:${name}`,
});
const MRT_IN = stop("Taipei Main", 25.0478, 121.517);
const MRT_OUT = stop("Taipei 101", 25.0331, 121.5637);
const BUS_IN = stop("Zhongxiao", 25.045, 121.52);
const BUS_OUT = stop("City Hall", 25.0405, 121.5655);

type Place = Leg["from"];
const leg = (mode: Leg["mode"], from: Place, to: Place, start: string, end: string, extra: Partial<Leg> = {}): Leg => ({
  mode,
  from,
  to,
  start: { scheduled: iso(start) },
  end: { scheduled: iso(end) },
  durationSeconds: (Date.parse(iso(end)) - Date.parse(iso(start))) / 1000,
  distanceMeters: 500,
  realtime: "scheduled",
  rentedBike: false,
  ...extra,
});
const trip = (id: string, legs: Leg[], walk = 500): Itinerary => ({
  id,
  start: (legs[0] as Leg).start.scheduled,
  end: (legs.at(-1) as Leg).end.scheduled,
  durationSeconds:
    (Date.parse((legs.at(-1) as Leg).end.scheduled) - Date.parse((legs[0] as Leg).start.scheduled)) / 1000,
  transfers: 0,
  walkDistanceMeters: walk,
  legs,
});

/** The metro: walk, Red line, walk. */
const metro = (id: string, start: string, board: string, off: string, end: string) =>
  trip(id, [
    leg("WALK", HOME, MRT_IN, start, board),
    leg("SUBWAY", MRT_IN, MRT_OUT, board, off, {
      route: { id: "trtc:Red", shortName: "淡水信義線" },
    }),
    leg("WALK", MRT_OUT, WORK, off, end),
  ]);
/** A bus: walk, the 669, walk. `live` gives it a live arrival. */
const bus = (id: string, start: string, board: string, off: string, end: string, live = false) =>
  trip(id, [
    leg("WALK", HOME, BUS_IN, start, board),
    leg("BUS", BUS_IN, BUS_OUT, board, off, {
      route: { id: "tw:TPE102780_0", shortName: "669" },
      realtime: live ? "live" : "scheduled",
    }),
    leg("WALK", BUS_OUT, WORK, off, end),
  ]);
/** A trip with its ride missing: two walks that do not meet. */
const gap = (id: string, start: string, end: string) =>
  trip(id, [leg("WALK", HOME, BUS_IN, start, "08:05"), leg("WALK", BUS_OUT, WORK, "08:14", end)]);

const usualWay = wayOf(metro("m", "08:02", "08:10", "08:25", "08:30"));

describe("wayOf, complete, firm", () => {
  it("names a way by its lines and boarding stops, whatever the departure", () => {
    expect(usualWay).toBe("SUBWAY:trtc:Red@s:Taipei Main");
    expect(wayOf(metro("later", "08:12", "08:20", "08:35", "08:40"))).toBe(usualWay);
    expect(wayOf(bus("b", "08:02", "08:06", "08:20", "08:25"))).not.toBe(usualWay);
  });
  it("counts every TRA train from a station as one way", () => {
    const train = (number: string) =>
      trip(number, [
        leg("RAIL", MRT_IN, MRT_OUT, "08:10", "08:20", {
          route: { id: `tw:TRA_${number}_0`, shortName: number },
        }),
      ]);
    expect(wayOf(train("102"))).toBe(wayOf(train("4022")));
  });
  it("sees a missing ride as two walks that do not meet", () => {
    expect(complete(gap("g", "08:00", "08:20"))).toBe(false);
    expect(complete(metro("m", "08:02", "08:10", "08:25", "08:30"))).toBe(true);
    // Two walks that do meet (a walk split at a station door) are a whole trip.
    expect(
      complete(trip("w", [leg("WALK", HOME, MRT_IN, "08:00", "08:05"), leg("WALK", MRT_IN, WORK, "08:05", "08:40")])),
    ).toBe(true);
  });
  it("trusts rail and live buses, not a bus on its timetable alone", () => {
    expect(firm(metro("m", "08:02", "08:10", "08:25", "08:30"))).toBe(true);
    expect(firm(bus("b", "08:02", "08:06", "08:20", "08:25"))).toBe(false);
    expect(firm(bus("b", "08:02", "08:06", "08:20", "08:25", true))).toBe(true);
    expect(firm(gap("g", "08:00", "08:20"))).toBe(false);
  });
});

describe("orderRoutes", () => {
  const m = metro("m", "08:02", "08:10", "08:25", "08:30");

  it("leads with what arrives first when there is no usual way", () => {
    const b = bus("b", "08:02", "08:06", "08:20", "08:25");
    const { rows, usualMissing } = orderRoutes([m, b], { now });
    expect(rows[0]).toMatchObject({ itinerary: b, tag: "arrivesFirst" });
    expect(usualMissing).toBe(false);
  });
  it("leads with what leaves latest for an arrive-by trip", () => {
    const early = metro("early", "07:40", "07:48", "08:03", "08:08");
    const { rows } = orderRoutes([early, m], {
      now: now - 3_600_000,
      arriveBy: true,
    });
    expect(rows[0]).toMatchObject({ itinerary: m, tag: "leavesLatest" });
  });
  it("leads with the usual way while it is within 2 minutes of the best", () => {
    const liveBus = bus("b", "08:02", "08:06", "08:23", "08:28", true);
    const { rows } = orderRoutes([liveBus, m], { now, usualWay });
    expect(rows[0]).toMatchObject({ itinerary: m, tag: "usual" });
    // 2 minutes sooner is not worth a claim: the bus is only marked as the shorter ride.
    expect(rows[1]).toMatchObject({ itinerary: liveBus, tag: "shortest" });
  });
  it("lets a firm route that is more than 2 minutes sooner lead, and says by how much", () => {
    const liveBus = bus("b", "08:02", "08:06", "08:14", "08:19", true);
    const { rows } = orderRoutes([m, liveBus], { now, usualWay });
    expect(rows[0]).toMatchObject({
      itinerary: liveBus,
      tag: "sooner",
      minutes: 11,
    });
    expect(rows[1]).toMatchObject({ itinerary: m, tag: "usual" });
  });
  it("gives no lead and no label to a gain that rests on a bus timetable", () => {
    const timetableBus = bus("b", "08:02", "08:06", "08:14", "08:19");
    const { rows } = orderRoutes([timetableBus, m], { now, usualWay });
    expect(rows[0]).toMatchObject({ itinerary: m, tag: "usual" });
    expect(rows.some((r) => r.tag === "sooner")).toBe(false);
  });
  it("never leads with, nor compares to, a trip with a ride missing", () => {
    const g = gap("g", "08:00", "08:20");
    expect(orderRoutes([g, m], { now }).rows[0]).toMatchObject({
      itinerary: m,
      tag: "arrivesFirst",
    });
    expect(orderRoutes([g, m], { now, usualWay }).rows[0]).toMatchObject({
      itinerary: m,
      tag: "usual",
    });
  });
  it("gives no reason to a trip with a ride missing, even when it is all there is", () => {
    const { rows } = orderRoutes([gap("g", "08:00", "08:20"), gap("h", "08:01", "08:21")], { now });
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.tag === undefined)).toBe(true);
  });
  it("says so when the usual way is not among the routes", () => {
    const b = bus("b", "08:02", "08:06", "08:20", "08:25");
    const { rows, usualMissing } = orderRoutes([b], { now, usualWay });
    expect(usualMissing).toBe(true);
    expect(rows[0]).toMatchObject({ itinerary: b, tag: "arrivesFirst" });
  });
  it("takes the usual way's next run when one has already left", () => {
    const gone = metro("gone", "07:50", "07:58", "08:13", "08:18");
    const { rows } = orderRoutes([gone, m], { now, usualWay });
    expect(rows[0]).toMatchObject({ itinerary: m, tag: "usual" });
  });
  it("marks the shortest and the least walking when they are not the lead", () => {
    const short = trip(
      "short",
      [leg("WALK", HOME, BUS_IN, "08:20", "08:22"), leg("WALK", BUS_IN, WORK, "08:22", "08:40")],
      100,
    );
    const { rows } = orderRoutes([m, short], { now });
    expect(rows[0]).toMatchObject({ itinerary: m, tag: "arrivesFirst" });
    expect(rows[1]).toMatchObject({ itinerary: short, tag: "shortest" });
  });
  it("adds the usual way's best run from the planner's next page, and only a whole one", () => {
    const b = bus("b", "08:02", "08:06", "08:20", "08:25");
    const next = [metro("m2", "08:12", "08:20", "08:35", "08:40"), m, gap("g", "08:01", "08:21")];
    const its = withUsual([b], next, usualWay);
    expect(its.map((it) => it.id)).toEqual(["b", "m"]);
    const { rows, usualMissing } = orderRoutes(its, { now, usualWay });
    expect(usualMissing).toBe(false);
    expect(rows[0]).toMatchObject({ itinerary: m, tag: "usual" });
    // Not on the next page either: the answers stay as they were, and the screen says so.
    expect(withUsual([b], [gap("g", "08:00", "08:20")], usualWay)).toEqual([b]);
    // Arriving by a time: the run that leaves latest.
    expect(withUsual([b], next, usualWay, true).at(-1)?.id).toBe("m2");
  });
  it("lets the fastest lead over a usual run found only on the planner's next page", () => {
    const timetableBus = bus("b", "08:02", "08:06", "08:14", "08:19");
    // On the first page the usual way leads: the bus is sooner by its timetable alone.
    expect(orderRoutes([timetableBus, m], { now, usualWay }).rows[0]).toMatchObject({ itinerary: m, tag: "usual" });
    // Found only on the next page and 11 min behind: the fastest leads, with no claim, the usual way right after.
    const { rows } = orderRoutes([timetableBus, m], { now, usualWay, furtherId: m.id });
    expect(rows[0]).toMatchObject({ itinerary: timetableBus, tag: "arrivesFirst" });
    expect(rows[1]).toMatchObject({ itinerary: m, tag: "usual" });
    // Within 2 minutes of the fastest it still leads.
    const close = bus("c", "08:02", "08:06", "08:24", "08:29");
    expect(orderRoutes([close, m], { now, usualWay, furtherId: m.id }).rows[0]).toMatchObject({
      itinerary: m,
      tag: "usual",
    });
  });
  it("is empty for no routes", () => {
    expect(orderRoutes([], { now, usualWay })).toEqual({
      rows: [],
      usualMissing: false,
    });
  });
});

// Two of the 320 planner answers the rule was replayed over (legs trimmed to what the rule reads).
describe("on real planner answers", () => {
  const answer = (name: string) => {
    const a = planned.find((p) => p.name === name) as (typeof planned)[number];
    return {
      its: a.itineraries as unknown as Itinerary[],
      at: Date.parse(a.now),
      usualWay: a.usualWay,
    };
  };

  it("keeps the usual way in the lead when buses are sooner by their timetable alone", () => {
    const { its, at, usualWay } = answer("banqiao-neihu_thu_am_0740");
    const { rows, usualMissing } = orderRoutes(its, { now: at, usualWay });
    expect(usualMissing).toBe(false);
    expect(rows[0]?.tag).toBe("usual");
    // Two buses arrive 23 min sooner on paper: shown, never claimed.
    expect(rows.some((r) => r.tag === "sooner")).toBe(false);
    // One answer has its ride missing: it gets no reason, and a Start on it is not noted.
    const gaps = rows.filter((r) => !complete(r.itinerary));
    expect(gaps).toHaveLength(1);
    expect(gaps[0]?.tag).toBeUndefined();
    expect(
      withStart([], (gaps[0] as (typeof gaps)[number]).itinerary, "work", {
        lat: 25.03,
        lon: 121.47,
      }),
    ).toHaveLength(0);
  });
  it("lets a route on rails lead when it is more than 2 minutes sooner, and says by how much", () => {
    const { its, at, usualWay } = answer("dorm-work_thu_pm_1800");
    const { rows } = orderRoutes(its, { now: at, usualWay });
    expect(rows[0]).toMatchObject({ tag: "sooner", minutes: 5 });
    expect(firm((rows[0] as (typeof rows)[number]).itinerary)).toBe(true);
    expect(rows[1]?.tag).toBe("usual");
    expect(rows.filter((r) => !complete(r.itinerary)).every((r) => r.tag === undefined)).toBe(true);
  });
});

describe("learning the usual way", () => {
  const from = { lat: 25.048, lon: 121.517 };
  const run = (n: number) => metro(`m${n}`, `08:0${n}`, `08:1${n}`, `08:2${n}`, `08:3${n}`);

  it("asks after three Starts on one way, once", () => {
    let starts = withStart([], run(1), "work", from);
    starts = withStart(starts, run(2), "work", from);
    expect(wayToAsk(starts, [], [], "work", from)).toBeNull();
    starts = withStart(starts, run(3), "work", from);
    expect(wayToAsk(starts, [], [], "work", from)).toBe(usualWay);
    // Answered, either way: not asked again.
    expect(wayToAsk(starts, [], [`work|${usualWay}`], "work", from)).toBeNull();
    // Kept: it is the usual way now, nothing to ask.
    expect(wayToAsk(starts, [{ placeId: "work", from, way: usualWay }], [], "work", from)).toBeNull();
  });
  it("counts the same departure once, however often it is started", () => {
    let starts = withStart([], run(1), "work", from);
    starts = withStart(starts, run(1), "work", from);
    starts = withStart(starts, run(1), "work", from);
    expect(starts).toHaveLength(1);
  });
  it("never learns from a trip with a ride missing", () => {
    expect(withStart([], gap("g", "08:00", "08:20"), "work", from)).toHaveLength(0);
  });
  it("keeps trips from somewhere else apart", () => {
    const far = { lat: 25.08, lon: 121.57 };
    let starts = withStart([], run(1), "work", from);
    starts = withStart(starts, run(2), "work", from);
    starts = withStart(starts, run(3), "work", far);
    expect(wayToAsk(starts, [], [], "work", from)).toBeNull();
    expect(usualFor([{ placeId: "work", from, way: usualWay }], "work", far)).toBeUndefined();
    expect(
      usualFor([{ placeId: "work", from, way: usualWay }], "work", {
        lat: 25.0485,
        lon: 121.5175,
      }),
    ).toBeDefined();
  });
});
