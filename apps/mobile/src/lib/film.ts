import type { Itinerary, Leg } from "@twc/contracts";
import { decodeLine } from "@/lib/geo";
import { HSR_TINT, legColor, vehicleKind } from "@/lib/modes";

/**
 * A planned trip as a film of shots, one per leg. A shot has a still camera (its stage) and a vehicle
 * that crosses it on the leg's own times; the camera moves only between shots. An HSR leg can be a
 * chase instead: the camera follows the train. Everything is a pure function of the film's time, so
 * it can be scrubbed.
 *
 * One thing moves at a time: the camera lands, the scene stands still while the rider reads what to
 * do, then the vehicle sets off. The film is as long as its words and moves need, up to LIMIT_S.
 */
export type FilmKind = "walk" | "bike" | "bus" | "metro" | "train" | "hsr";

/** The map's size in points, and how much of its top and bottom the film's own panels cover. */
export interface Frame {
  width: number;
  height: number;
  top: number;
  bottom: number;
}

/** What the rider does at a leg's start: get off leg `leg`, board it, or arrive. The screen says it in its language. */
export interface Cue {
  do: "off" | "board" | "arrive";
  leg: number;
}

export interface Shot {
  kind: FilmKind;
  color: string;
  /**
   * Film seconds: the camera glides in from `glide` to `land`, the scene stands still until `from`,
   * the vehicle moves from `from` to `to`.
   */
  glide: number;
  land: number;
  from: number;
  to: number;
  center: [lon: number, lat: number];
  zoom: number;
  /** How long the leg's path is on that stage, in points. */
  pathPt: number;
  /** The leg in SAMPLES steps of equal distance: points from the map's top-left, and bearings. */
  xs: number[];
  ys: number[];
  bearings: number[];
  /** The speed profile as [share of the leg's time, share of its distance], rising. */
  knotT: number[];
  knotS: number[];
  /** How much of each end is spent speeding up or slowing down. */
  ease: number;
  startMs: number;
  endMs: number;
  /** When the leg before ended: the clock runs from there to `startMs` while the camera moves. */
  beforeMs: number;
  meters: number;
  /** Shares of the distance at which a ride calls at a stop, the last one included. */
  stops: number[];
  /** What the rider has to do here, shown from `glide` to `cardTo`. */
  card?: Cue[];
  cardTo: number;
  /**
   * A chase leg (the HSR alone): no still stage. The camera follows the vehicle at this zoom, and
   * `pts` is the vehicle's place on the line at even moments from `from` to `to`.
   */
  chase?: { zoom: number; pts: [lon: number, lat: number][] };
}

export interface Film {
  shots: Shot[];
  seconds: number;
  overview: { center: [number, number]; zoom: number };
  /** Over the limit even with every leg at its shortest. */
  over: boolean;
}

export const SAMPLES = 64;
export const LIMIT_S = 60;
/** The whole trip first, long enough to take in its shape and read its minutes. */
const OVERVIEW_S = 2;
const ARRIVE_S = 1.5;
/** After a camera move the scene stands still at least this long before its vehicle sets off. */
export const SETTLE_S = 0.4;
export const ACT_FLOOR_S = 1.2;
/** How long a leg's vehicle moves: it grows with the log of its minutes (3 min 2.0 s, 8 min 2.6 s, 30 min 3.6 s). */
const actFor = (minutes: number) => ACT_FLOOR_S + 0.6 * Math.log2(1 + minutes / 2);
/**
 * A camera move: half a second for each zoom level it crosses, between 0.8 and 3.2 s. That is the
 * pace the viewers in van Wijk and Nuij's zoom-and-pan study chose (0.9 screenfuls a second, 0.54 s a
 * level), a little under MapLibre's flyTo default (1.2, 0.41 s a level).
 */
