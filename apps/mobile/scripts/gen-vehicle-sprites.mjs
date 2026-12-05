// Draws the app's transport pictures (no dependencies: shapes are signed distances, PNGs via node:zlib):
//   node scripts/gen-vehicle-sprites.mjs
// - The map's moving vehicles, seen from above with the front up (the map turns them by heading): the
//   body as a signed distance field (MapLibre tints it the line's colour and rings it white) and the
//   details on top in colour: windscreen, rear window, roof units.
// - One glyph per kind of transport (bus, train, YouBike), front-on, chunky and rounded, white on clear:
//   the app's Icon tints them, and the maps put them on stop and station badges.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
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
/** Distance to the segment a–b, less a half width: a stroke `w` wide. */
const seg = (ax, ay, bx, by, w) => (x, y) => {
  const [px, py, dx, dy] = [x - ax, y - ay, bx - ax, by - ay];
  const h = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - dx * h, py - dy * h) - w / 2;
};
const disc = (cx, cy, r) => (x, y) => Math.hypot(x - cx, y - cy) - r;
const union =
  (...fs) =>
  (x, y) =>
    Math.min(...fs.map((f) => f(x, y)));
const inter =
  (...fs) =>
  (x, y) =>
    Math.max(...fs.map((f) => f(x, y)));
const SHADE = [0, 0, 0];
const HEADLIGHT = [255, 244, 200];
const TAIL_LIGHT = [255, 64, 64];
/** Its long sides a shade darker than the roof, `inset` px in: a body seen from above has some depth. */
const sides = (body, hw, inset = 3.2) => ({
  d: (x, y) => Math.max(body(x, y), hw - inset - Math.abs(x - C)),
  rgb: SHADE,
  alpha: 0.16,
});
/** A pair of lamps `dx` either side of the middle. */
const lamps = (dx, y, r, rgb, alpha = 1) => [-1, 1].map((side) => ({ d: disc(C + side * dx, y, r), rgb, alpha }));

// A Taipei city bus from above, 36 × 74 px: one boxy body, shorter and wider than any train (a bus is the
// only vehicle not in cars), the mirrors it holds out ahead on stalks, the windscreen, headlights and tail
// lights, the big air conditioner on its roof with its grille, two roof hatches, and the rear window.
const bus = (() => {
  const [hw, top, bottom] = [18, 13, 87];
  const mid = (top + bottom) / 2;
  const half = (bottom - top) / 2;
  // Square at the back, its front corners a little rounder.
  const shell = inter(at(C, mid, hw, half, 4), at(C, mid + 8, hw, half + 8, 7));
  const mirrors = [-1, 1].flatMap((side) => [
    seg(C + side * (hw - 1), top + 4, C + side * (hw + 4), top + 0.5, 2),
    at(C + side * (hw + 4.5), top + 1.5, 1.6, 3, 1),
  ]);
  return {
    body: union(shell, ...mirrors),
    details: [
      sides(shell, hw),
      { d: at(C, top + 8, hw - 2.5, 4, 2.5), rgb: GLASS, alpha: 0.9 },
      ...[-1, 1].map((side) => ({ d: at(C + side * (hw + 4.5), top + 1.5, 1, 2.2, 0.8), rgb: GLASS, alpha: 0.7 })),
      { d: at(C, top + 24, hw - 5, 8, 2.5), rgb: ROOF, alpha: 0.45 },
      ...[-3.5, 0, 3.5].map((dy) => ({ d: at(C, top + 24 + dy, hw - 7.5, 0.6, 0), rgb: GLASS, alpha: 0.28 })),
      { d: at(C, top + 44, 5, 3.5, 1), rgb: ROOF, alpha: 0.38 },
      { d: at(C, top + 58, 5, 3.5, 1), rgb: ROOF, alpha: 0.38 },
      { d: at(C, bottom - 4, hw - 4, 2, 1.5), rgb: GLASS, alpha: 0.55 },
      ...lamps(hw - 3.5, top + 1.5, 2, HEADLIGHT),
      ...lamps(hw - 3, bottom - 1.6, 1.6, TAIL_LIGHT, 0.95),
    ],
  };
})();

