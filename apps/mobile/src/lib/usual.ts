import type { Itinerary, LegTime } from "@twc/contracts";
import { distanceMeters } from "./geo";
import { rideKind } from "./modes";

/**
 * The rider's usual way to a saved place: which of the routes leads, and what each one is best at.
 * Pure, so the same rule runs in the app, in its tests and over saved planner answers.
 *
 * The usual way is a preference, not a saved route: every trip is planned fresh, the usual way leads
 * while it is about as good as the best, and the app says so when another way is sooner. It never
 * rests a claim on an itinerary with a ride missing, nor on a bus that has only its timetable.
 */

/** The usual way leads while it arrives within this many minutes of the best. */
export const LEAD_WITHIN_MINUTES = 2;
/** Starts on one way before the app asks whether it is the usual one. */
export const ASK_AFTER_STARTS = 3;
/** Starts from within this distance are the same trip; farther off is another trip to the same place. */
export const SAME_ORIGIN_METERS = 400;

type Point = { lat: number; lon: number };

/** A usual way: to which saved place, from about where, and the way itself (wayOf). */
export interface UsualWay {
  placeId: string;
  from: Point;
  way: string;
}
/** A trip started to a saved place. `key` is the departure, so starting the same one twice counts once. */
export interface StartNote extends UsualWay {
  key: string;
}

export type RouteTag =
  | "usual"
  | "sooner"
  | "arrivesFirst"
  | "leavesLatest"
  | "shortest"
  | "leastWalking"
  /** The first trip of the day, offered when nothing runs now (set by the routes screen, not by orderRoutes). */
  | "firstTrip";
export interface RouteRow {
  itinerary: Itinerary;
  tag?: RouteTag;
  /** With "sooner": how many minutes sooner than the usual way. */
  minutes?: number;
}

const at = (t: LegTime) => Date.parse(t.estimated ?? t.scheduled);
/** Whole minutes, as the clock times on screen: a difference never disagrees with the times beside it. */
const minute = (iso: string) => Math.floor(Date.parse(iso) / 60_000);

/**
 * No ride is missing. The router sometimes leaves one out, which shows as two walks in a row that
 * do not meet: the first ends at a stop, the next starts somewhere else, later.
 */
export function complete(it: Itinerary): boolean {
  return !it.legs.some((leg, i) => {
    const next = it.legs[i + 1];
    return leg.mode === "WALK" && next?.mode === "WALK" && distanceMeters(leg.to, next.from) > 30;
  });
}

/** Its times can carry a claim: complete, and no bus on it rests on the timetable alone. */
export function firm(it: Itinerary): boolean {
  return complete(it) && !it.legs.some((l) => (l.mode === "BUS" || l.mode === "COACH") && l.realtime !== "live");
}

/**
 * A way: its rides in order, each as its line and where you board, in ids so it reads the same in
 * every language. A TRA or HSR train's "line" is its train number, so all trains from a station are one.
 */
export function wayOf(it: Itinerary): string {
  return it.legs
    .filter((l) => l.mode !== "WALK")
    .map((l) => {
      const line = l.mode === "RAIL" ? (rideKind(l.mode, l.route?.id) ?? "") : (l.route?.id ?? "");
      return `${l.mode}:${line}@${l.from.stopId ?? l.from.name}`;
    })
    .join(">");
}

/** When an option's first ride leaves (the trip's start for a walk). */
function boardsAt(it: Itinerary): number {
  const ride = it.legs.find((l) => l.mode !== "WALK");
  return ride ? at(ride.start) : Date.parse(it.start);
}

/**
 * The routes in the order to show them, the lead first, each with what it is best at.
 *
 * - Of the routes still catchable and complete, the best one arrives first (leaves latest, for an
 *   arrive-by trip).
 * - With a usual way among them: it leads while it is within LEAD_WITHIN_MINUTES of the best firm
 *   route; otherwise that firm route leads and says how many minutes sooner it is. A route that is
 *   faster only by a bus timetable, or has a ride missing, neither takes the lead nor gets the label.
 * - `usualMissing`: there is a usual way and it is not among the routes.
 */
