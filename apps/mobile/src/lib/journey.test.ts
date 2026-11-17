import type { Itinerary } from "@twc/contracts";
import { describe, expect, it } from "vitest";
import {
  advance,
  type Fix,
  type JourneyEvent,
  type JourneyState,
  legEnd,
  legStart,
  type PreparedLeg,
  prepare,
  rideLeft,
  skip,
  startJourney,
  tripDone,
} from "./journey";
import fixture from "./journey.fixture.json";
import { aheadLine } from "./walk";

// Real plans from OTP: walk → bus 182 (12 stops) → walk, and walk → TRA 2174 (3 stations) → walk.
const BUS = fixture.bus as unknown as Itinerary;
const RAIL = fixture.rail as unknown as Itinerary;

/** A point `along` meters down a leg. */
function at(p: PreparedLeg, along: number) {
  const [lon, lat] = aheadLine(p.path, Math.max(0, Math.min(along, p.path.distance)))[0] as [number, number];
  return { lat, lon };
}

/** A small, repeatable wobble, like GPS: up to `m` meters each way. */
function jitter(seed: number, m: number) {
  const r = (n: number) => (Math.sin(seed * 12.9898 + n * 78.233) * 43758.5453) % 1;
  return { dLat: (r(1) * m) / 111_320, dLon: (r(2) * m) / 101_000 };
}

interface Tick {
  now: number;
  fix: Fix | null;
}

/**
 * A rider doing the trip as planned: walking at 1.3 m/s, waiting at the stop, riding with the
 * vehicle by the timetable, then walking on. `lost` drops fixes (a tunnel, underground).
 */
function trace(legs: PreparedLeg[], opts: { lost?: (now: number) => boolean; wobble?: number } = {}): Tick[] {
  const ticks: Tick[] = [];
  let now = legStart(legs[0]?.leg as PreparedLeg["leg"]);
  let n = 0;
  const push = (pos: { lat: number; lon: number }, speed: number) => {
    n++;
    const w = jitter(n, opts.wobble ?? 0);
    const fix = {
      lat: pos.lat + w.dLat,
      lon: pos.lon + w.dLon,
      accuracy: Math.max(5, opts.wobble ?? 0),
      speed,
      time: now,
    };
    ticks.push({ now, fix: opts.lost?.(now) ? null : fix });
  };
  for (const p of legs) {
    if (p.leg.mode === "WALK") {
      for (let a = 0; a < p.path.distance; a += 1.3 * 3) {
        push(at(p, a), 1.3);
        now += 3000;
      }
      push(at(p, p.path.distance), 1.3);
      continue;
    }
    // Wait at the stop for the vehicle.
    const dep = legStart(p.leg);
    while (now < dep) {
      push(at(p, p.stopAt[0] ?? 0), 0);
      now += 5000;
    }
    // Ride with it, stop to stop by the timetable.
    const times = (p.leg.stops ?? []).map((s) => Date.parse(s.time as string));
    const end = legEnd(p.leg);
    let prev = at(p, 0);
    while (now < end) {
      let along = p.path.distance;
      for (let i = 1; i < times.length; i++) {
        const t0 = times[i - 1] as number;
        const t1 = times[i] as number;
        if (now <= t1) {
          const a0 = p.stopAt[i - 1] as number;
          along = a0 + (Math.max(0, now - t0) / Math.max(1, t1 - t0)) * ((p.stopAt[i] as number) - a0);
          break;
        }
      }
      const pos = at(p, along);
      const speed = Math.hypot((pos.lat - prev.lat) * 111_320, (pos.lon - prev.lon) * 101_000) / 5;
      prev = pos;
      push(pos, speed);
      now += 5000;
    }
    // Stopped at the last stop while the rider gets off.
    for (let i = 0; i < 4; i++) {
      push(at(p, p.path.distance), 0);
      now += 5000;
    }
  }
  return ticks;
}

function run(trip: Itinerary, ticks: Tick[], departAt?: number) {
  const legs = prepare(trip);
  let s = startJourney(legs, ticks[0]?.now ?? 0);
  const log: (JourneyEvent & { now: number })[] = [];
  const done: number[] = [];
  for (const t of ticks) {
    const r = advance(legs, s, t.fix, t.now, s.leg === 1 ? departAt : undefined);
    s = r.state;
    for (const e of r.events) log.push({ ...e, now: t.now });
    done.push(tripDone(legs, s));
  }
  return { legs, state: s, log, done };
}

const types = (log: { type: string }[]) => log.map((e) => e.type);
const FULL = ["legDone", "board", "getOffSoon", "getOffNow", "alight", "legDone", "legDone", "arrived"];

