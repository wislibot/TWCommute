import { describe, expect, it } from "vitest";
import {
  androidPose,
  DECLINATION,
  enterMs,
  HOLD_MS,
  LOOK_PITCH,
  LOOK_ZOOM_FAR,
  LOOK_ZOOM_NEAR,
  LOWERED,
  type Look,
  type LookEvent,
  lookCenter,
  lookFrame,
  lookStep,
  lookZoom,
  nextLift,
  type Pose,
  pitchFor,
  turnBetween,
} from "./lift";

type Q = [number, number, number, number]; // w, x, y, z
const turnAbout = (deg: number, [x, y, z]: [number, number, number]): Q => {
  const h = (deg * Math.PI) / 360;
  return [Math.cos(h), x * Math.sin(h), y * Math.sin(h), z * Math.sin(h)];
};
const times = (a: Q, b: Q): Q => [
  a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
  a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
  a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
  a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0],
];

/**
 * The pose read from a phone that faces `facing` (degrees from magnetic north), tilted up from flat
 * by `tilt` and turned by `spin` about its screen (90: held sideways): Android's quaternion in
 * east-north-up, as Reanimated passes it on.
 */
function pose(facing: number, tilt: number, spin = 0): Pose {
  const [w, x, y, z] = times(
    turnAbout(-facing, [0, 0, 1]),
    times(turnAbout(tilt, [1, 0, 0]), turnAbout(spin, [0, 0, 1])),
  );
  return androidPose(x, z, -y, w);
}
const trueBearing = (magnetic: number) => (magnetic + DECLINATION + 360) % 360;

describe("androidPose", () => {
  it("reads where the phone looks, flat, upright and between", () => {
    for (const facing of [0, 45, 90, 180, 270, 315]) {
      for (const tilt of [0, 30, 60, 90, 110]) {
        const p = pose(facing, tilt);
        expect(Math.abs(turnBetween(p.heading, trueBearing(facing)))).toBeLessThan(1e-9);
        expect(p.tilt).toBeCloseTo(tilt, 9);
        expect(p.up).toBeCloseTo(Math.sin((tilt * Math.PI) / 180), 9);
      }
    }
  });

  it("matches the emulator: flat north, upright north and upright east", () => {
    // Read on the Android emulator with scripted sensors (Nov 29): 360°, 360° and 89° before declination.
    expect(pose(0, 0).heading).toBeCloseTo(trueBearing(0), 6);
    expect(pose(0, 90).heading).toBeCloseTo(trueBearing(0), 6);
    expect(pose(90, 90).heading).toBeCloseTo(trueBearing(90), 6);
  });

  it("tells a phone held sideways or upside down by its top edge", () => {
    expect(pose(0, 90, 90).up).toBeCloseTo(0, 9);
    expect(pose(0, 90, 180).up).toBeCloseTo(-1, 9);
  });
});

describe("nextLift", () => {
  const down = { lifted: false, since: -1 };
  const run = (poses: [number, Pose][]) => poses.reduce((l, [t, p]) => nextLift(l, p, t), down);

  it("lifts once the phone has been upright for HOLD_MS, and drops the same way", () => {
    const up = pose(0, 85);
    expect(
      run([
        [0, up],
        [HOLD_MS - 1, up],
      ]).lifted,
    ).toBe(false);
    const lifted = run([
      [0, up],
      [HOLD_MS, up],
    ]);
    expect(lifted.lifted).toBe(true);
    const flat = pose(0, 20);
    expect(nextLift(nextLift(lifted, flat, 1000), flat, 1000 + HOLD_MS - 1).lifted).toBe(true);
    expect(nextLift(nextLift(lifted, flat, 1000), flat, 1000 + HOLD_MS).lifted).toBe(false);
  });

  it("ignores a passing swing, and holds between the two tilts", () => {
    const up = pose(0, 85);
    expect(
      run([
        [0, up],
        [200, pose(0, 40)],
        [400, up],
        [600, up],
      ]).lifted,
    ).toBe(false);
    const lifted = run([
      [0, up],
      [HOLD_MS, up],
    ]);
    expect(nextLift(nextLift(lifted, pose(0, 62), 1000), pose(0, 62), 5000).lifted).toBe(true);
    expect(
      run([
        [0, pose(0, 62)],
        [5000, pose(0, 62)],
      ]).lifted,
    ).toBe(false);
  });

  it("does not lift a phone held sideways or upside down", () => {
    expect(
      run([
        [0, pose(0, 90, 70)],
        [1000, pose(0, 90, 70)],
      ]).lifted,
    ).toBe(false);
    expect(
      run([
        [0, pose(0, 90, 180)],
        [1000, pose(0, 90, 180)],
      ]).lifted,
    ).toBe(false);
  });
});

