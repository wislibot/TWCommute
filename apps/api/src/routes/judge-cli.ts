/**
 * Judges for the route screen.
 *
 * `gap <rec-bus.jsonl>`: replays recorded TDX bus GPS (see vehicles/replay-cli.ts) and, at each fix,
 * puts the bus between two stops at the time of its next fix, as the route screen would; then checks
 * that against where the next fix puts it. On the 2026-11-14 recording (737 fixes, 106 buses): 89.6%
 * in the right gap (82.5% held where last seen), a quarter of the misses within 0.15 of a stop.
 * Holding a bus at its next stop instead of running it past scored no better (89.4%, p90 worse).
 *
 * `record <api> <routeId>...`: asks the API for each route's view every 20 s and writes JSON lines
 * `{ t, view }` (stop the recording with Ctrl-C).
 *
 * `eta <rec-route.jsonl>`: for each stop's live time in the recording, finds when a bus on the route
 * actually reached the stop (its place on the route passing the stop's) and reports the difference.
 *
 *   OTP_URL=http://localhost:18080/otp/gtfs/v1 pnpm --filter @twc/api exec tsx src/routes/judge-cli.ts gap rec-bus.jsonl
 */
import { readFileSync } from "node:fs";
import type { RouteView } from "@twc/contracts";
import { OtpClient } from "../otp/client";
import { alongAt, type BusFix, busProgress, DEFAULT_PACE } from "../vehicles/bus";
import { ShapeCache } from "../vehicles/shapes";
import { stopProgress } from "./service";

const q = (xs: number[], f: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(f * s.length))] ?? Number.NaN;
};
const lines = (file: string) =>
  readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l));

async function gap(file: string) {
  const shapes = new ShapeCache(new OtpClient({ url: process.env.OTP_URL ?? "http://localhost:8080/otp/gtfs/v1" }));
  const series = new Map<string, { route: string; fixes: BusFix[] }>();
  for (const { rows } of lines(file) as Array<{ rows: unknown[] }>) {
    for (const r of rows as Array<{
      PlateNumb: string;
      SubRouteUID?: string;
      Direction?: number;
      BusPosition?: { PositionLat: number; PositionLon: number };
      Speed?: number;
      DutyStatus?: number;
      BusStatus?: number;
      GPSTime?: string;
    }>) {
      const p = r.BusPosition;
      const time = Date.parse(r.GPSTime ?? "");
      if (!p || !r.SubRouteUID || r.DutyStatus === 2 || (r.BusStatus ?? 0) !== 0 || !Number.isFinite(time)) continue;
      const route = `tw:${r.SubRouteUID}_${r.Direction ?? 0}`;
      const s = series.get(`${r.PlateNumb}|${route}`) ?? { route, fixes: [] };
      if ((s.fixes.at(-1)?.time ?? 0) < time)
        s.fixes.push({
          lat: p.PositionLat,
          lon: p.PositionLon,
          time,
          ...(r.Speed != null ? { speed: r.Speed / 3.6 } : {}),
        });
      series.set(`${r.PlateNumb}|${route}`, s);
    }
  }
  const off: number[] = [];
  let same = 0;
  let sameHold = 0;
  let nearMiss = 0;
  for (const { route, fixes } of series.values()) {
    const shape = await shapes.route(route);
    if (!shape || shape.stops.length < 2) continue;
    for (let i = 1; i < fixes.length - 1; i++) {
      const history = fixes.slice(Math.max(0, i - 5), i + 1);
      const next = fixes[i + 1] as BusFix;
      const p = busProgress(shape.line, history, DEFAULT_PACE);
      const truth = busProgress(shape.line, [...history, next], DEFAULT_PACE);
      if (!p || !truth) continue;
      const shown = stopProgress(shape.stops, alongAt(shape.line, p, next.time / 1000, DEFAULT_PACE));
      const held = stopProgress(shape.stops, p.along);
      const real = stopProgress(shape.stops, truth.along);
      off.push(Math.abs(shown - real));
      if (Math.floor(shown) === Math.floor(real)) same++;
      if (Math.floor(held) === Math.floor(real)) sameHold++;
      if (Math.floor(shown) !== Math.floor(real) && Math.abs(shown - real) < 0.15) nearMiss++;
    }
  }
  const n = off.length;
  console.log(`judged ${n} fixes on ${series.size} buses`);
  console.log(
    `right gap between stops: ${((same / n) * 100).toFixed(1)}% (held at last fix: ${((sameHold / n) * 100).toFixed(1)}%)`,
  );
  console.log(`misses within 0.15 of a stop (a bus at the stop itself): ${nearMiss}`);
  console.log(`off by (stops): median ${q(off, 0.5).toFixed(2)}, p90 ${q(off, 0.9).toFixed(2)}`);
}