describe.each([
  ["bus", BUS],
  ["rail", RAIL],
])("following a real %s trip", (_, trip) => {
  const legs = prepare(trip);

  it("places every stop on the ride's line, in order", () => {
    const ride = legs[1] as PreparedLeg;
    expect(ride.stopAt.length).toBe(ride.leg.stops?.length);
    for (let i = 1; i < ride.stopAt.length; i++)
      expect(ride.stopAt[i] as number).toBeGreaterThan(ride.stopAt[i - 1] as number);
  });

  it("walks, boards, gets the get-off alerts in time, gets off and arrives", () => {
    const r = run(trip, trace(legs));
    expect(types(r.log)).toEqual(FULL);
    expect(r.state.stage).toBe("arrived");
    // "Next stop is yours" comes at least a minute before the vehicle reaches the last stop.
    const lastStop = Date.parse(legs[1]?.leg.stops?.at(-1)?.time as string);
    const soon = r.log.find((e) => e.type === "getOffSoon")?.now as number;
    expect(lastStop - soon).toBeGreaterThanOrEqual(60_000);
    // Boarding is seen within half a minute of the departure.
    const board = r.log.find((e) => e.type === "board")?.now as number;
    expect(board - legStart(legs[1]?.leg as PreparedLeg["leg"])).toBeLessThanOrEqual(30_000);
  });

  it("is not fooled by GPS wobble at the stop", () => {
    const r = run(trip, trace(legs, { wobble: 15 }));
    expect(types(r.log)).toEqual(FULL);
    const board = r.log.find((e) => e.type === "board")?.now as number;
    expect(board).toBeGreaterThanOrEqual(legStart(legs[1]?.leg as PreparedLeg["leg"]));
  });

  it("follows the timetable with no GPS for the whole ride (underground)", () => {
    const ride = legs[1]?.leg as PreparedLeg["leg"];
    const lost = (now: number) => now >= legStart(ride) - 120_000 && now <= legEnd(ride) + 90_000;
    const r = run(trip, trace(legs, { lost }));
    expect(types(r.log)).toEqual(FULL);
    const soon = r.log.find((e) => e.type === "getOffSoon")?.now as number;
    expect(soon).toBeLessThan(legEnd(ride));
  });

  it("waits for a late vehicle the app has a live time for, without calling it missed", () => {
    const late = 6 * 60_000;
    const shift = (iso: string) => new Date(Date.parse(iso) + late).toISOString();
    const lateTrip = {
      ...trip,
      legs: trip.legs.map((l, i) =>
        i === 0
          ? l
          : {
              ...l,
              start: { scheduled: shift(l.start.scheduled) },
              end: { scheduled: shift(l.end.scheduled) },
              ...(l.stops ? { stops: l.stops.map((s) => ({ ...s, time: shift(s.time as string) })) } : {}),
            },
      ),
    };
    const ticks = trace(prepare(lateTrip));
    const r = run(trip, ticks, legStart(legs[1]?.leg as PreparedLeg["leg"]) + late);
    expect(types(r.log)).toEqual(FULL);
    // Going by the plan alone, the same wait looks like a missed bus.
    expect(types(run(trip, ticks).log)).toContain("missed");
  });

  it("keeps counting with poor GPS on the ride", () => {
    const r = run(trip, trace(legs, { wobble: 30 }));
    expect(types(r.log)).toEqual(FULL);
  });

  it("only ever moves forward", () => {
    const r = run(trip, trace(legs, { wobble: 10 }));
    for (let i = 1; i < r.done.length; i++) expect(r.done[i] as number).toBeGreaterThanOrEqual(r.done[i - 1] as number);
    expect(r.done.at(-1)).toBe(1);
  });
});

describe("on the stop, not on board", () => {
  const legs = prepare(BUS);
  const ride = legs[1] as PreparedLeg;
  const stop = at(ride, ride.stopAt[0] ?? 0);

  it("says the bus was missed when the rider is still at the stop well after it left", () => {
    let s: JourneyState = { ...startJourney(legs, 0), leg: 1, stage: "wait" };
    const dep = legStart(ride.leg);
    const events: string[] = [];
    for (let now = dep - 60_000; now < dep + 6 * 60_000; now += 10_000) {
      const r = advance(legs, s, { ...stop, accuracy: 10, speed: 0, time: now }, now);
      s = r.state;
      events.push(...types(r.events));
    }
    expect(events).toEqual(["missed"]);
    expect(s.stage).toBe("wait");
  });

  it("lets the rider say they are on board, or skip a step", () => {
    const s = { ...startJourney(legs, 0), leg: 1, stage: "wait" as const };
    expect(skip(legs, s).stage).toBe("ride");
    expect(skip(legs, { ...s, stage: "ride" })).toMatchObject({ leg: 2, stage: "walk" });
  });

  it("counts stops down to the one to get off at", () => {
    expect(rideLeft(ride, 0).stops).toBe((ride.leg.stops?.length ?? 0) - 1);
    const left = rideLeft(ride, (ride.stopAt.at(-2) as number) + 40);
    expect(left.stops).toBe(1);
    expect(left.next?.name).toBe(ride.leg.stops?.at(-1)?.name);
  });
});
