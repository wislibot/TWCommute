import type { Itinerary, Leg, LegTime, Locale, PlaceInput, PlanRequestInput } from "@twc/contracts";
import { distanceMeters } from "./geo";
import type { SavedKind } from "./store";

/** Closer than this, you are already at the place: no trip to it. */
const THERE_METERS = 300;

/**
 * The rider's saved places in the order they most likely want to go next: mornings out (Work,
 * School, then Home), afternoons and evenings back (Home first). A place you are standing at is left
 * out. `hour` is Taipei's hour of the day.
 */
export function nextPlaces(
  saved: Partial<Record<SavedKind, PlaceInput>>,
  hour: number,
  here: { lat: number; lon: number } | null,
): SavedKind[] {
  const order: SavedKind[] = hour >= 4 && hour < 12 ? ["work", "school", "home"] : ["home", "work", "school"];
  return order.filter((k) => {
    const p = saved[k];
    return p !== undefined && !(here && distanceMeters(here, p) < THERE_METERS);
  });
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