describe("lookStep", () => {
  /** Readings every 16 ms (about what the sensor gives) of phones that face `facing(t)`. */
  function play(from: Look, ms: number, facing: (t: number) => number, tilt = 85, tiltFollow = false) {
    let look = from;
    const events: (LookEvent & { t: number })[] = [];
    for (let t = from.at; t <= from.at + ms; t += 16) {
      const [next, e] = lookStep(look, pose(facing(t), tilt), t, tiltFollow);
      look = next;
      if (e) events.push({ ...e, t });
    }
    return { look, events };
  }
  const lifted = () => play({ ...LOWERED, at: 1000 }, 400, () => 0).look;

  it("lifts toward where the phone looks, at the look tilt", () => {
    const { events } = play({ ...LOWERED, at: 1000 }, 400, () => 90);
    expect(events[0]).toMatchObject({ kind: "lift", pitch: LOOK_PITCH });
    expect(events[0].heading).toBeCloseTo(trueBearing(90), 6);
    expect(events.filter((e) => e.kind === "lift")).toHaveLength(1);
  });

  it("rests while the phone is held still, through a natural sway", () => {
    const start = lifted();
    expect(play(start, 3000, (t) => 0.3 * Math.sin(t / 50)).events).toEqual([]);
    // About what a hand held still did on a Xiaomi 14: a slow ±2° sway with a little tremor.
    const sway = (t: number) => 2 * Math.sin(t / 400) + 0.4 * Math.sin(t / 15);
    expect(play(start, 5000, sway).events).toEqual([]);
  });

  it("turns with the phone, at most every 30 ms, each move easing on to the next, then rests", () => {
    const start = lifted();
    // 120° a second for 1.5 s, then still.
    const { look, events } = play(start, 2500, (t) => Math.min(180, ((t - start.at) / 1000) * 120));
    expect(events.length).toBeGreaterThan(20);
    const pairs = events.slice(1).map((e, i) => [events[i], e]);
    for (const [a, b] of pairs.slice(0, -1)) {
      expect(b.t - a.t).toBeGreaterThanOrEqual(30);
      expect(b.ms).toBeGreaterThanOrEqual(b.t - a.t);
    }
    // It stops where the phone did, and rests.
    expect(Math.abs(turnBetween(events.at(-1)?.heading ?? 0, trueBearing(180)))).toBeLessThan(1);
    expect(look.turning).toBeNull();
    expect(play(look, 2000, (t) => 180 + 2 * Math.sin(t / 400)).events).toEqual([]);
  });

  it("follows a slow turn once it passes the dead zone, without stopping", () => {
    const start = lifted();
    // 10° a second for 2 s.
    const { events } = play(start, 2000, (t) => Math.min(20, ((t - start.at) / 1000) * 10));
    expect(events[0].t - start.at).toBeGreaterThan(300);
    expect(events[0].t - start.at).toBeLessThan(600);
    for (const [a, b] of events.slice(1).map((e, i) => [events[i], e])) expect(b.t - a.t).toBeLessThan(100);
  });

  it("follows the phone's tilt only when asked", () => {
    const start = lifted();
    expect(play(start, 1000, () => 0, 75).look.pitch).toBe(LOOK_PITCH);
    expect(play(start, 1000, () => 0, 75, true).look.pitch).toBeCloseTo(pitchFor(75), 1);
  });

  it("drops when the phone is lowered", () => {
    const start = lifted();
    const { events } = play(start, 400, () => 0, 20);
    expect(events.map((e) => e.kind)).toEqual(["drop"]);
  });

  it("follows a phone held low when the view was asked for, from the first reading", () => {
    // Held at a reading tilt of 30°, facing east: never lifted.
    let look: Look = { ...LOWERED, at: 1000 };
    const events: LookEvent[] = [];
    for (let t = 1000; t <= 4000; t += 16) {
      const facing = t < 2000 ? 90 : Math.min(180, 90 + ((t - 2000) / 1000) * 90);
      const [next, e] = lookStep(look, pose(facing, 30), t, false, true);
      look = next;
      if (e) events.push(e);
    }
    expect(events[0]).toMatchObject({ kind: "lift", pitch: LOOK_PITCH });
    expect(events[0].heading).toBeCloseTo(trueBearing(90), 6);
    expect(events.filter((e) => e.kind === "move").length).toBeGreaterThan(10);
    expect(Math.abs(turnBetween(look.heading, trueBearing(180)))).toBeLessThan(1);
    // Asked for no longer, and not lifted: it drops.
    expect(lookStep(look, pose(180, 30), 4016, false, false)[1]).toMatchObject({ kind: "drop" });
  });
});

