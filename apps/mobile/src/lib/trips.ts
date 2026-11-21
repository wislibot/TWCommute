import type { Itinerary, LegMode, PlaceInput, TrainClass } from "@twc/contracts";

/**
 * A trip the rider followed (Start on a route), kept only on this phone for the profile's history
 * and "Again". Never sent anywhere: an account syncs places, not where the rider went.
 */
export interface PastTrip {
  id: string;
  /** When the trip set off and arrived (epoch ms), as planned. */
  start: number;
  end: number;
  fromName: string;
  /** Where it went, to plan it again from wherever the rider is then. */
  to: PlaceInput;
  /** The rides on it, in order, for their plates (walks left out). */
  rides: Array<{ mode: LegMode; shortName?: string; trainClass?: TrainClass; color?: string }>;
}

export const MAX_PAST_TRIPS = 100;

/** The trip as the history keeps it. `to` is what the rider searched for, when known, for its name. */
export function pastTrip(itinerary: Itinerary, to: PlaceInput | null): PastTrip {
  const first = itinerary.legs[0];
  const last = itinerary.legs[itinerary.legs.length - 1];
  const end = last?.to;
  return {
    id: `${itinerary.id}:${itinerary.start}`,
    start: Date.parse(itinerary.start),
    end: Date.parse(itinerary.end),
    fromName: first?.from.name ?? "",
    to: to ?? { lat: end?.lat ?? 0, lon: end?.lon ?? 0, label: end?.name },
    rides: itinerary.legs
      .filter((l) => l.mode !== "WALK" && (l.route || l.mode === "BICYCLE"))
      .map((l) => ({
        mode: l.mode,
        shortName: l.route?.shortName,
        trainClass: l.route?.trainClass,
        color: l.route?.color,
      })),
  };
}

/** Newest first; starting the same trip again (same plan) replaces it rather than doubling it. */
export function addPastTrip(list: PastTrip[], trip: PastTrip): PastTrip[] {
  return [trip, ...list.filter((t) => t.id !== trip.id)].slice(0, MAX_PAST_TRIPS);
}

/** Taipei's calendar day of a moment, "2026-11-22", so a trip at 23:30 stays on its own day. */
export const taipeiDay = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei" }).format(ms);

/** The history in days, newest first, for section headers. */
export function byDay(list: PastTrip[]): Array<{ day: string; trips: PastTrip[] }> {
  const days: Array<{ day: string; trips: PastTrip[] }> = [];
  for (const trip of [...list].sort((a, b) => b.start - a.start)) {
    const day = taipeiDay(trip.start);
    const last = days[days.length - 1];
    if (last?.day === day) last.trips.push(trip);
    else days.push({ day, trips: [trip] });
  }
  return days;
}