/** A single-arm pantograph seen from above, its head across the roof at `y`: what says "electric train". */
const pantograph = (y, w) =>
  [seg(C - w, y, C + w, y, 1.5), seg(C + 1.5, y, C - 3.5, y + 6.5, 1.3), at(C - 3.5, y + 7, 3, 1, 0.5)].map((d) => ({
    d,
    rgb: GLASS,
    alpha: 0.75,
  }));

// A Taiwan Railway EMU from above, 32 × 90 px, like the EMU3000: one long body (none of the metro's gaps)
// with blunt rounded cab ends, three coaches with the joints between them, a curved windscreen, a
// pantograph on the middle coach, air conditioners on a pale roof band, headlights and tail lights.
const train = (() => {
  const hw = 16;
  const body = at(C, C, hw, 45, 10);
  const glass = (front) => (x, y) => {
    const v = front ? y : 2 * C - y;
    return Math.max(body(x, y) + 3.2, 7.5 + 0.05 * (x - C) ** 2 - v, v - (15 + 0.02 * (x - C) ** 2));
  };
  return {
    body,
    details: [
      sides(body, hw),
      { d: glass(true), rgb: GLASS, alpha: 0.9 },
      { d: glass(false), rgb: GLASS, alpha: 0.5 },
      // One pale roof band its whole length (the metro's roof units are separate), air conditioners on it.
      { d: (x, y) => Math.max(body(x, y), Math.abs(x - C) - 6, 18 - y, y - 78), rgb: ROOF, alpha: 0.24 },
      ...[24, 58, 72].map((y) => ({ d: at(C, y, 6, 3.3, 1.2), rgb: ROOF, alpha: 0.3 })),
      ...[33, 63].map((y) => ({
        d: (x, yy) => Math.max(body(x, yy), at(C, y, hw, 1.3, 0)(x, yy)),
        rgb: GLASS,
        alpha: 0.8,
      })),
      ...pantograph(43, 9),
      ...lamps(hw - 4, 6.2, 2, HEADLIGHT),
      ...lamps(hw - 4, 89.6, 1.6, TAIL_LIGHT, 0.95),
    ],
  };
})();

// A Taipei metro set from above, 21 × 90 px, as Mini Tokyo 3D draws trains: three slim cars end to end,
// joined by narrower gangways (the notches say "cars"), flat cabs at both ends, two roof units a car,
// headlights ahead and red tail lights behind (a metro runs either way: the lamps say which way it goes).
// No other vehicle is in cars, so a metro train reads as one in any line's colour, Bannan blue beside a
// blue TRA train included.
const metro = (() => {
  const [hw, top, bottom, gap, gang] = [10.5, 3, 93, 3, 5.5];
  const L = (bottom - top - 2 * gap) / 3;
  const mid = [0, 1, 2].map((i) => top + L / 2 + i * (L + gap));
  const joints = [mid[0] + L / 2 + gap / 2, mid[1] + L / 2 + gap / 2];
  // The end cars' cabs are rounder at the outer end only.
  const car = (cy, cab) =>
    cab ? inter(at(C, cy, hw, L / 2, 3), at(C, cy + cab, hw, L / 2 + 8, 6)) : at(C, cy, hw, L / 2, 3);
  const body = union(
    car(mid[0], 8),
    car(mid[1]),
    car(mid[2], -8),
    ...joints.map((j) => at(C, j, gang, gap / 2 + 1.5, 1)),
  );
  return {
    body,
    details: [
      sides(body, hw),
      ...joints.map((j) => ({ d: at(C, j, gang, gap / 2 + 0.2, 0), rgb: GLASS, alpha: 0.45 })),
      ...[mid[0] + 3, mid[1], mid[2] - 3].flatMap((y) => [
        { d: at(C, y - 6, hw - 5, 3.2, 1.2), rgb: ROOF, alpha: 0.42 },
        { d: at(C, y + 6, hw - 5, 3.2, 1.2), rgb: ROOF, alpha: 0.42 },
      ]),
      { d: at(C, top + 7, hw - 2.2, 3, 1.6), rgb: GLASS, alpha: 0.9 },
      { d: at(C, bottom - 7, hw - 2.2, 3, 1.6), rgb: GLASS, alpha: 0.55 },
      ...lamps(hw - 3.3, top + 2.2, 2.1, HEADLIGHT),
      ...lamps(hw - 3.3, bottom - 2.4, 1.6, TAIL_LIGHT, 0.95),
    ],
  };
})();

