import type { Itinerary } from "@twc/contracts";
import { describe, expect, it } from "vitest";
import {
  ACT_FLOOR_S,
  type Cue,
  type Film,
  type Frame,
  LIMIT_S,
  planFilm,
  poseAt,
  readSeconds,
  SAMPLES,
  SETTLE_S,
  SHARE_PT,
  type Shot,
  STREET_ZOOM,
  SWAP_M,
  shotAt,
} from "./film";
import everyJson from "./film.every.fixture.json";
import museumJson from "./film.museum.fixture.json";
import { decodeLine } from "./geo";

// Two real planner answers: a bus trip to the Palace Museum, and one trip with every vehicle
// (walk, YouBike, HSR, metro, bus) and three transfer walks of 208, 460 and 88 m.
const every = everyJson as unknown as Itinerary;
const museum = museumJson as unknown as Itinerary;
// A phone's map in points, less the film's top and bottom panels.
const frame: Frame = { width: 411, height: 914, top: 132, bottom: 168 };
// A card's reading time as the screen gives it: longer with two things to do.
const read = (card: Cue[]) => 2.5 * card.length;

/** The camera's moves through a film: zoom levels crossed in all, and the most in a second. */
function travel(film: Film) {
  let [levels, peak, zoom] = [0, 0, film.overview.zoom];
  for (const s of film.shots) {
    const [to, move] = [s.chase?.zoom ?? s.zoom, s.land - s.glide];
    if (move > 0) {
      levels += Math.abs(to - zoom);
      peak = Math.max(peak, Math.abs(to - zoom) / move);
    }
    zoom = to;
  }
  return { levels, peak };
}
const transferWalks = (trip: Itinerary, film: Film) =>
  film.shots.filter(
    (s, i) =>
      s.kind === "walk" &&
      trip.legs[i - 1]?.mode !== "WALK" &&
      !!trip.legs[i + 1] &&
      trip.legs[i + 1]?.mode !== "WALK" &&
      i > 0,
  );

