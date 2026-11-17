// Draws the app's transport pictures (no dependencies: shapes are signed distances, PNGs via node:zlib):
//   node scripts/gen-vehicle-sprites.mjs
// - The map's moving vehicles, seen from above with the front up (the map turns them by heading): the
//   body as a signed distance field (MapLibre tints it the line's colour and rings it white) and the
//   details on top in colour: windscreen, rear window, roof units.
// - One glyph per kind of transport (bus, train, YouBike), front-on, chunky and rounded, white on clear:
//   the app's Icon tints them, and the maps put them on stop and station badges.
import { writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const SIZE = 96;
const C = SIZE / 2;

/** Signed distance from (x, y) to a rounded rectangle centred at (cx, cy); negative inside. */
function roundRect(x, y, cx, cy, hx, hy, r) {
  const qx = Math.abs(x - cx) - (hx - r);
  const qy = Math.abs(y - cy) - (hy - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const sum = Buffer.alloc(4);
  sum.writeUInt32BE(crc(body));
  return Buffer.concat([len, body, sum]);
}
function png(rgba) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(SIZE, 0);
  header.writeUInt32BE(SIZE, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // RGBA
  const rows = Buffer.alloc(SIZE * (SIZE * 4 + 1));
  for (let y = 0; y < SIZE; y++) rgba.copy(rows, y * (SIZE * 4 + 1) + 1, y * SIZE * 4, (y + 1) * SIZE * 4);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** The body as MapLibre's SDF icons read it (TinySDF: 8 px radius, edge at 0.75 alpha). */
function sdf(body) {
  const out = Buffer.alloc(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const d = body(x + 0.5, y + 0.5);
      const a = Math.round(255 - 255 * (d / 8 + 0.25));
      out.writeUInt32BE((0xffffff00 | Math.max(0, Math.min(255, a))) >>> 0, (y * SIZE + x) * 4);
    }
  return out;
}

/** Coloured shapes painted in order, 4×4 samples a pixel for smooth edges. */
function paint(shapes) {
  const out = Buffer.alloc(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      let [r, g, b, a] = [0, 0, 0, 0];
      for (const { d, rgb, alpha } of shapes) {
        let cover = 0;
        for (let sy = 0; sy < 4; sy++)
          for (let sx = 0; sx < 4; sx++) if (d(x + (sx + 0.5) / 4, y + (sy + 0.5) / 4) <= 0) cover++;
        const s = (cover / 16) * alpha;
        if (!s) continue;
        // "Over" compositing in straight alpha.
        const na = s + a * (1 - s);
        [r, g, b] = [0, 1, 2].map((i) => (rgb[i] * s + [r, g, b][i] * a * (1 - s)) / na);
        a = na;
      }
      const i = (y * SIZE + x) * 4;
      out[i] = Math.round(r);
      out[i + 1] = Math.round(g);
      out[i + 2] = Math.round(b);
      out[i + 3] = Math.round(a * 255);
    }
  return out;
}

const GLASS = [15, 23, 42];
const ROOF = [255, 255, 255];
const at = (cx, cy, hx, hy, r) => (x, y) => roundRect(x, y, cx, cy, hx, hy, r);

// A city bus, 40 × 84 px: windscreen at the front, a rear window, and air-conditioning units on the roof.
const bus = {
  body: at(C, C, 20, 42, 9),
  details: [
    { d: at(C, C - 33, 16, 5.5, 3), rgb: GLASS, alpha: 0.88 },
    { d: at(C, C + 37, 13, 2.5, 2), rgb: GLASS, alpha: 0.6 },
    { d: at(C, C - 16, 8, 4, 2), rgb: ROOF, alpha: 0.4 },
    { d: at(C, C + 8, 11, 13, 3), rgb: ROOF, alpha: 0.35 },
  ],
};
// A train, 32 × 92 px with a rounded nose: cab glass and the joints between its coaches.
const train = {
  body: at(C, C, 16, 46, 13),
  details: [
    { d: at(C, C - 37, 11, 4.5, 3), rgb: GLASS, alpha: 0.88 },
    { d: at(C, C - 12, 16, 1.2, 0), rgb: GLASS, alpha: 0.55 },
    { d: at(C, C + 16, 16, 1.2, 0), rgb: GLASS, alpha: 0.55 },
    { d: at(C, C + 2, 4, 36, 2), rgb: ROOF, alpha: 0.22 },
  ],
};

/** Distance to the segment a–b, less a half width: a stroke `w` wide. */
const seg = (ax, ay, bx, by, w) => (x, y) => {
  const [px, py, dx, dy] = [x - ax, y - ay, bx - ax, by - ay];
  const h = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - dx * h, py - dy * h) - w / 2;
};
const disc = (cx, cy, r) => (x, y) => Math.hypot(x - cx, y - cy) - r;
const ring = (cx, cy, r, w) => (x, y) => Math.abs(Math.hypot(x - cx, y - cy) - r) - w / 2;
const union =
  (...fs) =>
  (x, y) =>
    Math.min(...fs.map((f) => f(x, y)));
const cut =
  (f, ...holes) =>
  (x, y) =>
    Math.max(f(x, y), ...holes.map((h) => -h(x, y)));

// Glyphs on a 96 px square, 8 px margin, strokes 9 px: one weight across the set.
const GLYPHS = {
  // A city bus from the front: body, a big windscreen, round headlights, mirrors and two wheels.
  bus: union(
    cut(at(48, 44, 30, 34, 13), at(48, 32, 22, 13, 5), disc(33, 64, 5), disc(63, 64, 5)),
    at(32, 82, 7, 7, 3),
    at(64, 82, 7, 7, 3),
    seg(14, 30, 14, 44, 6),
    seg(82, 30, 82, 44, 6),
  ),
  // A train from the front: a rounded nose, the cab window, headlights, and the rails it runs on.
  train: union(
    cut(at(48, 44, 28, 32, 20), at(48, 34, 18, 10, 4), disc(36, 58, 5), disc(60, 58, 5)),
    seg(36, 76, 26, 90, 8),
    seg(60, 76, 70, 90, 8),
    seg(22, 90, 74, 90, 6),
  ),
  // A bike from the side: two wheels, the frame, the saddle and the handlebar.
  bike: union(
    ring(25, 62, 15, 8),
    ring(71, 62, 15, 8),
    seg(25, 62, 42, 62, 8),
    seg(42, 62, 58, 38, 8),
    seg(58, 38, 34, 38, 8),
    seg(34, 38, 25, 62, 8),
    seg(34, 38, 42, 62, 8),
    seg(58, 38, 71, 62, 8),
    seg(31, 28, 41, 28, 8),
    seg(34, 30, 34, 38, 7),
    seg(58, 38, 54, 24, 7),
    seg(51, 24, 63, 24, 7),
  ),
};

const dir = new URL("../assets/images/", import.meta.url);
for (const [name, shape] of Object.entries(GLYPHS)) {
  writeFileSync(new URL(`glyph-${name}.png`, dir), png(paint([{ d: shape, rgb: [255, 255, 255], alpha: 1 }])));
  // The map's copy, as a distance field so each badge can tint it (white on a stop, dark on a YouBike).
  writeFileSync(new URL(`glyph-${name}-sdf.png`, dir), png(sdf(shape)));
}
// PREVIEW=dir: each glyph on its badge colour, to look at.
if (process.env.PREVIEW) {
  const BADGE = { bus: [15, 123, 63], train: [29, 78, 158], bike: [245, 180, 0] };
  for (const [name, shape] of Object.entries(GLYPHS))
    writeFileSync(
      `${process.env.PREVIEW}/preview-${name}.png`,
      png(
        paint([
          { d: disc(48, 48, 48), rgb: BADGE[name], alpha: 1 },
          {
            d: (x, y) => shape((x - 48) / 0.62 + 48, (y - 48) / 0.62 + 48) * 0.62,
            rgb: name === "bike" ? [26, 19, 0] : [255, 255, 255],
            alpha: 1,
          },
        ]),
      ),
    );
}
for (const [name, v] of Object.entries({ bus, train })) {
  writeFileSync(new URL(`${name}-sdf.png`, dir), png(sdf(v.body)));
  writeFileSync(new URL(`${name}-details.png`, dir), png(paint(v.details)));
  // The body as a plain white mask, for screens that tint it themselves (the route strips).
  writeFileSync(new URL(`${name}-body.png`, dir), png(paint([{ d: v.body, rgb: [255, 255, 255], alpha: 1 }])));
}
console.log("wrote bus and train sprites");