const glideFor = (levels: number) => Math.min(3.2, Math.max(0.8, 0.4 + 0.5 * Math.abs(levels)));
/**
 * How long a card's words take to read, at the fastest pace Netflix's subtitle guides allow for
 * children: a card is names and numbers, not talk. Latin letters and digits 17 a second; wide
 * characters by language, since each carries more. No longer than READ_MAX_S, their longest subtitle.
 */
const READ_CPS = 17;
const WIDE_CPS: Record<string, number> = { "zh-TW": 7, ja: 4, ko: 9 };
const READ_MAX_S = 7;
export function readSeconds(text: string, locale: string): number {
  const wide = [...text].filter((ch) => (ch.codePointAt(0) as number) >= 0x2e80).length;
  return Math.min(READ_MAX_S, ([...text].length - wide) / READ_CPS + wide / (WIDE_CPS[locale] ?? 7));
}
/**
 * A walk between two rides plays on a neighbour's stage, with no camera move, only when its path is
 * at least SHARE_PT long there (two walker badges): shorter, it reads as a pause, not a walk. Otherwise
 * it gets a stage of its own, zoomed until its path is WALK_PT long (three badges) and never past the
 * walk's closest zoom: a full-frame fit made the zoom pump. That stage is at least a street view,
 * STREET_ZOOM, the closest a bus is shown, unless the walk is too long to fit the frame there: a long
 * walk keeps a view of its streets. Under SWAP_M the walker only swaps for the vehicle in place.
 */
export const SHARE_PT = 80;
export const WALK_PT = 120;
export const SWAP_M = 30;
export const STREET_ZOOM = 15;
/** The rule before (`oldWalks`): a walk of this length or less played on the next ride's stage, however small there. */
const OLD_SHARED_WALK_M = 500;
/** A leg's real speeds are read at this many even steps of its time, so the film keeps the slow and fast parts and drops the jitter. */
const KNOT_STEP_S = 0.3;

/** The closest each vehicle is shown: a walk from street level, the HSR from far above. */
const MAX_ZOOM: Record<FilmKind, number> = { walk: 17, bike: 16.2, bus: 15, metro: 14.5, train: 13.5, hsr: 12 };
const EASE: Record<FilmKind, number> = { walk: 0, bike: 0.12, bus: 0.1, metro: 0.06, train: 0.15, hsr: 0.28 };
const PAD = 0.14;
/** A chase leg: the line flows under the vehicle at this many points a second on average; its place is planned at this many even moments. */
const CHASE_PT_S = 160;
const CHASE_MOMENTS = 240;
/** A chase leg's vehicle holds its heading over this many samples at each end: a line's last metres curl into the station under the end ring. */
const HOLD = SAMPLES / 16;

type Pt = [x: number, y: number];

const TILE = 512;
const worldX = (lon: number) => ((lon + 180) / 360) * TILE;
const worldY = (lat: number) => {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * TILE;
};
const latOf = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / TILE))) * 180) / Math.PI;
const lonOf = (x: number) => (x / TILE) * 360 - 180;

export function filmKind(leg: Leg): FilmKind {
  if (leg.mode === "WALK") return "walk";
  if (leg.mode === "BICYCLE") return "bike";
  return vehicleKind(leg.mode, leg.route?.id);
}

/** The camera that fits world points into the frame's free part, no closer than `maxZoom`. */
function stageFor(points: Pt[], frame: Frame, maxZoom: number) {
  let [w, n, e, s] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) {
    w = Math.min(w, x);
    e = Math.max(e, x);
    n = Math.min(n, y);
    s = Math.max(s, y);
  }
  const free = frame.height - frame.top - frame.bottom;
  const scale = Math.min((frame.width * (1 - 2 * PAD)) / (e - w || 1e-9), (free * (1 - 2 * PAD)) / (s - n || 1e-9));
  const zoom = Math.min(maxZoom, Math.log2(scale));
  // The free part's middle sits above the map's when the bottom panel is the taller one.
  const cy = (n + s) / 2 + (frame.bottom - frame.top) / 2 / 2 ** zoom;
  return { cx: (w + e) / 2, cy, zoom };
}