describe("planFilm", () => {
  for (const [name, trip] of Object.entries({ museum, every }))
    for (const chase of [false, true])
      for (const oldWalks of [false, true])
        it(`${name}${chase ? ", chase" : ""}${oldWalks ? ", old walks" : ""}: a minute or less, each card read before its vehicle moves, no act under its floor, vehicle in the free frame`, () => {
          const film = planFilm(trip, frame, { chase, oldWalks, read });
          expect(film.over).toBe(false);
          expect(film.seconds).toBeLessThanOrEqual(LIMIT_S + 1e-9);
          film.shots.forEach((s, i) => {
            expect(s.to - s.from).toBeGreaterThanOrEqual(ACT_FLOOR_S - 1e-9);
            // One thing at a time: the camera lands, the scene stands still, then the vehicle goes.
            expect(s.land).toBeGreaterThanOrEqual(s.glide);
            expect(s.from - s.land).toBeGreaterThanOrEqual(SETTLE_S - 1e-9);
            if (s.card) {
              expect(s.from - s.glide).toBeGreaterThanOrEqual(read(s.card) - 1e-9);
              expect(s.cardTo).toBeGreaterThanOrEqual(s.from);
            }
            expect(s.knotT).toEqual([...s.knotT].sort((a, b) => a - b));
            expect(s.knotS).toEqual([...s.knotS].sort((a, b) => a - b));
            for (let n = 0; n <= SAMPLES; n++) {
              expect(s.xs[n]).toBeGreaterThanOrEqual(0);
              expect(s.xs[n]).toBeLessThanOrEqual(frame.width);
              expect(s.ys[n]).toBeGreaterThanOrEqual(frame.top);
              expect(s.ys[n]).toBeLessThanOrEqual(frame.height - frame.bottom);
            }
            expect(poseAt(s, s.from).x).toBeCloseTo(s.xs[0] as number, 3);
            expect(poseAt(s, s.to).x).toBeCloseTo(s.xs[SAMPLES] as number, 1);
            expect(shotAt(film.shots, (s.glide + s.to) / 2)).toBe(i);
          });
        });

  it("a transfer walk is 80 pt or more on its stage, at street zoom or closer when it has its own", () => {
    const film = planFilm(every, frame, { chase: true });
    const walks = transferWalks(every, film);
    expect(walks.map((s) => Math.round(s.meters))).toEqual([208, 460, 88]);
    for (const s of walks) if (s.meters >= SWAP_M) expect(s.pathPt).toBeGreaterThanOrEqual(SHARE_PT);
    // The 208 m walk plays on the YouBike's stage with no camera move; the other two get their own.
    expect(walks.map((s) => s.land - s.glide > 0)).toEqual([false, true, true]);
    // The 460 m walk would be 120 pt long at z14.1: the street floor shows it at z15.
    expect(walks.map((s) => Math.round(s.pathPt))).toEqual([88, 219, 120]);
    expect(walks.slice(1).map((s) => s.zoom >= STREET_ZOOM)).toEqual([true, true]);
    // The camera's travel was to stay within 30 zoom levels: the street floor takes it 0.2 past.
    const moved = travel(film);
    expect(moved.levels).toBeCloseTo(30.2, 1);
    // No camera move crosses zoom levels faster than MapLibre's own flights do (2.5 a second).
    expect(moved.peak).toBeLessThanOrEqual(2.5);
  });

  it("a card's reading time follows its words: Latin 17 a second, Chinese 7, Japanese 4, Korean 9, 7 s at most", () => {
    expect(readSeconds("Get off at Lingtou", "en")).toBeCloseTo(18 / 17, 6);
    expect(readSeconds("在Lingtou下車", "zh-TW")).toBeCloseTo(7 / 17 + 3 / 7, 6);
    expect(readSeconds("下車", "ja")).toBeCloseTo(2 / 4, 6);
    expect(readSeconds("하차", "ko")).toBeCloseTo(2 / 9, 6);
    expect(readSeconds("x".repeat(500), "en")).toBe(7);
  });

  it("the walk rule before it showed those walks 2, 50 and 11 pt long", () => {
    const film = planFilm(every, frame, { oldWalks: true });
    expect(transferWalks(every, film).map((s) => Math.round(s.pathPt))).toEqual([2, 50, 11]);
    expect(travel(film).levels).toBeCloseTo(20.07, 2);
  });

  it("a chase is the HSR leg alone, with no card over it and the camera on the line", () => {
    const [plain, film] = [planFilm(every, frame), planFilm(every, frame, { chase: true })];
    expect(plain.shots.some((s) => s.chase)).toBe(false);
    expect(planFilm(museum, frame, { chase: true }).shots.some((s) => s.chase)).toBe(false);
    const i = film.shots.findIndex((s) => s.chase);
    const s = film.shots[i] as Shot;
    const chase = s.chase as NonNullable<Shot["chase"]>;
    expect(film.shots.filter((x) => x.chase).map((x) => x.kind)).toEqual(["hsr"]);
    for (const x of film.shots)
      if (x.card) expect(Math.min(x.cardTo, s.to) - Math.max(x.glide, s.from)).toBeLessThanOrEqual(1e-9);
    // The line flows under the train at about 160 pt a second, squeezed film or not.
    expect((s.pathPt * 2 ** (chase.zoom - s.zoom)) / (s.to - s.from)).toBeCloseTo(160, -1);
    // Its places are on the line: no more than half a point off at the chase's zoom.
    const world = ([lon, lat]: number[]) => {
      const r = ((lat as number) * Math.PI) / 180;
      return [
        (((lon as number) + 180) / 360) * 512,
        ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 512,
      ] as const;
    };
    const line = decodeLine((every.legs[i] as { geometry: string }).geometry).map(world);
    for (const p of chase.pts.map(world)) {
      let off = Infinity;
      for (let k = 1; k < line.length; k++) {
        const [a, b] = [line[k - 1] as readonly [number, number], line[k] as readonly [number, number]];
        const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
        const f = Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1e-12)));
        off = Math.min(off, Math.hypot(p[0] - a[0] - dx * f, p[1] - a[1] - dy * f));
      }
      expect(off * 2 ** chase.zoom).toBeLessThanOrEqual(0.5);
    }
    // Its heading holds at each end.
    expect(new Set(s.bearings.slice(-5)).size).toBe(1);
    expect(new Set(s.bearings.slice(0, 5)).size).toBe(1);
  });
});
