import { toTaipeiIso } from "./time";

/**
 * When a trip is for: leaving now, leaving at or arriving by a time, or the last way there tonight
 * (an arrive-by at the end of the service night, so the planner answers with what leaves latest).
 */
export type When = { kind: "now" } | { kind: "depart" | "arrive" | "last"; time: string };

const MINUTE = 60_000;
const DAY = 86_400_000;
/** The days the day wheel offers: today and the 13 after it. */
export const WHEEL_DAYS = 14;
/** The minute wheel moves in fives. */
export const MINUTE_STEP = 5;

/** Taipei's calendar day of an instant, counted in days (Taipei has no daylight saving time). */
const taipeiDay = (ms: number) => Math.floor((ms + 8 * 3_600_000) / DAY);

/** How many days after today (in Taipei) a time falls: 0 today, 1 tomorrow. */
export function dayOffset(iso: string, now: number): number {
  return taipeiDay(Date.parse(iso)) - taipeiDay(now);
}

/** A time as the wheels show it: the day after today, the hour, and the minute's step (rounded up to it). */
export function toWheels(iso: string, now: number): { day: number; hour: number; minute: number } {
  const step = MINUTE_STEP * MINUTE;
  const at = Math.ceil(Date.parse(iso) / step) * step;
  const local = new Date(at + 8 * 3_600_000);
  return {
    day: Math.min(WHEEL_DAYS - 1, Math.max(0, taipeiDay(at) - taipeiDay(now))),
    hour: local.getUTCHours(),
    minute: local.getUTCMinutes() / MINUTE_STEP,
  };
}

/** The time the wheels stand on, as the API wants it. */
export function fromWheels(wheels: { day: number; hour: number; minute: number }, now: number): string {
  const midnight = (taipeiDay(now) + wheels.day) * DAY - 8 * 3_600_000;
  return toTaipeiIso(new Date(midnight + wheels.hour * 3_600_000 + wheels.minute * MINUTE_STEP * MINUTE));
}

/**
 * Where the wheels open: "Depart at" on now, rounded up to five minutes; "Arrive by" on the next
 * full hour, the likeliest deadline.
 */
export function opensOn(kind: "depart" | "arrive", now: number): string {
  const step = (kind === "arrive" ? 60 : MINUTE_STEP) * MINUTE;
  return toTaipeiIso(new Date((Math.floor(now / step) + 1) * step));
}

/** Arriving on a later day, the wheels stand on this hour: a morning. "An hour from now" means nothing there. */
const LATER_DAY_HOUR = 9;

/**
 * The wheels after the day wheel is turned to `day`. Until the rider has turned the hour or the minutes
 * themselves (`untouched`), an arrival on a later day stands on 09:00, and back on the first day on the
 * next full hour again. A time the rider set stays as it is.
 */
export function turnDay(
  wheels: ReturnType<typeof toWheels>,
  day: number,
  kind: "depart" | "arrive",
  untouched: boolean,
  now: number,
): ReturnType<typeof toWheels> {
  if (!untouched || kind !== "arrive") return { ...wheels, day };
  const opening = toWheels(opensOn("arrive", now), now);
  return day > opening.day ? { day, hour: LATER_DAY_HOUR, minute: 0 } : opening;
}

/** When the first rides of a day are running: the next 04:30 in Taipei. A plan from then finds the first trip. */
export function firstTime(now: number): string {
  const start = taipeiDay(now) * DAY - 8 * 3_600_000 + 4.5 * 3_600_000;
  return toTaipeiIso(new Date(start > now ? start : start + DAY));
}

/** The end of tonight's service: the next 04:00 in Taipei. Arriving by then is the last way there. */
export function lastTime(now: number): string {
  const four = taipeiDay(now) * DAY - 8 * 3_600_000 + 4 * 3_600_000;
  return toTaipeiIso(new Date(four > now ? four : four + DAY));
}
