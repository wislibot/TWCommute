// One-glance judge for the vehicle sprites (gen-vehicle-sprites.mjs): can a nearest-template reader
// tell bus, TRA, MRT and HSR apart at map size, at any heading? Templates are drawn at headings
// 0,15,...; the tested ones at the headings in between, so no test image equals a template.
//   node scripts/judge-vehicle-sprites.mjs   (NOTRAIL=1: HSR standing, without its speed lines)
// Fails unless every test image is read right with the nearest other kind at least 1.3 times as far.
// 2026-11-23: one-piece metro and blue HSR sprites misread MRT as TRA 24 of 120 times; the three-car
// metro and white HSR read 120 of 120, worst margin 1.30.
// Two tests:
//  shape  - every kind tinted the same grey, in greyscale: only silhouette and details can tell.
//  colour - each kind in its colours, tested in line colours its templates never saw
//           (MRT in Bannan blue, the colour closest to TRA blue).
const mod = await import(process.argv[2] ?? "./gen-vehicle-sprites.mjs");
const { SPRITES, SIZE } = mod;
const C = SIZE / 2;
const BG = [242, 239, 233];

function render(s, tint, deg, n, grey) {
  const out = new Float64Array(n * n * 3);
  const r = (deg * Math.PI) / 180;
  const [cs, sn] = [Math.cos(r), Math.sin(r)];
  const SS = 4;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      let acc = [0, 0, 0];
      for (let b = 0; b < SS; b++)
        for (let a = 0; a < SS; a++) {
          const u = ((i + (a + 0.5) / SS) / n) * SIZE - C;
          const v = ((j + (b + 0.5) / SS) / n) * SIZE - C;
          const x = C + u * cs + v * sn;
          const y = C - u * sn + v * cs;
          let px = BG;
          const d = s.body(x, y);
          if (d <= 1.5) px = [255, 255, 255]; // the map's white ring
          if (d <= 0) px = tint;
          for (const layer of s.details) {
            if (layer.d(x, y) <= 0) px = px.map((c, k) => c * (1 - layer.alpha) + layer.rgb[k] * layer.alpha);
          }
          acc = acc.map((c, k) => c + px[k]);
        }
      const p = acc.map((c) => c / (SS * SS));
      const g = 0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2];
      out.set(grey ? [g, g, g] : p, (j * n + i) * 3);
    }
  return out;
}
const dist = (a, b) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2;
  return Math.sqrt(s / a.length);
};
const hex = (h) => [1, 3, 5].map((i) => Number.parseInt(h.slice(i, i + 2), 16));

const GREY = [128, 128, 128];
const KINDS = Object.keys(SPRITES);
// Each kind's colours: templates see the first ones, tests the last (never in its templates).
const COLOURS = {
  bus: { tpl: ["#0F7B3F"], test: ["#0F7B3F"] },
  train: { tpl: ["#1D4E9E"], test: ["#3A6BC4"] },
  metro: { tpl: ["#C48C31", "#E3002C", "#008659"], test: ["#0070BD", "#F8B61C"] },
  hsr: { tpl: [mod.HSR_TINT ?? "#1D4E9E"], test: [mod.HSR_TINT ?? "#1D4E9E"] },
};

let failed = false;
function run(name, n, colourTest) {
  const templates = [];
  for (const k of KINDS)
    for (let deg = 0; deg < 360; deg += 15)
      for (const c of colourTest ? COLOURS[k].tpl : ["grey"])
        templates.push({ k, img: render(SPRITES[k], colourTest ? hex(c) : GREY, deg, n, !colourTest) });
  const conf = Object.fromEntries(KINDS.map((k) => [k, Object.fromEntries(KINDS.map((o) => [o, 0]))]));
  const margins = [];
  for (const k of KINDS)
    for (let deg = 7.5; deg < 360; deg += 15)
      for (const c of colourTest ? COLOURS[k].test : ["grey"]) {
        const img = render(SPRITES[k], colourTest ? hex(c) : GREY, deg, n, !colourTest);
        const best = {};
        for (const t of templates) best[t.k] = Math.min(best[t.k] ?? Infinity, dist(img, t.img));
        const guess = KINDS.reduce((a, b) => (best[a] <= best[b] ? a : b));
        conf[k][guess]++;
        const other = Math.min(...KINDS.filter((o) => o !== k).map((o) => best[o]));
        margins.push(other / Math.max(best[k], 1e-9));
      }
  const total = Object.values(conf).reduce((s, r) => s + Object.values(r).reduce((a, b) => a + b, 0), 0);
  const right = KINDS.reduce((s, k) => s + conf[k][k], 0);
  margins.sort((a, b) => a - b);
  const wrong = KINDS.flatMap((k) => KINDS.filter((o) => o !== k && conf[k][o]).map((o) => `${k}→${o} ${conf[k][o]}`));
  if (right < total || margins[0] < 1.3) failed = true;
  console.log(
    `${name.padEnd(7)} ${String(n).padStart(2)}px  right ${right}/${total}  worst margin ${margins[0].toFixed(2)}  median ${margins[Math.floor(margins.length / 2)].toFixed(2)}  ${wrong.join(", ")}`,
  );
}
for (const n of [12, 16, 24]) run("shape", n, false);
for (const n of [12, 16, 24]) run("colour", n, true);
process.exitCode = failed ? 1 : 0;