describe("enterMs", () => {
  it("takes half a second, and up to 0.9 s for a wide turn, either way round", () => {
    expect(enterMs(0)).toBe(500);
    expect(enterMs(60)).toBe(500);
    expect(enterMs(-135)).toBe(675);
    expect(enterMs(180)).toBe(900);
    // Never faster than 200° a second.
    for (const turn of [100, 120, 150, 180]) expect(turn / (enterMs(turn) / 1000)).toBeLessThanOrEqual(200);
  });
});

describe("lookFrame", () => {
  it("puts the rider low in the map left free, and the turn a third down it", () => {
    // 800 points tall, a 150-point banner and a 180-point card: 470 free, from 150 to 620.
    const frame = lookFrame(800, 150, 180);
    expect(frame.rider + 400).toBeCloseTo(150 + 470 * 0.85, 6);
    expect(frame.turn + 400).toBeCloseTo(150 + 470 / 3, 6);
  });

  it("keeps the rider above a sheet raised to the middle of the screen", () => {
    const sheetTop = 800 * 0.55;
    const frame = lookFrame(800, 150, 800 * 0.45);
    expect(frame.rider + 400).toBeLessThan(sheetTop);
    expect(frame.rider + 400).toBeGreaterThan(sheetTop - 60);
  });

  it("falls back to a bare map's frame when the sheet covers nearly everything", () => {
    expect(lookFrame(800, 150, 800 * 0.85)).toEqual(lookFrame(800));
  });
});

describe("lookZoom", () => {
  const frame = lookFrame(800, 150, 180);
  const zoom = (ahead?: number) => lookZoom(ahead, 25.0478, 50, 800, frame);

  it("is the wide zoom with no turn known, and for a turn far ahead", () => {
    expect(zoom()).toBe(LOOK_ZOOM_FAR);
    expect(zoom(400)).toBe(LOOK_ZOOM_FAR);
  });

  it("closes in as the turn nears, down to the near zoom", () => {
    expect(zoom(100)).toBeGreaterThan(zoom(130));
    expect(zoom(100)).toBeLessThan(LOOK_ZOOM_NEAR);
    expect(zoom(20)).toBe(LOOK_ZOOM_NEAR);
    expect(zoom(0)).toBe(LOOK_ZOOM_NEAR);
  });

  it("puts the turn on its line: the center it gives is the right distance from the rider", () => {
    // At the fitted zoom, the ground between the rider's line and the turn's line is the distance to the turn.
    const rider = { lat: 25.0478, lon: 121.517 };
    const z = zoom(100);
    const north = (below: number) => (lookCenter(rider, 0, 50, 800, z, below)[1] - rider.lat) * 111_319.5;
    expect(north(frame.rider) - north(frame.turn)).toBeCloseTo(100, 0);
  });
});

describe("lookCenter", () => {
  const rider = { lat: 25.0478, lon: 121.517 };
  const metersFrom = ([lon, lat]: [number, number]) => ({
    north: (lat - rider.lat) * 111_319.5,
    east: (lon - rider.lon) * 111_319.5 * Math.cos((rider.lat * Math.PI) / 180),
  });

  it("puts the rider below the middle of a flat map by the points asked", () => {
    // 800 points tall at z17.5: 0.383 m a point, so 133 points is 51 m.
    const { north, east } = metersFrom(lookCenter(rider, 0, 0, 800, 17.5, 800 / 6));
    expect(north).toBeCloseTo(51, 0);
    expect(east).toBeCloseTo(0, 6);
  });

  it("looks further ahead on a tilted map, along the heading", () => {
    // Tilted 50°, the ground is foreshortened: the same 133 points cover 70 m with MapLibre's camera.
    const { north, east } = metersFrom(lookCenter(rider, 90, 50, 800, 17.5, 800 / 6));
    expect(east).toBeCloseTo(70, 0);
    expect(north).toBeCloseTo(0, 6);
  });

  it("centers behind the rider when they stand above the middle", () => {
    expect(metersFrom(lookCenter(rider, 0, 50, 800, 17.5, -50)).north).toBeLessThan(0);
  });
});
