import type { RouteVehicle } from "@twc/contracts";
import { describe, expect, it } from "vitest";
import { awaited, nextWaitCue, waitMoment } from "./wait-cues";

const v = (progress: number, plate?: string) => ({ progress, plate, live: true }) as RouteVehicle;

describe("awaited", () => {
  it("picks the nearest vehicle still before the rider's stop", () => {
    const route = { you: 5, vehicles: [v(1.2, "A"), v(4.4, "KKA-7735"), v(6, "past")] };
    const a = awaited(route);
    expect(a?.plate).toBe("KKA-7735");
    expect(a?.away).toBeCloseTo(0.6);
  });
  it("counts a vehicle just past the stop as at the stop", () => {
    expect(awaited({ you: 5, vehicles: [v(5.03)] })?.away).toBe(0);
  });
  it("is null without the rider's stop or a vehicle before it", () => {
    expect(awaited({ you: undefined, vehicles: [v(1)] })).toBeNull();
    expect(awaited({ you: 2, vehicles: [v(3)] })).toBeNull();
  });
});

describe("waitMoment", () => {
  const now = 1_000_000;
  it("uses the live vehicle: one stop away, then here early enough to wave a bus down", () => {
    expect(waitMoment({ now, away: 2.5, bus: true })).toBeNull();
    expect(waitMoment({ now, away: 0.9, bus: true })).toBe("approach");
    expect(waitMoment({ now, away: 0.3, bus: true })).toBe("arrive");
    expect(waitMoment({ now, away: 0.3, bus: false })).toBe("approach");
    expect(waitMoment({ now, away: 0.05, bus: false })).toBe("arrive");
  });
  it("falls back to the departure time without a vehicle", () => {
    expect(waitMoment({ now, departAt: now + 300_000, bus: true })).toBeNull();
    expect(waitMoment({ now, departAt: now + 100_000, bus: true })).toBe("approach");
    expect(waitMoment({ now, departAt: now + 50_000, bus: true })).toBe("arrive");
    expect(waitMoment({ now, departAt: now + 50_000, bus: false })).toBe("approach");
    expect(waitMoment({ now, departAt: now + 20_000, bus: false })).toBe("arrive");
    expect(waitMoment({ now, bus: true })).toBeNull();
  });
});

describe("nextWaitCue", () => {
  it("plays each moment once, and never 'one stop away' after 'here'", () => {
    expect(nextWaitCue("approach", new Set())).toBe("approach");
    expect(nextWaitCue("approach", new Set(["approach"]))).toBeNull();
    expect(nextWaitCue("arrive", new Set(["approach"]))).toBe("arrive");
    expect(nextWaitCue("approach", new Set(["arrive"]))).toBeNull();
    expect(nextWaitCue(null, new Set())).toBeNull();
  });
});