async function record(api: string, ids: string[]) {
  for (;;) {
    for (const id of ids) {
      const [route, query] = id.split("?");
      const res = await fetch(`${api}/v1/routes/${encodeURIComponent(route ?? "")}?${query ?? ""}`).catch(() => null);
      if (res?.ok) console.log(JSON.stringify({ t: Date.now() / 1000, view: (await res.json()) as RouteView }));
    }
    await new Promise((r) => setTimeout(r, 20_000));
  }
}

function eta(file: string) {
  const recs = lines(file) as Array<{ t: number; view: RouteView }>;
  const byRoute = new Map<string, typeof recs>();
  for (const r of recs) byRoute.set(r.view.route.id, [...(byRoute.get(r.view.route.id) ?? []), r]);
  const errs: number[] = [];
  let unseen = 0;
  for (const series of byRoute.values()) {
    // When each bus's place passed each stop index, from consecutive recordings.
    const passes: Array<{ k: number; at: number }> = [];
    const last = new Map<string, { t: number; p: number }>();
    for (const { t, view } of series) {
      for (const v of view.vehicles) {
        const before = last.get(v.id);
        if (before && v.progress > before.p) {
          for (let k = Math.ceil(before.p); k <= Math.floor(v.progress); k++) {
            if (k === before.p) continue;
            passes.push({ k, at: before.t + ((k - before.p) / (v.progress - before.p)) * (t - before.t) });
          }
        }
        last.set(v.id, { t, p: v.progress });
      }
    }
    const end = series.at(-1)?.t ?? 0;
    for (const { t, view } of series) {
      view.stops.forEach((s, k) => {
        if (!s.live || s.at === undefined || s.at - t > 900 || s.at - t < 0) return;
        // Only predictions whose truth the recording can show: due well before it ends.
        if (s.at + 300 > end) return;
        const arrival = passes.filter((x) => x.k === k && x.at >= t - 30).sort((a, b) => a.at - b.at)[0];
        if (!arrival) {
          unseen++;
          return;
        }
        errs.push(s.at - arrival.at);
      });
    }
  }
  const abs = errs.map(Math.abs);
  console.log(`ETAs judged ${errs.length} (no bus seen arriving: ${unseen})`);
  console.log(
    `|error| median ${q(abs, 0.5).toFixed(0)} s, p75 ${q(abs, 0.75).toFixed(0)} s, p90 ${q(abs, 0.9).toFixed(0)} s`,
  );
  console.log(`bias (predicted − actual) median ${q(errs, 0.5).toFixed(0)} s`);
}

const [cmd, ...args] = process.argv.slice(2);
if (cmd === "gap" && args[0]) await gap(args[0]);
else if (cmd === "record" && args[0]) await record(args[0], args.slice(1));
else if (cmd === "eta" && args[0]) eta(args[0]);
else throw new Error("usage: judge-cli.ts gap <rec-bus.jsonl> | record <api> <routeId>... | eta <rec-route.jsonl>");
