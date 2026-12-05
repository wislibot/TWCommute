import { describe, expect, it } from "vitest";
import { dayOffset, firstTime, fromWheels, lastTime, opensOn, toWheels, turnDay } from "./when";

// Wed 2 Dec 2026, 08:32 in Taipei.
const now = Date.parse("2026-12-02T08:32:10+08:00");

describe("when", () => {
  it("opens Depart at on now, rounded up to five minutes", () => {
    expect(opensOn("depart", now)).toBe("2026-12-02T08:35:00+08:00");
    expect(opensOn("depart", Date.parse("2026-12-02T08:35:00+08:00"))).toBe("2026-12-02T08:40:00+08:00");
  });
  it("opens Arrive by on the next full hour", () => {
    expect(opensOn("arrive", now)).toBe("2026-12-02T09:00:00+08:00");
    expect(opensOn("arrive", Date.parse("2026-12-02T23:10:00+08:00"))).toBe("2026-12-03T00:00:00+08:00");
  });
  it("turns a time into wheel positions and back", () => {
    const wheels = toWheels("2026-12-03T09:00:00+08:00", now);
    expect(wheels).toEqual({ day: 1, hour: 9, minute: 0 });
    expect(fromWheels(wheels, now)).toBe("2026-12-03T09:00:00+08:00");
    expect(fromWheels({ day: 0, hour: 23, minute: 11 }, now)).toBe("2026-12-02T23:55:00+08:00");
  });
  it("rounds a minute between steps up, across the hour and the day", () => {
    expect(toWheels("2026-12-02T08:32:00+08:00", now)).toEqual({ day: 0, hour: 8, minute: 7 });
    expect(toWheels("2026-12-02T23:58:00+08:00", now)).toEqual({ day: 1, hour: 0, minute: 0 });
  });
  it("counts days in Taipei, not in UTC", () => {
    // 00:30 in Taipei is still the day before in UTC.
    expect(dayOffset("2026-12-03T00:30:00+08:00", now)).toBe(1);
    expect(dayOffset("2026-12-02T23:59:00+08:00", now)).toBe(0);
  });
  it("opens an arrival on a later day at 09:00, until the rider sets the hour", () => {
    const at = Date.parse("2026-12-03T15:15:00+08:00");
    const opening = toWheels(opensOn("arrive", at), at);
    expect(opening).toEqual({ day: 0, hour: 16, minute: 0 });
    expect(turnDay(opening, 1, "arrive", true, at)).toEqual({ day: 1, hour: 9, minute: 0 });
    // Back to today: the next full hour again, not a 09:00 that has passed.
    expect(turnDay({ day: 1, hour: 9, minute: 0 }, 0, "arrive", true, at)).toEqual(opening);
    // An hour the rider set, and a departure, keep their time.
    expect(turnDay({ day: 0, hour: 18, minute: 6 }, 1, "arrive", false, at)).toEqual({ day: 1, hour: 18, minute: 6 });
    expect(turnDay({ day: 0, hour: 15, minute: 4 }, 1, "depart", true, at)).toEqual({ day: 1, hour: 15, minute: 4 });
    // Late at night the next full hour is already tomorrow: that day keeps it.
    const late = Date.parse("2026-12-03T23:30:00+08:00");
    expect(turnDay({ day: 1, hour: 0, minute: 0 }, 2, "arrive", true, late)).toEqual({ day: 2, hour: 9, minute: 0 });
    expect(turnDay({ day: 2, hour: 9, minute: 0 }, 1, "arrive", true, late)).toEqual({ day: 1, hour: 0, minute: 0 });
  });
  it("looks for the first trip from the next 04:30", () => {
    expect(firstTime(Date.parse("2026-12-03T02:27:00+08:00"))).toBe("2026-12-03T04:30:00+08:00");
    expect(firstTime(Date.parse("2026-12-02T23:50:00+08:00"))).toBe("2026-12-03T04:30:00+08:00");
  });
  it("puts the end of tonight's service at the next 04:00", () => {
    expect(lastTime(now)).toBe("2026-12-03T04:00:00+08:00");
    expect(lastTime(Date.parse("2026-12-03T01:20:00+08:00"))).toBe("2026-12-03T04:00:00+08:00");
  });
});