const isRide = (leg: Leg | undefined): leg is Leg => !!leg && leg.mode !== "WALK";

/** What to do at this leg's start: leave the last ride, find the next one, or arrive. */
function cardFor(legs: Leg[], i: number): Cue[] | undefined {
  const [before, leg, after] = [legs[i - 1], legs[i] as Leg, legs[i + 1]];
  const cues: Cue[] = [];
  if (leg.mode === "WALK") {
    if (isRide(before)) cues.push({ do: "off", leg: i - 1 });
    if (isRide(after)) cues.push({ do: "board", leg: i + 1 });
    else if (!after) cues.push({ do: "arrive", leg: i });
  } else if (isRide(before)) cues.push({ do: "off", leg: i - 1 }, { do: "board", leg: i });
  else if (!before) cues.push({ do: "board", leg: i });
  return cues.length ? cues : undefined;
}

/**
 * The film of an itinerary on a map of this frame. `chase`: an HSR leg is followed by the camera.
 * `oldWalks`: the walk rule before SHARE_PT, kept to compare the two on one build. `read`: how many
 * seconds a card takes to read; the screen knows its words (see `readSeconds`).
 */
export function planFilm(
  it: Itinerary,
  frame: Frame,
  {
    chase = false,
    oldWalks = false,
    read = (card: Cue[]) => 1.5 * card.length,
  }: { chase?: boolean; oldWalks?: boolean; read?: (card: Cue[]) => number } = {},
): Film {
  const legs = it.legs;
  const lines = legs.map((leg) =>
    (leg.geometry
      ? decodeLine(leg.geometry)
      : [
          [leg.from.lon, leg.from.lat],
          [leg.to.lon, leg.to.lat],
        ]
    ).map(([lon, lat]) => [worldX(lon as number), worldY(lat as number)] as Pt),
  );
  const lens = lines.map((line) =>
    line.reduce(
      (sum, p, k) => sum + (k ? Math.hypot(p[0] - (line[k - 1] as Pt)[0], p[1] - (line[k - 1] as Pt)[1]) : 0),
      0,
    ),
  );
  const whole = stageFor(lines.flat(), frame, 15);
  const kinds = legs.map(filmKind);
  /** A chase leg has no still stage, so no walk can play on it. */
  const chasing = kinds.map((kind) => chase && kind === "hsr");
  // host[i]: the leg whose stage leg i plays on: its own, or for a walk between two rides a neighbour's.
  const host = legs.map((_, i) => i);
  const stageOf = (c: number, more: number[] = []) =>
    stageFor(
      [...host.flatMap((h, k) => (h === c ? [k] : [])), ...more].flatMap((k) => lines[k] as Pt[]),
      frame,
      MAX_ZOOM[kinds[c] as FilmKind],
    );
  const transfer = (i: number) => kinds[i] === "walk" && isRide(legs[i - 1]) && isRide(legs[i + 1]);
  const real = (k: number) => kinds[k] === "walk" && (legs[k] as Leg).distanceMeters >= SWAP_M;
  legs.forEach((leg, i) => {
    if (oldWalks) {
      if (kinds[i] === "walk" && i > 0 && isRide(legs[i + 1]) && leg.distanceMeters <= OLD_SHARED_WALK_M)
        host[i] = i + 1;
      return;
    }
    if (!transfer(i)) return;
    // The neighbour that shows the walk larger, if every walk on that stage stays SHARE_PT long with this one on it.
    const fits = [i - 1, i + 1]
      .filter((c) => !chasing[c])
      .map((c) => {
        const scale = 2 ** stageOf(c, [i]).zoom;
        const walks = [...host.flatMap((h, k) => (h === c ? [k] : [])), i].filter(real);
        return {
          c,
          pt: (lens[i] as number) * scale,
          least: Math.min(...walks.map((k) => (lens[k] as number) * scale)),
        };
      })
      .filter((fit) => fit.least >= SHARE_PT)
      .sort((a, b) => b.pt - a.pt);
    if (fits[0]) host[i] = fits[0].c;
  });
  const cams = legs.map((_, i) =>
    !oldWalks && transfer(i) && host[i] === i
      ? stageFor(
          lines[i] as Pt[],
          frame,
          Math.min(MAX_ZOOM.walk, Math.max(STREET_ZOOM, Math.log2(WALK_PT / (lens[i] || 1e-9)))),
        )
      : stageOf(host[i] as number),
  );
  const cards = legs.map((_, i) => cardFor(legs, i));
  const reads = cards.map((card) => (card ? read(card) : 0));
  const minutes = legs.map((leg) => (Date.parse(leg.end.scheduled) - Date.parse(leg.start.scheduled)) / 60_000);
  /** Each leg's camera move and act, given the chase legs' zooms. */
  const timing = (zooms: (number | undefined)[]) => {
    // The camera's view for a leg: a chase's own zoom with its tilt counted as one zoom level, or the leg's stage.
    const view = (i: number) =>
      i < 0 || zooms[i] === undefined
        ? { zoom: (i < 0 ? whole : (cams[i] as { zoom: number })).zoom, tilt: 0 }
        : { zoom: zooms[i] as number, tilt: 1 };
    const glides = legs.map((_, i) => {
      const [a, b] = [view(i - 1), view(i)];
      // One stage for both legs: the camera stays.
      if (i > 0 && !a.tilt && !b.tilt && host[i] === host[i - 1]) return 0;
      return glideFor(Math.abs(b.zoom - a.zoom) + Math.abs(b.tilt - a.tilt));
    });
    // A card is up from the camera's first move: the vehicle waits until it has been up long enough to read.
    const holds = legs.map((_, i) => Math.max(SETTLE_S, (reads[i] as number) - (glides[i] as number)));
    const acts = minutes.map(actFor);
    // Too long: shrink every leg's move toward its floor by the same share. The reading time stays.
    const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
    const room = LIMIT_S - OVERVIEW_S - ARRIVE_S - sum(glides) - sum(holds);
    const [total, least] = [sum(acts), ACT_FLOOR_S * legs.length];
    const squeeze = total > room ? Math.max(0, (room - least) / (total - least)) : 1;
    return { glides, holds, acts: acts.map((act) => ACT_FLOOR_S + (act - ACT_FLOOR_S) * squeeze) };
  };
  // A chase leg's zoom comes from its length on the map and its act. A squeezed film changes the act,
  // so the zoom is taken a second time from the acts the first gives.
  const chaseZooms = (acts: number[]) =>
    legs.map((_, i) => (chasing[i] ? Math.log2((CHASE_PT_S * (acts[i] as number)) / (lens[i] || 1e-9)) : undefined));
  const zooms = chaseZooms(timing(chaseZooms(minutes.map(actFor))).acts);
  const { glides, holds, acts } = timing(zooms);

  const shots: Shot[] = [];
  let t = OVERVIEW_S;
  legs.forEach((leg, i) => {
    const kind = kinds[i] as FilmKind;
    const line = lines[i] as Pt[];
    const cam = cams[i] as { cx: number; cy: number; zoom: number };
    // Distance along the line at each vertex, to resample it and to place its stops.
    const along = [0];
    for (let k = 1; k < line.length; k++) {
      const [a, b] = [line[k - 1] as Pt, line[k] as Pt];
      along.push((along[k - 1] as number) + Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
    const length = along.at(-1) || 1e-9;
    const scale = 2 ** cam.zoom;
    const [xs, ys, bearings]: [number[], number[], number[]] = [[], [], []];
    let k = 0;
    for (let n = 0; n <= SAMPLES; n++) {
      const d = (length * n) / SAMPLES;
      while (k < line.length - 2 && (along[k + 1] as number) < d) k++;
      const [a, b] = [line[k] as Pt, line[Math.min(k + 1, line.length - 1)] as Pt];
      const f = Math.min(
        1,
        Math.max(0, (d - (along[k] as number)) / ((along[k + 1] as number) - (along[k] as number) || 1)),
      );
      xs.push(frame.width / 2 + (a[0] + (b[0] - a[0]) * f - cam.cx) * scale);
      ys.push(frame.height / 2 + (a[1] + (b[1] - a[1]) * f - cam.cy) * scale);
    }
    const heading = (p: number, q: number) =>
      (Math.atan2((xs[q] as number) - (xs[p] as number), (ys[p] as number) - (ys[q] as number)) * 180) / Math.PI;
    for (let n = 0; n <= SAMPLES; n++) {
      // A chase leg's vehicle keeps the heading it came in on over each end's sixteenth.
      if (chasing[i] && n <= HOLD) bearings.push(heading(HOLD, 2 * HOLD));
      else if (chasing[i] && n >= SAMPLES - HOLD) bearings.push(heading(SAMPLES - 2 * HOLD, SAMPLES - HOLD));
      else bearings.push(heading(Math.max(0, n - 1), Math.min(SAMPLES, n + 1)));
    }

    const [startMs, endMs] = [Date.parse(leg.start.scheduled), Date.parse(leg.end.scheduled)];
    const act = acts[i] as number;
    // The stops' own times as [share of time, share of distance], in order.
    const [stopT, stopS] = [[0], [0]];
    for (const stop of (leg.stops ?? []).slice(1, -1)) {
      if (!stop.time) continue;
      const [x, y] = [worldX(stop.lon), worldY(stop.lat)];
      let near = 0;
      for (let v = 1; v < line.length; v++) {
        const [p, q] = [line[v] as Pt, line[near] as Pt];
        if (Math.hypot(p[0] - x, p[1] - y) < Math.hypot(q[0] - x, q[1] - y)) near = v;
      }
      const at = (Date.parse(stop.time) - startMs) / (endMs - startMs || 1);
      const s = (along[near] as number) / length;
      // Stops out of order (a loop in the line, a time before the leg's own) are left out.
      if (at <= (stopT.at(-1) as number) || at >= 1 || s <= (stopS.at(-1) as number) || s >= 1) continue;
      stopT.push(at);
      stopS.push(s);
    }
    stopT.push(1);
    stopS.push(1);
    // Read that curve at even steps of time.
    const steps = Math.max(1, Math.min(stopT.length - 1, Math.floor(act / KNOT_STEP_S)));
    const [knotT, knotS] = [[0], [0]];
    for (let n = 1, j = 0; n < steps; n++) {
      const at = n / steps;
      while ((stopT[j + 1] as number) < at) j++;
      const f = (at - (stopT[j] as number)) / ((stopT[j + 1] as number) - (stopT[j] as number));
      knotT.push(at);
      knotS.push((stopS[j] as number) + ((stopS[j + 1] as number) - (stopS[j] as number)) * f);
    }
    knotT.push(1);
    knotS.push(1);

    const land = t + (glides[i] as number);
    const from = land + (holds[i] as number);
    shots.push({
      kind,
      color: kind === "hsr" ? HSR_TINT : legColor(leg.mode, leg.route?.color),
      glide: t,
      land,
      from,
      to: from + act,
      center: [lonOf(cam.cx), latOf(cam.cy)],
      zoom: cam.zoom,
      pathPt: length * scale,
      xs,
      ys,
      bearings,
      knotT,
      knotS,
      ease: EASE[kind],
      startMs,
      endMs,
      beforeMs: i ? Date.parse((legs[i - 1] as Leg).end.scheduled) : startMs,
      meters: leg.distanceMeters,
      stops: leg.stops ? stopS.slice(1) : [],
      card: cards[i],
      // A walk's card stays while the rider walks it; a ride's goes as the vehicle sets off.
      cardTo: leg.mode === "WALK" ? from + act : from,
    });
    const zoom = zooms[i];
    if (zoom !== undefined) {
      const shot = shots.at(-1) as Shot;
      // The vehicle's place on the whole line (not its SAMPLES) at even moments of the leg, easing included.
      const place = Array.from({ length: CHASE_MOMENTS + 1 }, (_, n) => {
        const d = poseAt(shot, shot.from + (act * n) / CHASE_MOMENTS).share * length;
        let v = 0;
        while (v < line.length - 2 && (along[v + 1] as number) < d) v++;
        const [p, q] = [line[v] as Pt, line[v + 1] as Pt];
        const f = (d - (along[v] as number)) / ((along[v + 1] as number) - (along[v] as number) || 1);
        return [lonOf(p[0] + (q[0] - p[0]) * f), latOf(p[1] + (q[1] - p[1]) * f)] as [number, number];
      });
      shot.chase = { zoom, pts: place };
    }
    t = from + act;
  });
  // The last card (the arrival) stays up to the end.
  const last = shots.at(-1);
  if (last?.card) last.cardTo = t + ARRIVE_S;
  return {
    shots,
    seconds: t + ARRIVE_S,
    overview: { center: [lonOf(whole.cx), latOf(whole.cy)], zoom: whole.zoom },
    over: t + ARRIVE_S > LIMIT_S + 1e-6,
  };
}

/** The shot on screen at film second `t`. */
export function shotAt(shots: Shot[], t: number): number {
  "worklet";
  let i = 0;
  while (i < shots.length - 1 && t >= (shots[i + 1] as Shot).glide) i++;
  return i;
}

/** Where a shot's vehicle is at film second `t`: its point, bearing, the clock and its real speed. */
export function poseAt(shot: Shot, t: number) {
  "worklet";
  const u = Math.min(1, Math.max(0, (t - shot.from) / (shot.to - shot.from)));
  // A trapezoid of speed: `ease` of the time speeding up, the same slowing down.
  const a = shot.ease;
  const time =
    a === 0
      ? u
      : u < a
        ? (u * u) / (2 * a * (1 - a))
        : u > 1 - a
          ? 1 - ((1 - u) * (1 - u)) / (2 * a * (1 - a))
          : (u - a / 2) / (1 - a);
  let k = 0;
  while (k < shot.knotT.length - 2 && (shot.knotT[k + 1] as number) <= time) k++;
  const [t0, t1] = [shot.knotT[k] as number, shot.knotT[k + 1] as number];
  const [s0, s1] = [shot.knotS[k] as number, shot.knotS[k + 1] as number];
  const share = s0 + ((s1 - s0) * (time - t0)) / (t1 - t0 || 1);
  const at = Math.min(SAMPLES - 1e-6, Math.max(0, share * SAMPLES));
  const n = Math.floor(at);
  const f = at - n;
  const realSeconds = (shot.endMs - shot.startMs) / 1000;
  return {
    x: (shot.xs[n] as number) + ((shot.xs[n + 1] as number) - (shot.xs[n] as number)) * f,
    y: (shot.ys[n] as number) + ((shot.ys[n + 1] as number) - (shot.ys[n] as number)) * f,
    bearing: shot.bearings[f < 0.5 ? n : n + 1] as number,
    share,
    clockMs:
      t < shot.land
        ? shot.beforeMs + ((shot.startMs - shot.beforeMs) * (t - shot.glide)) / (shot.land - shot.glide || 1)
        : shot.startMs + (shot.endMs - shot.startMs) * time,
    kmh: t < shot.from || u >= 1 ? 0 : (((s1 - s0) / (t1 - t0 || 1)) * shot.meters * 3.6) / (realSeconds || 1),
  };
}
