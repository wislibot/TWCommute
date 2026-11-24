import { lineColor } from "../lib/ids";
import type { OtpClient } from "../otp/client";
import type { LngLat } from "./line";

/** A train's run today, as the timetable has it. Times are seconds after `serviceDay` (epoch s). */
export interface RailTrip {
  tripId: string;
  routeId: string;
  /** OTP's mode: RAIL (TRA, HSR), SUBWAY (metro), TRAM (light rail). */
  mode?: string;
  pattern: string;
  shortName?: string;
  longName?: string;
  color?: string;
  textColor?: string;
  headsign?: string;
  serviceDay: number;
  stopIds: readonly string[];
  stops: readonly LngLat[];
  arr: number[];
  dep: number[];
}

/** Where TRA's live board last saw a train: at (1), arriving at (0) or just left (2) a station. */
export interface BoardRow {
  TrainNo: string;
  StationID: string;
  TrainStationStatus: number;
  DelayTime: number;
}

/**
 * A train's progress as a stop index: 2 is at the third stop, 2.4 is 40% of the way to the
 * fourth. From the timetable moved by `delay` seconds (TRA recovers lost minutes slowly, so a
 * train late now is taken as late by as much all the way).
 */
export function timetableProgress(trip: RailTrip, t: number, delay = 0): number {
  const s = t - trip.serviceDay - delay;
  const n = trip.arr.length;
  if (n === 0 || s <= (trip.dep[0] ?? 0)) return 0;
  for (let k = 0; k < n - 1; k++) {
    const dep = trip.dep[k] ?? 0;
    const arrNext = trip.arr[k + 1] ?? dep;
    const depNext = trip.dep[k + 1] ?? arrNext;
    if (s < arrNext) return arrNext > dep ? k + Math.max(0, s - dep) / (arrNext - dep) : k + 1;
    if (s < depNext) return k + 1;
  }
  return n - 1;
}

/** The board is fresh enough to hold a train back: past this, it may well have moved on. */
const BOARD_HOLD_S = 150;

/**
 * The progress range the board allows: not behind where it saw the train, and, while the board is
 * fresh, not past the station it was at or coming to. Null when the board names a station this
 * trip does not have (it passes stations it does not stop at).
 */
export function boardRange(trip: RailTrip, row: BoardRow, boardAgeS: number): { lo: number; hi: number } | null {
  const x = trip.stopIds.indexOf(`${trip.stopIds[0]?.split(":")[0]}:TRA_${row.StationID}`);
  if (x < 0) return null;
  const lo = row.TrainStationStatus === 0 ? Math.max(0, x - 1) : x;
  const hi = row.TrainStationStatus === 2 ? Math.min(trip.stopIds.length - 1, x + 1) : x;
  return { lo, hi: boardAgeS <= BOARD_HOLD_S ? hi : trip.stopIds.length - 1 };
}

/**
 * Where a train is: the timetable moved by its delay, held to where the board saw it. Replayed
 * against six TRA boards 1–2 minutes apart (rail-replay-cli.ts, 2026-11-14, 253 train sightings),
 * it put trains where the next board did 91.3% of the time, against 76.7% for the delayed
 * timetable alone and 55.7% for the plain timetable.
 */
export const railProgress = (trip: RailTrip, t: number, delay: number, range: { lo: number; hi: number } | null) => {
  const s = timetableProgress(trip, t, delay);
  return range ? Math.min(Math.max(s, range.lo), range.hi) : s;
};

/** When the train reaches stop `k`: its arrival there, moved by the delay. */
export const arrivalAt = (trip: RailTrip, k: number, delay: number) =>
  trip.serviceDay + (trip.arr[k] ?? trip.dep[k] ?? 0) + delay;

/** Where a train is between its stops, straight-line (to pick the trains a map shows). */
export function roughPosition(trip: RailTrip, s: number): LngLat {
  const k = Math.min(Math.floor(s), trip.stops.length - 1);
  const a = trip.stops[k] as LngLat;
  const b = trip.stops[Math.min(k + 1, trip.stops.length - 1)] as LngLat;
  const f = s - k;
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
}

const DAY_QUERY = `query($d: String!) {
  routes(transportModes: [RAIL, SUBWAY, TRAM]) {
    gtfsId shortName longName color textColor mode
    patterns { code headsign stops { gtfsId lat lon }
      tripsForDate(serviceDate: $d) { gtfsId tripHeadsign stoptimes { scheduledArrival scheduledDeparture } } }
  }
}`;

