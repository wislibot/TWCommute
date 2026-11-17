// node_modules/.bin/tsx apps/mobile/eval/trip-intent/run-parser.mts > parser.jsonl
import { readFileSync } from "node:fs";
import { parseTripIntent } from "../../src/lib/trip-intent";

const rows = readFileSync(new URL(process.env.REQUESTS ?? "./requests.jsonl", import.meta.url), "utf8")
  .trim()
  .split("\n")
  .map((l) => JSON.parse(l));
for (const r of rows) {
  const t0 = performance.now();
  const pred = parseTripIntent(r.text);
  console.log(JSON.stringify({ id: r.id, pred, ms: performance.now() - t0 }));
}
