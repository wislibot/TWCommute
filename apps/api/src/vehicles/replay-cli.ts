/**
 * The judge for bus positions: replays recorded TDX bus GPS (JSON lines of `{ t, city, rows }`,
 * rows as RealTimeByFrequency returns them) and, for each bus, predicts where it is at its next
 * fix from the fixes before, by each pace model. Reports how far the prediction is from the fix.
 *
 *   OTP_URL=http://localhost:8080/otp/gtfs/v1 pnpm --filter @twc/api exec tsx src/vehicles/replay-cli.ts rec-bus.jsonl
 */
import { readFileSync } from "node:fs";
import { OtpClient } from "../otp/client";
import { alongAt, type BusFix, busProgress, type PaceModel } from "./bus";
import { meters } from "./line";
import { ShapeCache } from "./shapes";

interface Row {
  PlateNumb: string;
  SubRouteUID?: string;
  Direction?: number;
  BusPosition?: { PositionLat: number; PositionLon: number };
  Speed?: number;
  Azimuth?: number;
  DutyStatus?: number;
  BusStatus?: number;
  GPSTime?: string;
}

const file = process.argv[2];
if (!file) throw new Error("usage: replay-cli.ts <recording.jsonl>");
const otp = new OtpClient({ url: process.env.OTP_URL ?? "http://localhost:8080/otp/gtfs/v1" });
const shapes = new ShapeCache(otp);

// Each bus's distinct fixes on one route, in time order.
const series = new Map<string, { route: string; fixes: BusFix[] }>();
for (const line of readFileSync(file, "utf8").split("\n")) {
  if (!line.trim()) continue;
  const { rows } = JSON.parse(line) as { rows: Row[] };
  for (const r of rows) {
    const p = r.BusPosition;
    const time = Date.parse(r.GPSTime ?? "");
    if (!p || !r.SubRouteUID || r.DutyStatus === 2 || (r.BusStatus ?? 0) !== 0 || !Number.isFinite(time)) continue;
    const route = `tw:${r.SubRouteUID}_${r.Direction ?? 0}`;
    const key = `${r.PlateNumb}|${route}`;
    const s = series.get(key) ?? { route, fixes: [] };
    if (s.fixes.at(-1)?.time !== time && (s.fixes.at(-1)?.time ?? 0) < time)
      s.fixes.push({
        lat: p.PositionLat,
        lon: p.PositionLon,
        time,
        ...(r.Speed != null ? { speed: r.Speed / 3.6 } : {}),
      });
    series.set(key, s);
  }
}

const models: PaceModel[] = ["hold", "gps", "history", "blend"];
const horizons = [30, 60, 90, 180];
const errors = new Map<string, number[]>();
const gaps: number[] = [];
let offRoute = 0;
let noShape = 0;
for (const { route, fixes } of series.values()) {
  const shape = await shapes.route(route);
  if (!shape) {
    noShape += fixes.length;
    continue;
  }
  for (let i = 1; i < fixes.length - 1; i++) {
    const history = fixes.slice(Math.max(0, i - 5), i + 1);
    const next = fixes[i + 1] as BusFix;
    const t = next.time / 1000;
    // Judge only where every model has the bus on its route, so all are scored on the same fixes.
    if (!busProgress(shape.line, history, { model: "hold", horizonS: 0 })) {
      offRoute++;
      continue;
    }
    gaps.push(t - (fixes[i] as BusFix).time / 1000);
    for (const model of models) {
      for (const horizonS of model === "hold" ? [0] : horizons) {
        const opts = { model, horizonS };
        const p = busProgress(shape.line, history, opts);
        if (!p) continue;
        const err = meters(shape.line.at(alongAt(shape.line, p, t, opts)), [next.lon, next.lat]);
        const key = model === "hold" ? "hold" : `${model} ${horizonS}s`;
        errors.set(key, [...(errors.get(key) ?? []), err]);
      }
    }
  }
}

const q = (xs: number[], f: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(f * s.length))] ?? Number.NaN;
};
console.log(
  `buses ${series.size}, judged fixes ${gaps.length} (off route ${offRoute}, no shape ${noShape}); ` +
    `gap to next fix median ${q(gaps, 0.5).toFixed(0)} s, p90 ${q(gaps, 0.9).toFixed(0)} s`,
);
const hold = q(errors.get("hold") ?? [], 0.5);
console.log("model            median   p75    p90   vs hold (median)");
for (const [key, xs] of errors) {
  const m = q(xs, 0.5);
  console.log(
    `${key.padEnd(15)} ${m.toFixed(0).padStart(5)} m ${q(xs, 0.75).toFixed(0).padStart(5)} ${q(xs, 0.9).toFixed(0).padStart(6)}   ${(((m - hold) / hold) * 100).toFixed(0)}%`,
  );
}
