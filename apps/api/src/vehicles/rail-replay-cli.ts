/**
 * The judge for train positions: replays recorded TRA live boards (JSON lines of `{ t, board }`)
 * and, from each board, predicts where every train is at the next board, by each model. Scores how
 * often the prediction falls where the next board says the train is (arriving, at or just past a
 * station).
 *
 *   OTP_URL=http://localhost:8080/otp/gtfs/v1 pnpm --filter @twc/api exec tsx src/vehicles/rail-replay-cli.ts rec-tra.jsonl
 */
import { readFileSync } from "node:fs";
import { OtpClient } from "../otp/client";
import { type BoardRow, boardRange, RailTimetable, type RailTrip, railProgress, timetableProgress } from "./rail";

const file = process.argv[2];
if (!file) throw new Error("usage: rail-replay-cli.ts <recording.jsonl>");
const boards = readFileSync(file, "utf8")
  .split("\n")
  .filter(Boolean)
  .map((l) => JSON.parse(l) as { t: number; board: { TrainLiveBoards: BoardRow[] } })
  .map((b) => ({ t: b.t / 1000, rows: new Map(b.board.TrainLiveBoards.map((r) => [r.TrainNo, r])) }));
const rail = new RailTimetable(new OtpClient({ url: process.env.OTP_URL ?? "http://localhost:8080/otp/gtfs/v1" }));

type Model = (row: BoardRow, ageS: number) => (trip: RailTrip, t: number) => number;
const models: Record<string, Model> = {
  timetable: () => (trip, t) => timetableProgress(trip, t),
  "timetable + delay": (row) => (trip, t) => timetableProgress(trip, t, row.DelayTime * 60),
  "timetable + delay + board": (row, ageS) => (trip, t) =>
    railProgress(trip, t, row.DelayTime * 60, boardRange(trip, row, ageS)),
};

const hits = new Map<string, { ok: number; n: number; off: number[] }>();
for (let i = 0; i + 1 < boards.length; i++) {
  const a = boards[i] as (typeof boards)[number];
  const b = boards[i + 1] as (typeof boards)[number];
  for (const trip of await rail.running(b.t)) {
    const trainNo = /TRA_([0-9A-Za-z]+)_/.exec(trip.routeId)?.[1] ?? "";
    const before = a.rows.get(trainNo);
    const after = b.rows.get(trainNo);
    const truth = after && boardRange(trip, after, 0);
    if (!before || !truth) continue;
    for (const [name, model] of Object.entries(models)) {
      const s = model(before, b.t - a.t)(trip, b.t);
      const h = hits.get(name) ?? { ok: 0, n: 0, off: [] };
      h.n++;
      if (s >= truth.lo - 1e-9 && s <= truth.hi + 1e-9) h.ok++;
      // How many stations away from where the board saw it.
      h.off.push(s < truth.lo ? truth.lo - s : Math.max(0, s - truth.hi));
      hits.set(name, h);
    }
  }
}
console.log(
  `boards ${boards.length}, gaps ${boards
    .slice(1)
    .map((b, i) => Math.round(b.t - (boards[i]?.t ?? 0)))
    .join(", ")} s`,
);
for (const [name, h] of hits) {
  const off = [...h.off].sort((x, y) => x - y);
  console.log(
    `${name.padEnd(26)} ${((h.ok / h.n) * 100).toFixed(1)}% where the next board puts it (n ${h.n}); p90 ${off[Math.floor(0.9 * off.length)]?.toFixed(2)} stations off`,
  );
}