export function orderRoutes(
  itineraries: readonly Itinerary[],
  opts: {
    now: number;
    arriveBy?: boolean;
    usualWay?: string | null;
    /** The id of a usual-way run the planner gave only on its next page (lib/hooks usePlan). */
    furtherId?: string;
  },
): { rows: RouteRow[]; usualMissing: boolean } {
  if (itineraries.length === 0) return { rows: [], usualMissing: false };
  const catchable = itineraries.filter((it) => boardsAt(it) >= opts.now - 60_000);
  const inTime = catchable.length > 0 ? catchable : itineraries;
  const whole = inTime.filter(complete);
  const pool = whole.length > 0 ? whole : inTime;
  // Better first: for an arrive-by trip the one that lets you leave latest, else the one that arrives first.
  const better = (a: Itinerary, b: Itinerary) =>
    opts.arriveBy
      ? minute(b.start) - minute(a.start) || minute(a.end) - minute(b.end)
      : minute(a.end) - minute(b.end) || a.durationSeconds - b.durationSeconds;
  const best = [...pool].sort(better)[0] as Itinerary;
  const usual = opts.usualWay ? [...whole].filter((it) => wayOf(it) === opts.usualWay).sort(better)[0] : undefined;

  // A trip with a ride missing can still be all there is to show, but it is given no reason to trust it.
  let lead: RouteRow = complete(best)
    ? { itinerary: best, tag: opts.arriveBy ? "leavesLatest" : "arrivesFirst" }
    : { itinerary: best };
  if (usual) {
    const firmBest = pool.filter(firm).sort(better)[0];
    const gain = firmBest
      ? opts.arriveBy
        ? minute(firmBest.start) - minute(usual.start)
        : minute(usual.end) - minute(firmBest.end)
      : 0;
    lead =
      firmBest && firmBest !== usual && gain > LEAD_WITHIN_MINUTES
        ? { itinerary: firmBest, tag: "sooner", minutes: gain }
        : { itinerary: usual, tag: "usual" };
    // A run found only on the next page leads only while within 2 minutes of the best of all; otherwise
    // the best leads, with no claim about the usual way (the rider's choice, 3 Dec 2026).
    const behind = opts.arriveBy ? minute(best.start) - minute(usual.start) : minute(usual.end) - minute(best.end);
    if (lead.itinerary === usual && usual.id === opts.furtherId && behind > LEAD_WITHIN_MINUTES)
      lead = { itinerary: best, tag: opts.arriveBy ? "leavesLatest" : "arrivesFirst" };
  }

  const rest = itineraries.filter((it) => it !== lead.itinerary);
  const rows: RouteRow[] = [lead, ...rest.map((itinerary) => ({ itinerary }) as RouteRow)];
  // The usual way keeps its badge under a sooner route, and comes right after it.
  if (usual && lead.itinerary !== usual) {
    const i = rows.findIndex((r) => r.itinerary === usual);
    rows.splice(1, 0, { ...(rows.splice(i, 1)[0] as RouteRow), tag: "usual" });
  }
  // What else differs: the shortest ride, the least walking, when another route beats the lead on it.
  const untagged = rows.filter((r) => !r.tag && complete(r.itinerary));
  const shortest = [...untagged].sort((a, b) => a.itinerary.durationSeconds - b.itinerary.durationSeconds)[0];
  if (shortest && shortest.itinerary.durationSeconds <= lead.itinerary.durationSeconds - 60) shortest.tag = "shortest";
  const leastWalk = untagged
    .filter((r) => !r.tag)
    .sort((a, b) => a.itinerary.walkDistanceMeters - b.itinerary.walkDistanceMeters)[0];
  if (leastWalk && leastWalk.itinerary.walkDistanceMeters <= lead.itinerary.walkDistanceMeters - 100)
    leastWalk.tag = "leastWalking";
  return { rows, usualMissing: !!opts.usualWay && !usual };
}

/**
 * The planner's answers with the usual way's best run added from its next page (`more`), for when the
 * first page leaves the usual way out: the planner gives five answers, and on a quarter to a third of
 * weekday searches the usual way is not among them. Only a whole trip on that way is taken.
 */
export function withUsual(
  first: readonly Itinerary[],
  more: readonly Itinerary[],
  usualWay: string,
  arriveBy = false,
): Itinerary[] {
  const runs = more.filter((it) => complete(it) && wayOf(it) === usualWay);
  // The run that arrives first; for an arrive-by trip, the one that leaves latest.
  const best = runs.sort((a, b) => (arriveBy ? minute(b.start) - minute(a.start) : minute(a.end) - minute(b.end)))[0];
  return best ? [...first, best] : [...first];
}

const near = (a: Point, b: Point) => distanceMeters(a, b) <= SAME_ORIGIN_METERS;

/** The usual way to a saved place from about here, if the rider keeps one. */
export function usualFor(usuals: readonly UsualWay[], placeId: string, from: Point): UsualWay | undefined {
  return usuals.find((u) => u.placeId === placeId && near(u.from, from));
}

/**
 * The Starts with this one added, newest first. A trip with a ride missing is not a way anyone took,
 * and the same departure started again (stopped, started) is still one trip: both leave the list as it was.
 */
export function withStart(
  starts: readonly StartNote[],
  itinerary: Itinerary,
  placeId: string,
  from: Point,
): readonly StartNote[] {
  if (!complete(itinerary)) return starts;
  const key = `${itinerary.id}:${itinerary.start}`;
  if (starts.some((s) => s.key === key)) return starts;
  return [
    {
      placeId,
      from: { lat: from.lat, lon: from.lon },
      way: wayOf(itinerary),
      key,
    },
    ...starts,
  ].slice(0, 60);
}

/**
 * The way to ask about: one the rider started ASK_AFTER_STARTS times to this place from about here,
 * which is not their usual way already and was not asked about before (`asked` holds `place|way`).
 */
export function wayToAsk(
  starts: readonly StartNote[],
  usuals: readonly UsualWay[],
  asked: readonly string[],
  placeId: string,
  from: Point,
): string | null {
  const counts = new Map<string, number>();
  for (const s of starts)
    if (s.placeId === placeId && near(s.from, from)) counts.set(s.way, (counts.get(s.way) ?? 0) + 1);
  const current = usualFor(usuals, placeId, from)?.way;
  for (const [way, n] of counts)
    if (n >= ASK_AFTER_STARTS && way !== current && !asked.includes(`${placeId}|${way}`)) return way;
  return null;
}
