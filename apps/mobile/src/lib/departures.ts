import type { Departure, Leg, StopSummary } from "@twc/contracts";
import { distanceMeters } from "./geo";

/** Nearby stops sharing a name (a bus stop's two directions, a station's platforms), as one place. */
export interface StopGroup {
  name: string;
  nameEn?: string;
  /** The nearest stop's position, where the place's pin goes. */
  lat: number;
  lon: number;
  distanceMeters?: number;
  ids: string[];
  modes: StopSummary["modes"];
  /** The way its buses drive off (degrees from north), when every pole of this name here agrees. */
  bearing?: number;
}

/**
 * Group nearby stops by name, nearest first, keeping at most `maxIds` stop ids in all so the home
 * screen asks for a bounded number of departure boards, and at most `perPlace` per place: a bus pole
 * with a stop per route must not use up the boards of the metro station beside it.
 */
export function groupStopsByName(stops: readonly StopSummary[], maxIds: number, perPlace = maxIds): StopGroup[] {
  const groups: StopGroup[] = [];
  // Places whose poles drive off different ways: both sides of a street under one name.
  const mixed = new Set<StopGroup>();
  let ids = 0;
  for (const s of stops) {
    if (ids >= maxIds) break;
    const group = groups.find((g) => g.name === s.name);
    if (group) {
      if (s.bearing !== undefined && !mixed.has(group)) {
        if (group.bearing === undefined) group.bearing = s.bearing;
        else if (group.bearing !== s.bearing) {
          group.bearing = undefined;
          mixed.add(group);
        }
      }
      if (group.ids.length >= perPlace) continue;
      group.ids.push(s.id);
      for (const m of s.modes) if (!group.modes.includes(m)) group.modes.push(m);
    } else {
      groups.push({
        name: s.name,
        nameEn: s.nameEn,
        lat: s.lat,
        lon: s.lon,
        distanceMeters: s.distanceMeters,
        ids: [s.id],
        modes: [...s.modes],
        ...(s.bearing !== undefined && { bearing: s.bearing }),
      });
    }
    ids++;
  }
  return groups;
}

/**
 * A place tapped on a map, with how far it is from the rider: the walk, when it is one of the stops
 * around them (`around`, as Home lists them), else the straight line; nothing without the rider's
 * position. The map's own record of it is measured from the middle of the map, if at all.
 */
export function placeFrom(
  place: StopGroup,
  rider: { lat: number; lon: number } | null | undefined,
  around: readonly StopSummary[],
): StopGroup {
  if (!rider) return { ...place, distanceMeters: undefined };
  const same = around.find((s) => s.name === place.name && distanceMeters(s, place) < 30);
  return { ...place, distanceMeters: same?.distanceMeters ?? distanceMeters(rider, place) };
}

/**
 * The places Home shows: the nearest of each kind first (a metro station behind two bus poles still
 * makes it), then the nearest of the rest, up to `max`, in distance order.
 */
export function pickPlaces(groups: readonly StopGroup[], max: number): StopGroup[] {
  const firstOfKind = groups.filter((g, i) => groups.findIndex((o) => o.modes[0] === g.modes[0]) === i);
  const picked = [...firstOfKind, ...groups.filter((g) => !firstOfKind.includes(g))].slice(0, max);
  return groups.filter((g) => picked.includes(g));
}

/** When a departure leaves: the live prediction when there is one, else the (estimated) timetable. */
export function departureTime(d: Departure): number {
  if (d.live && d.live.etaSeconds !== null) return Date.parse(d.live.asOf) + d.live.etaSeconds * 1000;
  return Date.parse(d.estimated ?? d.scheduled);
}

/** Whole minutes from now, never negative. */
export function minutesFromNow(d: Departure, now: number): number {
  return Math.max(0, Math.round((departureTime(d) - now) / 60_000));
}

/**
 * The next departure of each route and direction, soonest first, at most `max`: what a rider
 * scanning a stop needs, as in Transit and Citymapper.
 */
export function nextByRoute(departures: readonly Departure[], now: number, max: number): Departure[] {
  const seen = new Set<string>();
  const out: Departure[] = [];
  const upcoming = departures
    .filter((d) => departureTime(d) >= now - 60_000)
    .sort((a, b) => departureTime(a) - departureTime(b));
  for (const d of upcoming) {
    const key = `${d.routeShortName ?? d.routeId}|${d.headsign ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(d);
    if (out.length === max) break;
  }
  return out;
}

/**
 * Where a departure's vehicle is on its line (`Departure.line`), as a fractional stop index: the
 * boarding stop's index once it is due or when the trip starts there, -1 when it has not reached the first stop shown, null without
 * a line. The trip's timetabled gaps between stops are shifted to the live (or estimated) time.
 */
export function vehicleAt(d: Departure, now: number): number | null {
  if (!d.line) return null;
  const { stops, boardIndex } = d.line;
  const due = departureTime(d);
  // The trip starts here: the vehicle waits at your stop, it is not coming from anywhere.
  if (now >= due || boardIndex === 0) return boardIndex;
  for (let i = boardIndex; i > 0; i--) {
    const from = due + (stops[i - 1]?.offsetSeconds ?? 0) * 1000;
    const to = due + (stops[i]?.offsetSeconds ?? 0) * 1000;
    if (now >= from) return i - 1 + (to > from ? (now - from) / (to - from) : 1);
  }
  return -1;
}

/** A route and direction at a stop: what the home screen and a stop's board draw as one card. */
export function routeKey(d: Departure): string {
  return `${d.routeShortName ?? d.routeId}|${d.headsign ?? ""}`;
}

/**
 * When the vehicle a trip leg rides leaves its first stop, from the stop's live board: the same
 * route, the departure nearest the planned one. Undefined when the board has nothing close.
 */
export function legDeparture(departures: readonly Departure[] | undefined, leg: Leg): number | undefined {
  const planned = Date.parse(leg.start.estimated ?? leg.start.scheduled);
  let best: number | undefined;
  for (const d of departures ?? []) {
    if (!leg.route || d.routeId !== leg.route.id) continue;
    const at = departureTime(d);
    // A bus more than 20 min off the plan is another trip.
    if (Math.abs(at - planned) > 20 * 60_000) continue;
    if (best === undefined || Math.abs(at - planned) < Math.abs(best - planned)) best = at;
  }
  return best;
}
