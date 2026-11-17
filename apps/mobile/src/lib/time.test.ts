import { describe, expect, it } from "vitest";
import { nextTime } from "./time";

describe("nextTime", () => {
  const at = (iso: string) => Date.parse(iso);
  it("keeps a time still to come today", () => {
    expect(nextTime("15:00", false, at("2026-11-16T10:00:00+08:00"))).toBe("2026-11-16T15:00:00+08:00");
  });
  it("reads an hour already past as this evening, then as tomorrow", () => {
    expect(nextTime("08:30", false, at("2026-11-16T10:00:00+08:00"))).toBe("2026-11-16T20:30:00+08:00");
    expect(nextTime("08:30", false, at("2026-11-16T21:00:00+08:00"))).toBe("2026-11-17T08:30:00+08:00");
    expect(nextTime("14:00", false, at("2026-11-16T15:00:00+08:00"))).toBe("2026-11-17T14:00:00+08:00");
  });
  it("uses tomorrow when the rider says so", () => {
    expect(nextTime("08:00", true, at("2026-11-16T23:30:00+08:00"))).toBe("2026-11-17T08:00:00+08:00");
  });
});