interface DayData {
  routes: Array<{
    gtfsId: string;
    shortName: string | null;
    longName: string | null;
    color: string | null;
    textColor: string | null;
    mode?: string | null;
    patterns: Array<{
      code: string;
      headsign: string | null;
      stops: Array<{ gtfsId: string; lat: number; lon: number }>;
      tripsForDate: Array<{
        gtfsId: string;
        tripHeadsign: string | null;
        stoptimes: Array<{ scheduledArrival: number; scheduledDeparture: number }>;
      }>;
    }>;
  }>;
}

/** `date` is the service date ("2026-11-14"); times count from its midnight in Taipei. */
export function parseDay(data: DayData, date: string): RailTrip[] {
  // tripsForDate's stoptimes carry no service day (OTP gives -1); Taiwan has no daylight saving.
  const serviceDay = Date.parse(`${date}T00:00:00+08:00`) / 1000;
  const out: RailTrip[] = [];
  for (const r of data.routes) {
    for (const p of r.patterns) {
      const stopIds = p.stops.map((s) => s.gtfsId);
      const stops = p.stops.map((s) => [s.lon, s.lat] as LngLat);
      for (const t of p.tripsForDate) {
        if (t.stoptimes.length !== stops.length || stops.length < 2) continue;
        const head = t.tripHeadsign ?? p.headsign;
        out.push({
          tripId: t.gtfsId,
          routeId: r.gtfsId,
          ...(r.mode ? { mode: r.mode } : {}),
          pattern: p.code,
          ...(r.shortName ? { shortName: r.shortName } : {}),
          ...(r.longName ? { longName: r.longName } : {}),
          ...(lineColor(r.gtfsId, r.color, r.shortName) ? { color: lineColor(r.gtfsId, r.color, r.shortName) } : {}),
          ...(r.textColor ? { textColor: `#${r.textColor}` } : {}),
          ...(head ? { headsign: head } : {}),
          serviceDay,
          stopIds,
          stops,
          arr: t.stoptimes.map((s) => s.scheduledArrival),
          dep: t.stoptimes.map((s) => s.scheduledDeparture),
        });
      }
    }
  }
  return out;
}

/** "2026-11-14" in Taipei for an epoch second. */
export function taipeiDate(epochS: number): string {
  return new Date((epochS + 8 * 3600) * 1000).toISOString().slice(0, 10);
}

/** Today's and yesterday's trains (some run past midnight), loaded once a day from OTP. */
export class RailTimetable {
  private days = new Map<string, Promise<RailTrip[]>>();

  constructor(private readonly otp: Pick<OtpClient, "query">) {}

  /** Trains whose run (with up to `lateS` of delay) spans `t`. */
  async running(t: number, lateS = 3600): Promise<RailTrip[]> {
    const dates = [taipeiDate(t - 86_400), taipeiDate(t)];
    for (const d of this.days.keys()) if (!dates.includes(d)) this.days.delete(d);
    const days = await Promise.all(dates.map((d) => this.day(d)));
    return days.flat().filter((trip) => {
      const first = trip.serviceDay + (trip.dep[0] ?? 0);
      const last = trip.serviceDay + (trip.arr.at(-1) ?? 0);
      return t >= first - 60 && t <= last + lateS;
    });
  }

  /** A train's run (its route is one train): the one running at `t`, or else the day's next. */
  async trip(routeId: string, t: number, lateS = 3600): Promise<RailTrip | undefined> {
    const days = await Promise.all([taipeiDate(t - 86_400), taipeiDate(t)].map((d) => this.day(d)));
    const runs = days.flat().filter((trip) => trip.routeId === routeId);
    return runs.find((trip) => t <= trip.serviceDay + (trip.arr.at(-1) ?? 0) + lateS) ?? runs.at(-1);
  }

  private day(d: string): Promise<RailTrip[]> {
    let p = this.days.get(d);
    if (!p) {
      p = this.otp.query<DayData>(DAY_QUERY, { d }).then((data) => parseDay(data, d));
      // A failed load is tried again on the next request.
      p.catch(() => this.days.delete(d));
      this.days.set(d, p);
    }
    return p;
  }
}