/** THSR's signature orange, the stripes of its white trains. */
export const HSR_TINT = "#E8731A";
const HSR_ORANGE = [0xe8, 0x73, 0x1a];
// A high-speed train from above, 21 × 92 px, in THSR's livery: the only white vehicle on the map, long
// and slim as a train is, with the 700T's long duck-bill nose as seen from above: it narrows to a broad,
// flat bill with a rounded end (a pointed tip on a white hull reads as a speedboat). A windscreen wraps
// round it, orange and black stripes run down both sides from the cab back, a dark edge shows it on the
// light map too, and it has three coaches, a pantograph, roof units and tail lights like the other trains.
const [HW, NOSE, TIP, REAR] = [10.5, 34, 2, 94];
// The nose is a rounded cone: straight sides from the body's full width at NOSE, running into a round
// bill end BILL in radius at the tip, so its outline never kinks.
const BILL = 0.62 * HW;
const REACH = NOSE - TIP - BILL; // from the body to the bill end's centre
const [SB, SA] = [(HW - BILL) / REACH, Math.sqrt(1 - ((HW - BILL) / REACH) ** 2)];
/** Signed distance to the nose (Inigo Quilez's uneven capsule), measured from the body's end up. */
function noseDist(x, y) {
  const [px, py] = [Math.abs(x - C), NOSE - y];
  const k = SA * py - SB * px;
  if (k < 0) return Math.hypot(px, py) - HW;
  if (k > SA * REACH) return Math.hypot(px, py - REACH) - BILL;
  return SA * px + SB * py - HW;
}
/** Half the train's width at height y: the body's, narrowing along the nose to the bill. */
function halfW(y) {
  const py = NOSE - y;
  if (py <= 0) return HW;
  if (py >= REACH + BILL * SB) return Math.sqrt(Math.max(0, BILL ** 2 - (py - REACH) ** 2));
  return Math.min(HW, (HW - SB * py) / SA);
}
const hsrTail = at(C, (NOSE - 10 + REAR) / 2, HW, (REAR - NOSE + 10) / 2, 5);
const hsrBody = (x, y) => (y >= NOSE ? hsrTail(x, y) : noseDist(x, y));
/** A stripe `from`–`to` px in from the sides, from height `start` back. */
const stripe = (from, to, start) => (x, y) => {
  const inset = halfW(y) - Math.abs(x - C);
  return Math.max(hsrBody(x, y), from - inset, inset - to, start - y);
};
const hsr = {
  body: hsrBody,
  details: [
    { d: hsrBody, rgb: [255, 255, 255], alpha: 1 },
    { d: stripe(0.6, 3, 24), rgb: HSR_ORANGE, alpha: 1 },
    { d: stripe(3, 3.7, 28), rgb: [30, 30, 30], alpha: 0.8 },
    { d: (x, y) => Math.abs(hsrBody(x, y) + 0.5) - 0.5, rgb: [40, 36, 32], alpha: 0.75 },
    // The windscreen, curved where the nose meets the roof.
    {
      d: (x, y) =>
        Math.max(Math.abs(x - C) - (halfW(y) - 3), 19 + 0.08 * (x - C) ** 2 - y, y - (28 + 0.03 * (x - C) ** 2)),
      rgb: GLASS,
      alpha: 0.9,
    },
    ...[45, 85].map((y) => ({ d: at(C, y, HW - 4.5, 3, 1), rgb: [190, 194, 200], alpha: 0.8 })),
    ...pantograph(62, 6),
    // Coach joints across its full width.
    ...[56, 75].map((y) => ({ d: at(C, y, HW - 0.6, 0.9, 0), rgb: [90, 90, 90], alpha: 0.75 })),
    ...lamps(HW - 3, REAR - 2, 1.4, TAIL_LIGHT, 0.95),
  ],
};

/** Signed distance to the line through a and b, negative on its upper side (for left-to-right lines). */
const above = (ax, ay, bx, by) => (x, y) => {
  const [nx, ny] = [-(by - ay), bx - ax];
  return (nx * (x - ax) + ny * (y - ay)) / Math.hypot(nx, ny);
};

