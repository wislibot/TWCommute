import { describe, expect, it } from "vitest";
import { BLOCK_MS, fareBlocks, NUDGE_MS, nudgeDue, rideClock } from "./bike-ride";

const min = 60_000;

describe("fareBlocks", () => {
  it("counts a started block as a whole one", () => {
    expect(fareBlocks(0)).toEqual({ blocks: 1, share: 0 });
    expect(fareBlocks(29 * min).blocks).toBe(1);
    expect(fareBlocks(30 * min).blocks).toBe(1);
    expect(fareBlocks(30 * min + 1).blocks).toBe(2);
    expect(fareBlocks(45 * min).share).toBeCloseTo(0.5);
  });
});

describe("nudgeDue", () => {
  it("nudges once per block, 25 minutes in", () => {
    expect(nudgeDue(24 * min, 0)).toBeNull();
    expect(nudgeDue(NUDGE_MS, 0)).toBe(1);
    expect(nudgeDue(27 * min, 1)).toBeNull();
    expect(nudgeDue(BLOCK_MS + 10 * min, 1)).toBeNull();
    expect(nudgeDue(BLOCK_MS + NUDGE_MS, 1)).toBe(2);
    expect(nudgeDue(-1, 0)).toBeNull();
  });
  it("catches up a nudge missed while the app slept", () => {
    expect(nudgeDue(BLOCK_MS + 26 * min, 0)).toBe(2);
  });
});

describe("rideClock", () => {
  it("reads like a stopwatch", () => {
    expect(rideClock(0)).toBe("0:00");
    expect(rideClock(26 * min + 10_000)).toBe("26:10");
    expect(rideClock(61 * min + 5_000)).toBe("1:01:05");
  });
});
