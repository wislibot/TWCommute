/**
 * The judge for buses placed from their bus times (cities polled without GPS: Taoyuan, Keelung,
 * Hsinchu). Replays a recording of bus times and bus GPS taken together (data/run/rec-week: hourly
 * `.jsonl.gz` of `{ t, kind: "gps" | "eta", city, rows }`, TDX rows) and, at each GPS fix, asks
 * `placeFromTimes` where the bus is from the bus times polled `age` seconds before, as the map does
 * between polls. Reports how far that point is from the fix, by poll age, against the simple answer
 * of putting the bus at its next stop.
 *
 *   OTP_URL=http://127.0.0.1:8080/otp/gtfs/v1 pnpm --filter @twc/api exec tsx src/vehicles/times-judge-cli.ts <dir>
 */
import { createReadStream, readdirSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { createGunzip } from "node:zlib";
import { OtpClient } from "../otp/client";
import { type IngestBusTimes, placeFromTimes } from "./eta-bus";
import { meters } from "./line";
import { type Shape, ShapeCache } from "./shapes";

interface EtaRow {
  PlateNumb?: string;
  StopUID?: string;
  SubRouteUID?: string;
  Direction?: number;
  EstimateTime?: number;
  DataTime?: string;
  SrcUpdateTime?: string;
  UpdateTime?: string;
}
interface GpsRow {
  PlateNumb: string;
  SubRouteUID?: string;
  Direction?: number;
  BusPosition?: { PositionLat: number; PositionLon: number };
  DutyStatus?: number;
  BusStatus?: number;
  GPSTime?: string;
}

/** The poll ages judged: ingest polls these cities every 240 s, so a bus is 0–240 s old on the map. */
const AGES = [0, 60, 120, 180, 240];
const OFF_ROUTE_M = 80;

/** Buses by `plate|subRoute|direction`, as ingest's EtaStore builds them from one poll's rows. */
function busTimes(rows: EtaRow[], polledAt: number): Map<string, IngestBusTimes> {
  const out = new Map<string, IngestBusTimes>();
  for (const r of rows) {
    if (typeof r.EstimateTime !== "number" || !r.StopUID || !r.SubRouteUID) continue;
    if (!r.PlateNumb || r.PlateNumb === "-1") continue;
    const base = Date.parse(r.DataTime ?? r.SrcUpdateTime ?? r.UpdateTime ?? "");
    if (!Number.isFinite(base)) continue;
    const key = `${r.PlateNumb}|${r.SubRouteUID}|${r.Direction}`;
    const bus = out.get(key) ?? {
      plate: r.PlateNumb,
      subRouteUid: r.SubRouteUID,
      direction: r.Direction ?? 0,
      polledAt,
      stops: [],
    };
    bus.stops.push({ stopUid: r.StopUID, at: base + r.EstimateTime * 1000 });
    out.set(key, bus);
  }
  return out;
}

/** The simple answer: the bus is at the stop it is due at soonest. */
function nextStopAlong(bus: IngestBusTimes, shape: Shape): number | null {
  const soonest = [...bus.stops].sort((a, b) => a.at - b.at)[0];
  const stop = soonest && shape.stops.find((s) => s.stopId === `tw:${soonest.stopUid}` || s.stopId === soonest.stopUid);
  return stop ? stop.along : null;
}

const q = (xs: number[], f: number) => xs[Math.min(xs.length - 1, Math.floor(f * xs.length))] ?? Number.NaN;

const dir = process.argv[2];
if (!dir) throw new Error("usage: times-judge-cli.ts <recording dir>");
const shapes = new ShapeCache(new OtpClient({ url: process.env.OTP_URL ?? "http://localhost:8080/otp/gtfs/v1" }));

// Error samples (m) keyed `group|age|method`.
const errs = new Map<string, number[]>();
const add = (key: string, m: number) => {
  const list = errs.get(key);
  if (list) list.push(m);
  else errs.set(key, [m]);
};
let fixes = 0;
let offRoute = 0;
let noShape = 0;
let unseen = 0; // on-route fixes of buses no poll at age 0 had times for (not on the map)

/** Weekday rush 07–09 and 17–19, midday, evening, weekend (Taipei time). */
function period(ms: number): string {
  const d = new Date(ms + 8 * 3600_000);
  const h = d.getUTCHours();
  if (d.getUTCDay() === 0 || d.getUTCDay() === 6) return "weekend";
  if ((h >= 7 && h < 9) || (h >= 17 && h < 19)) return "rush";
  return h >= 9 && h < 17 ? "midday" : "evening";
}

// Each city's recent polls, newest last.
const polls = new Map<string, Array<{ at: number; buses: Map<string, IngestBusTimes> }>>();
const seen = new Set<string>();

for (const file of readdirSync(dir)
  .filter((f) => f.endsWith(".jsonl.gz"))
  .sort()) {
  const lines = createInterface({ input: createReadStream(join(dir, file)).pipe(createGunzip()) });
  for await (const line of lines) {
    if (!line.trim()) continue;
    const { t, kind, city, rows } = JSON.parse(line) as { t: number; kind: string; city: string; rows: unknown[] };
    if (kind === "eta") {
      const list = polls.get(city) ?? [];
      list.push({ at: t, buses: busTimes(rows as EtaRow[], t) });
      while (list.length > 0 && (list[0]?.at ?? 0) < t - 360_000) list.shift();
      polls.set(city, list);
      continue;
    }
    for (const r of rows as GpsRow[]) {
      const p = r.BusPosition;
      const time = Date.parse(r.GPSTime ?? "");
      if (!p || !r.SubRouteUID || r.DutyStatus === 2 || (r.BusStatus ?? 0) !== 0 || !Number.isFinite(time)) continue;
      const key = `${r.PlateNumb}|${r.SubRouteUID}|${r.Direction ?? 0}`;
      if (seen.has(`${key}|${time}`)) continue;
      seen.add(`${key}|${time}`);
      fixes++;
      const shape = await shapes.route(`tw:${r.SubRouteUID}_${r.Direction ?? 0}`);
      if (!shape) {
        noShape++;
        continue;
      }
      const gps: [number, number] = [p.PositionLon, p.PositionLat];
      if (shape.line.project(gps).off > OFF_ROUTE_M) {
        offRoute++;
        continue;
      }
      const history = polls.get(city) ?? [];
      const groups = [city, period(time)];
      for (const age of AGES) {
        // The newest poll made at least `age` seconds before the fix (within 60 s of it).
        const poll = [...history].reverse().find((h) => h.at <= time - age * 1000);
        if (!poll || poll.at < time - (age + 60) * 1000) continue;
        const bus = poll.buses.get(key);
        if (!bus) {
          if (age === 0) unseen++;
          continue;
        }
        const here = placeFromTimes(bus, shape, time / 1000);
        if (!here) continue;
        const near = nextStopAlong(bus, shape);
        const state = here.waiting ? "waiting" : "moving";
        const bucket = Math.floor(age / 60) * 60;
        const m = meters(shape.line.at(here.along), gps);
        for (const g of ["all", state, ...groups]) add(`${g}|${bucket}|times`, m);
        if (near !== null) add(`all|${bucket}|next stop`, meters(shape.line.at(near), gps));
        if (here.waiting && process.env.DUMP_WAITING) {
          const timed = bus.stops
            .map((s) => ({ k: shape.stops.findIndex((x) => x.stopId === `tw:${s.stopUid}`), at: s.at / 1000 }))
            .filter((s) => s.k >= 0)
            .sort((a, b) => a.k - b.k);
          const first = timed[0] as { k: number; at: number };
          const err = (along: number) => Math.round(meters(shape.line.at(along), gps));
          const moved = placeFromTimes({ ...bus, polledAt: first.at * 1000 }, shape, time / 1000);
          console.error(
            JSON.stringify({
              time,
              age,
              k0: first.k,
              overdue: Math.round(bus.polledAt / 1000 - first.at),
              timed: timed.length,
              trueAlong: Math.round(shape.line.project(gps).along),
              stop0: Math.round(shape.stops[0]?.along ?? 0),
              stop1: Math.round(shape.stops[1]?.along ?? 0),
              errStart: err(here.along),
              errK0: err(shape.stops[first.k]?.along ?? 0),
              errMoved: moved ? err(moved.along) : null,
            }),
          );
        }
      }
    }
  }
  seen.clear();
  process.stderr.write(`${file}: ${fixes} fixes\n`);
}

console.log(`fixes ${fixes}, off route ${offRoute}, no shape ${noShape}, on-route but no bus times ${unseen}`);
console.log("group      age   method      n        median  p75   p90 (m)");
for (const [key, list] of [...errs].sort()) {
  const [group, age, method] = key.split("|");
  list.sort((a, b) => a - b);
  console.log(
    `${group?.padEnd(10)} ${age?.padStart(3)}s  ${method?.padEnd(10)} ${String(list.length).padStart(8)}  ${[
      0.5, 0.75, 0.9,
    ]
      .map((f) => String(Math.round(q(list, f))).padStart(5))
      .join(" ")}`,
  );
}
