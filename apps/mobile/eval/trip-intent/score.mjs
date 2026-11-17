// Scores predictions against requests.jsonl.
//   node score.mjs <predictions.jsonl> [dev|test|all] [--show]
// A prediction line is {id, pred: {intent, from, to, vias, time, tomorrow, arrive_by, stop, route}, ms?}.
// Only the fields a request's intent uses are scored: trips 7, departures 3, other 1.
import { readFileSync } from "node:fs";

const [file, split = "all", flag] = process.argv.slice(2);
const read = (f) =>
  readFileSync(f, "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));
const requests = read(new URL(process.env.REQUESTS ?? "./requests.jsonl", import.meta.url)).filter(
  (r) => split === "all" || r.split === split,
);
const preds = new Map(read(file).map((p) => [p.id, p]));

const FIELDS = {
  trip: ["intent", "from", "to", "vias", "time", "tomorrow", "arrive_by"],
  departures: ["intent", "stop", "route"],
  other: ["intent"],
};
const norm = (s) =>
  String(s)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/^the\s+/, "")
    .replace(/[\s\p{P}]/gu, "");
const placeOk = (want, got) => (want === null ? got == null : got != null && want.some((w) => norm(w) === norm(got)));
const oneOf = (want, got) => (Array.isArray(want) ? want.includes(got) : want === got);
const ok = (field, want, got) => {
  if (["from", "to", "stop"].includes(field)) return placeOk(want, got ?? null);
  if (field === "vias") {
    const g = got ?? [];
    return (
      g.length === want.length && want.every((v, i) => placeOk(v.place, g[i]?.place) && (g[i]?.stay ?? null) === v.stay)
    );
  }
  if (field === "tomorrow" || field === "arrive_by") return want === (got ?? false);
  if (field === "route") return want === (got == null ? null : String(got));
  return oneOf(want, got ?? null);
};

const tally = {};
const add = (key, right, total, exact) => {
  tally[key] ??= { right: 0, total: 0, exact: 0, n: 0 };
  const t = tally[key];
  t.right += right;
  t.total += total;
  t.exact += exact;
  t.n += 1;
};
const byField = {};
const times = [];
for (const r of requests) {
  const p = preds.get(r.id);
  const got = p?.pred ?? {};
  if (p?.ms != null) times.push(p.ms);
  const fields = FIELDS[r.expect.intent];
  const wrong = fields.filter((f) => !ok(f, r.expect[f], got[f]));
  for (const f of fields) {
    byField[f] ??= [0, 0];
    const b = byField[f];
    b[0] += wrong.includes(f) ? 0 : 1;
    b[1] += 1;
  }
  const right = fields.length - wrong.length;
  add(r.lang, right, fields.length, wrong.length === 0 ? 1 : 0);
  add("all", right, fields.length, wrong.length === 0 ? 1 : 0);
  if (flag === "--show" && wrong.length)
    console.log(
      `#${r.id} ${r.lang} ${r.text}\n   wrong: ${wrong.map((f) => `${f}=${JSON.stringify(got[f] ?? null)} want ${JSON.stringify(r.expect[f])}`).join("; ")}`,
    );
}
const pct = (a, b) => `${((100 * a) / b).toFixed(1)}%`.padStart(6);
console.log(`split=${split} file=${file}`);
for (const [k, t] of Object.entries(tally))
  console.log(
    `${k.padEnd(6)} fields ${pct(t.right, t.total)}  whole request right ${pct(t.exact, t.n)}  (${t.exact}/${t.n})`,
  );
console.log(
  `by field: ${Object.entries(byField)
    .map(([f, [a, b]]) => `${f} ${pct(a, b).trim()}`)
    .join(", ")}`,
);
if (times.length) {
  times.sort((a, b) => a - b);
  console.log(
    `ms: median ${times[Math.floor(times.length / 2)].toFixed(0)}, p95 ${times[Math.floor(times.length * 0.95)].toFixed(0)}`,
  );
}
