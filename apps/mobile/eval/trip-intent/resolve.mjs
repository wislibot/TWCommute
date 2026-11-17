// How many place names the parser pulled out does our live search find? (the step after parsing)
//   node resolve.mjs parser.jsonl https://server
import { readFileSync } from "node:fs";

const [file, server] = process.argv.slice(2);
const req = new Map(
  readFileSync(new URL(process.env.REQUESTS ?? "./requests.jsonl", import.meta.url), "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l))
    .map((r) => [r.id, r]),
);
// Where the places really are, to tell a right hit from a wrong one (only for the names listed).
const GOLD = JSON.parse(readFileSync(new URL("./places-gold.json", import.meta.url), "utf8"));
const metres = (a, b) =>
  Math.hypot((a.lat - b[0]) * 111_320, (a.lon - b[1]) * 111_320 * Math.cos((b[0] * Math.PI) / 180));
const KANJI = { 駅: "站", 学: "學", 鉄: "鐵", 内: "內", 国: "國", 湾: "灣" };
// The public address is sometimes slow to connect; try a few times.
async function get(url) {
  for (let i = 0; ; i++) {
    try {
      return await fetch(url, { signal: AbortSignal.timeout(20000) });
    } catch (err) {
      if (i === 3) throw err;
    }
  }
}
const by = {};
const missed = [];
const wrong = new Set();
for (const line of readFileSync(file, "utf8").trim().split("\n")) {
  const { id, pred } = JSON.parse(line);
  const r = req.get(id);
  const names = [pred.from, pred.to, pred.stop, ...(pred.vias ?? []).map((v) => v.place)].filter(Boolean);
  for (const n of names) {
    let hit = null;
    for (const q of new Set([n, n.replace(/[駅学鉄内国湾]/g, (c) => KANJI[c])])) {
      const res = await get(
        // The app searches in its own interface language; riders asking in id/vi/tl/th use it in English.
        `${server}/v1/search?q=${encodeURIComponent(q)}&locale=${["zh-TW", "ja", "ko"].includes(r.lang) ? r.lang : "en"}&lat=24.8016&lon=120.9718`,
      ).then((x) => x.json());
      hit = res.results?.[0];
      if (hit) break;
    }
    by[r.lang] ??= [0, 0, 0, 0];
    const b = by[r.lang];
    b[1] += 1;
    if (hit) b[0] += 1;
    else missed.push(`${r.lang} ${n}`);
    const gold = GOLD[n];
    if (gold) {
      b[3] += 1;
      const off = hit ? Math.round(metres(hit, gold)) : null;
      if (off !== null && off <= gold[2]) b[2] += 1;
      else if (hit) wrong.add(`${n} → ${hit.name} (${off} m off)`);
    }
  }
}
for (const [l, [a, b, right, judged]] of Object.entries(by))
  console.log(`${l.padEnd(6)} found ${a}/${b}${judged ? `, right place ${right}/${judged}` : ""}`);
console.log("not found:", missed.join(" | "));
if (wrong.size) console.log("wrong place:", [...wrong].join(" | "));