const ring = (cx, cy, r, w) => (x, y) => Math.abs(Math.hypot(x - cx, y - cy) - r) - w / 2;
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
  // A metro train in its tunnel: the arch metro signs use (a train underground), the train's flat
  // face, its cab window and headlights. Sets MRT apart from TRA's train on its rails.
  metro: union(
    cut(ring(48, 46, 37, 9), (_x, y) => 46 - y),
    seg(11, 46, 11, 88, 9),
    seg(85, 46, 85, 88, 9),
    cut(at(48, 62, 22, 26, 8), at(48, 53, 14, 9, 3), disc(38, 76, 4.5), disc(58, 76, 4.5)),
  ),
  // A high-speed train from the side, nose forward with speed lines behind it: the shape riders
  // know from the 700T and that no other kind here has. Window band, cab window, and its track.
  hsr: union(
    cut(at(59, 55, 33, 17, 8), above(56, 38, 96, 70), at(46, 49, 16, 4, 2), at(71, 55, 4.5, 3.5, 1.5)),
    seg(10, 45, 19, 45, 7),
    seg(6, 56, 19, 56, 7),
    seg(10, 67, 19, 67, 7),
    seg(22, 85, 90, 85, 7),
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

// Each glyph in the middle of its square. The track under the HSR train put it 15 px low, so it sat
// low beside every label and in every badge; the others were 1 to 5 px low.
for (const [name, shape] of Object.entries(GLYPHS)) {
  const rows = [];
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) if (shape(x + 0.5, y + 0.5) < 0) rows.push(y);
  const down = (rows[0] + rows[rows.length - 1] + 1) / 2 - SIZE / 2;
  GLYPHS[name] = (x, y) => shape(x, y + down);
}

/**
 * The pointer a picked bus stop wears to say which way its buses drive off: a small arrowhead near
 * the top edge, so turning the picture about its middle carries it round the stop's badge.
 */
const heading = (x, y) => {
  const pts = [
    [48, 6],
    [57, 19],
    [39, 19],
  ];
  let [d, inside] = [Number.POSITIVE_INFINITY, true];
  pts.forEach(([ax, ay], i) => {
    const [bx, by] = pts[(i + 1) % 3];
    d = Math.min(d, seg(ax, ay, bx, by, 0)(x, y));
    if ((bx - ax) * (y - ay) - (by - ay) * (x - ax) < 0) inside = false;
  });
  // Rounded a little, like the glyphs.
  return (inside ? -d : d) - 1.5;
};

/** The vehicles seen from above, for scripts that judge them (they draw with `paint`). */
export const SPRITES = { bus, train, metro, hsr };
export { paint, png, SIZE };

// Run directly, it writes the images; imported, it only hands out the shapes.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = new URL("../assets/images/", import.meta.url);
  for (const [name, shape] of Object.entries(GLYPHS)) {
    writeFileSync(new URL(`glyph-${name}.png`, dir), png(paint([{ d: shape, rgb: [255, 255, 255], alpha: 1 }])));
    // The map's copy, as a distance field so each badge can tint it (white on a stop, dark on a YouBike).
    writeFileSync(new URL(`glyph-${name}-sdf.png`, dir), png(sdf(shape)));
  }
  // PREVIEW=dir: each glyph on its badge colour, to look at.
  if (process.env.PREVIEW) {
    const BADGE = {
      bus: [15, 123, 63],
      train: [29, 78, 158],
      metro: [196, 140, 49],
      hsr: [29, 78, 158],
      bike: [245, 180, 0],
    };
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
  writeFileSync(new URL("heading-sdf.png", dir), png(sdf(heading)));
  for (const [name, v] of Object.entries({ bus, train, metro, hsr })) {
    writeFileSync(new URL(`${name}-sdf.png`, dir), png(sdf(v.body)));
    writeFileSync(new URL(`${name}-details.png`, dir), png(paint(v.details)));
    // The body as a plain white mask, for screens that tint it themselves (the route strips).
    writeFileSync(new URL(`${name}-body.png`, dir), png(paint([{ d: v.body, rgb: [255, 255, 255], alpha: 1 }])));
  }
  console.log("wrote bus, train, metro and HSR sprites");
}
