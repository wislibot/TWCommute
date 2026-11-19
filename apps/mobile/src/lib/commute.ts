import type { Itinerary, Leg, LegTime, Locale, PlaceInput, PlanRequestInput } from "@twc/contracts";
import { distanceMeters } from "./geo";
import type { PlaceTrip, SavedPlace } from "./store";

/** Closer than this, you are already at the place: no trip to it. */
const THERE_METERS = 300;

/** Hours apart on the clock, so 23:00 and 01:00 are 2 apart. */
const hoursApart = (a: number, b: number) => Math.min(Math.abs(a - b), 24 - Math.abs(a - b));

/**
 * The rider's saved places in the order they most likely want to go next. Places are named freely
 * ("家", "Dorm"), so the order comes from the rider's own trips: the place they most often set off
 * to within 2 hours of this time of day comes first, then the rest in their saved order. A place you
 * are standing at is left out. `hour` is Taipei's hour of the day; nothing leaves the phone.
 */
export function nextPlaces(
  saved: readonly SavedPlace[],
  trips: readonly PlaceTrip[],
  hour: number,
  here: { lat: number; lon: number } | null,
): SavedPlace[] {
  const habit = (id: string) => trips.filter((t) => t.id === id && hoursApart(t.hour, hour) <= 2).length;
  return saved
    .filter((p) => !(here && distanceMeters(here, p) < THERE_METERS))
    .map((p, i) => ({ p, i, n: habit(p.id) }))
    .sort((a, b) => b.n - a.n || a.i - b.i)
    .map(({ p }) => p);
}

/** A trip from where you are to a saved place, leaving now. */
export function tripTo(
  place: PlaceInput,
  from: PlaceInput,
  extras: { locale: Locale; tpassId: string | null; bikeShare: boolean },
): PlanRequestInput {
  return {
    from,
    to: place,
    vias: [],
    arriveBy: false,
    bikeShare: extras.bikeShare,
    locale: extras.locale,
    ...(extras.tpassId ? { tpassId: extras.tpassId } : {}),
  };
}

const at = (t: LegTime) => Date.parse(t.estimated ?? t.scheduled);

/**
 * What the next-trip card says about the soonest way there: how many minutes until you must leave
 * (0 = now), the first ride you take, and when you arrive. Null when no option leaves from now on.
 */
export function leaveSoon(
  itineraries: readonly Itinerary[],
  now: number,
): { leaveInMinutes: number; ride: Leg | undefined; arrive: string; itinerary: Itinerary } | null {
  const upcoming = itineraries
    .filter((it) => it.legs[0] && at(it.legs[0].start) >= now - 60_000)
    .sort((a, b) => Date.parse(a.end) - Date.parse(b.end));
  const best = upcoming[0];
  const first = best?.legs[0];
  if (!best || !first) return null;
  return {
    leaveInMinutes: Math.max(0, Math.round((at(first.start) - now) / 60_000)),
    ride: best.legs.find((l) => l.mode !== "WALK" && l.mode !== "BICYCLE") ?? best.legs[0],
    arrive: best.end,
    itinerary: best,
  };
}
