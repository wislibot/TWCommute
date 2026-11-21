import { describe, expect, it } from "vitest";
import { nextWaitAd, WAIT_AD_START, type WaitAd, type WaitAdInput } from "./wait-ad";

const at = (now: number, over: Partial<WaitAdInput> = {}): WaitAdInput => ({
  waiting: true,
  meters: 20,
  speed: 0,
  leftMs: 8 * 60_000,
  now,
  ...over,
});
const run = (steps: WaitAdInput[], from: WaitAd = WAIT_AD_START) => steps.reduce(nextWaitAd, from);

describe("nextWaitAd", () => {
  it("shows after 10 s standing at the stop, not before", () => {
    expect(run([at(0), at(9_000)]).show).toBe(false);
    expect(run([at(0), at(10_000)]).show).toBe(true);
  });

  it("never shows while walking or away from the stop", () => {
    expect(run([at(0, { speed: 1.4 }), at(20_000, { speed: 1.4 })]).show).toBe(false);
    expect(run([at(0, { meters: 200 }), at(20_000, { meters: 200 })]).show).toBe(false);
    expect(run([at(0, { meters: null }), at(20_000, { meters: null })]).show).toBe(false);
    expect(run([at(0, { waiting: false }), at(20_000, { waiting: false })]).show).toBe(false);
  });

  it("starts the 10 s again after the rider moves", () => {
    expect(run([at(0), at(8_000, { speed: 1.2 }), at(12_000), at(20_000)]).show).toBe(false);
    expect(run([at(0), at(8_000, { speed: 1.2 }), at(12_000), at(22_000)]).show).toBe(true);
  });

  it("stays while the rider paces at the stop, hides once they walk away", () => {
    const shown = run([at(0), at(10_000)]);
    expect(nextWaitAd(shown, at(15_000, { speed: 1.3, meters: 70 })).show).toBe(true);
    expect(nextWaitAd(shown, at(15_000, { meters: 120 })).show).toBe(false);
  });

  it("leaves when the ride is arriving and never comes back for this ride", () => {
    const shown = run([at(0), at(10_000)]);
    const arriving = nextWaitAd(shown, at(15_000, { leftMs: 2 * 60_000 }));
    expect(arriving).toEqual({ show: false, stillSince: null, spent: true });
    expect(run([at(20_000, { leftMs: 5 * 60_000 }), at(40_000, { leftMs: 5 * 60_000 })], arriving).show).toBe(false);
  });

  it("does not show at all when the ride is already arriving", () => {
    expect(run([at(0, { leftMs: 120_000 }), at(20_000, { leftMs: 120_000 })]).show).toBe(false);
  });

  it("ends when boarding", () => {
    const shown = run([at(0), at(10_000)]);
    expect(nextWaitAd(shown, at(12_000, { waiting: false })).spent).toBe(true);
  });
});
