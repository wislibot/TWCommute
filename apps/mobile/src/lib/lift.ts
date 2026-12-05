/**
 * Lift to look (Settings): on a walk, holding the phone upright in front of you tilts the map into
 * a view of the way ahead that turns with the phone, as a game's camera does; lowering the phone
 * brings the map back. These are its pure parts, run on the UI thread for each rotation-sensor
 * reading; components/transit-map moves the camera.
 */

const DEG = 180 / Math.PI;

/**
 * The compass points this many degrees east of true north over Taiwan: Android's own model
 * (GeomagneticField, Nov 2026) gives −5.4° at Keelung, −5.3° at Taipei and −4.5° at Kenting.
 * Android's rotation sensor is magnetic; the map is true.
 * shortcut: one value for the island (±0.5°); look it up per place if the app leaves Taiwan.
 */
export const DECLINATION = -5;
/** The phone's tilt (0° flat, 90° upright) at which the view lifts, and below which it drops back. */
export const LIFT_AT = 70;
export const DROP_AT = 55;
/** A pose holds this long before the view switches, so a passing swing doesn't switch it. */
export const HOLD_MS = 300;
/** The lifted camera's tilt. MapLibre allows 60° at most; on the emulator 60° drew about half the frames of 45°. */
export const LOOK_PITCH = 50;
/** The camera follows the phone with this time constant, which smooths the sensor's jitter. */
const TAU_MS = 80;
/**
 * At rest the camera waits for a turn this many degrees past where it points, so a hand held still
 * leaves the map still. Turning, it follows until the phone has moved less than SETTLE degrees in
 * SETTLE_MS (8° a second), in steps of at least MIN_STEP. Tuned on a 25 s trace from a Xiaomi 14
 * (Nov 29: held, turned 63°, held, turned 170°, held): the map moved for 0.26 s of 16.9 s held
 * still, against 2.35 s with a plain 1° deadband (which redrew it 97 times a second at 97% CPU), and
 * the view trailed the turns by 4.6° on average either way.
 */
const DEAD_ZONE = 4;
const SETTLE = 2;
const SETTLE_MS = 250;
const MIN_STEP = 0.5;
/** Camera moves are at least this far apart. */
const MOVE_GAP_MS = 30;

export interface Pose {
  /** Where the phone looks, in degrees from true north: out of its back upright, past its top edge flat. */
  heading: number;
  /** Degrees from lying face up: 0 flat, 90 upright, 180 face down. */
  tilt: number;
  /** How far the phone's top edge points up: 1 straight up, 0 level, −1 straight down. */
  up: number;
}

/** The phone's pose from a Reanimated ROTATION reading on Android (pass adjustToInterfaceOrientation: false). */
export function androidPose(qx: number, qy: number, qz: number, qw: number): Pose {
  "worklet";
  // Reanimated reports Android's quaternion as (x, z, −y, w) "to match iOS"; undo that.
  const x = qx;
  const y = -qz;
  const z = qy;
  const w = qw;
  // The phone's top edge and the way its screen faces, in east-north-up.
  const topE = 2 * (x * y - z * w);
  const topN = 1 - 2 * (x * x + z * z);
  const up = 2 * (y * z + x * w);
  const outE = 2 * (x * z + y * w);
  const outN = 2 * (y * z - x * w);
  const outU = 1 - 2 * (x * x + y * y);
  // Flat, the phone looks past its top edge; upright, out of its back. Their sum covers every pose between.
  const heading = (Math.atan2(topE - outE, topN - outN) * DEG + DECLINATION + 360) % 360;
  return { heading, tilt: Math.acos(Math.max(-1, Math.min(1, outU))) * DEG, up };
}

export interface Lift {
  lifted: boolean;
  /** When the pose began to say otherwise; −1 while it agrees. */
  since: number;
}

/** The lift after one more reading: it switches once the pose has said so for HOLD_MS. */
export function nextLift(lift: Lift, pose: Pose, now: number): Lift {
  "worklet";
  // Upright with its top edge up (portrait); between DROP_AT and LIFT_AT it stays as it was.
  const other = lift.lifted ? pose.tilt < DROP_AT || pose.up < 0.5 : pose.tilt >= LIFT_AT && pose.up >= 0.7;
  if (!other) return lift.since < 0 ? lift : { lifted: lift.lifted, since: -1 };
  if (lift.since < 0) return { lifted: lift.lifted, since: now };
  return now - lift.since >= HOLD_MS ? { lifted: !lift.lifted, since: -1 } : lift;
}

/**
 * How long the camera takes to lift into the look view when it must also turn `turn` degrees to
 * face the phone's way: half a second, and longer for a wide turn (a rider who stood still and
 * turned round before lifting), so the map never spins faster than 200° a second.
 */
export function enterMs(turn: number): number {
  "worklet";
  return Math.round(Math.max(500, Math.min(900, Math.abs(turn) * 5)));
}

/** The shorter turn from bearing a to bearing b, in degrees (−180 to 180). */
export function turnBetween(a: number, b: number): number {
  "worklet";
  return ((((b - a) % 360) + 540) % 360) - 180;
}

/** With "Map tilts with the phone": the camera's tilt for the phone's, from flat at DROP_AT to 60° upright. */
export function pitchFor(tilt: number): number {
  "worklet";
  return Math.max(0, Math.min(1, (tilt - DROP_AT) / (90 - DROP_AT))) * 60;
}

/**
 * The look camera between readings: the lift, the eased bearing and tilt, the last ones sent, and
 * while it follows a turn, where and when the phone last moved by SETTLE or more.
 */
export interface Look {
  lift: Lift;
  /** The camera turns with the phone: it is lifted, or the look view was asked for (the map's locate button). */
  following: boolean;
  heading: number;
  pitch: number;
  at: number;
  sent: { heading: number; pitch: number; at: number };
  turning: { heading: number; pitch: number; at: number } | null;
}

export const LOWERED: Look = {
  lift: { lifted: false, since: -1 },
  following: false,
  heading: 0,
  pitch: 0,
  at: 0,
  sent: { heading: 0, pitch: 0, at: 0 },
  turning: null,
};

/** What the camera does after a reading: lift into the look view, drop out of it, or move over `ms`. */
export interface LookEvent {
  kind: "lift" | "drop" | "move";
  heading: number;
  pitch: number;
  ms: number;
}

/**
 * One sensor reading through the look camera. With `always` the camera follows however the phone
 * is held (the look view asked for on the map), and "lift" and "drop" mark where that starts and ends.
 */
export function lookStep(
  look: Look,
  pose: Pose,
  now: number,
  tiltFollow: boolean,
  always = false,
): [Look, LookEvent | null] {
  "worklet";
  const lift = nextLift(look.lift, pose, now);
  const following = lift.lifted || always;
  const target = tiltFollow ? pitchFor(pose.tilt) : LOOK_PITCH;
  if (following !== look.following) {
    const sent = { heading: pose.heading, pitch: target, at: now };
    const kind = following ? "lift" : "drop";
    return [
      { lift, following, heading: pose.heading, pitch: target, at: now, sent, turning: null },
      { kind, ...sent, ms: 0 },
    ];
  }
  if (!following) return [lift === look.lift ? look : { ...look, lift }, null];
  const k = 1 - Math.exp(-Math.max(0, now - look.at) / TAU_MS);
  const heading = (look.heading + k * turnBetween(look.heading, pose.heading) + 360) % 360;
  const pitch = look.pitch + k * (target - look.pitch);
  const away = (a: { heading: number; pitch: number }) =>
    Math.max(Math.abs(turnBetween(a.heading, heading)), Math.abs(pitch - a.pitch));
  let turning = look.turning;
  let settled = false;
  if (!turning) {
    if (away(look.sent) < DEAD_ZONE) return [{ ...look, lift, heading, pitch, at: now }, null];
    turning = { heading, pitch, at: now };
  } else if (away(turning) >= SETTLE) turning = { heading, pitch, at: now };
  else if (now - turning.at >= SETTLE_MS) settled = true;
  const next = { ...look, lift, heading, pitch, at: now, turning: settled ? null : turning };
  // The last move of a turn goes out even inside the gap, so the camera stops where the phone did.
  if ((!settled && now - look.sent.at < MOVE_GAP_MS) || away(look.sent) < MIN_STEP) return [next, null];
  // Each move eases over 1.5 times the gap since the last, so the turn flows on until the next one.
  const ms = Math.round(Math.max(50, Math.min(200, (now - look.sent.at) * 1.5)));
  return [
    { ...next, sent: { heading, pitch, at: now } },
    { kind: "move", heading, pitch, ms },
  ];
}

/** MapLibre's field of view puts its camera 1.5 map heights from the point in the middle. */
const CAMERA_DISTANCE = 1.5;
const EARTH = 6_378_137;
/**
 * The look view's zoom: wide enough for the street ahead when the next turn is far, closer when it
 * is near. No wider than the first: at Taipei Main a Xiaomi 14 already spends a whole core drawing
 * that much map (54 frames a second while turning), and wider is twice the map.
 */
export const LOOK_ZOOM_FAR = 17.5;
export const LOOK_ZOOM_NEAR = 18.5;

/** Where the look view puts the rider and the next turn: points below the middle of the map (above it when negative). */
export interface LookFrame {
  rider: number;
  turn: number;
}

/**
 * The look view's frame on a map `height` points tall whose top and bottom are covered by the
 * banner and the sheet: the rider low in the map left free, the next turn a third of the way down
 * it, as Google's and Mapbox's navigation views place them. A sheet raised over nearly all the map
 * leaves the frame of a bare map.
 */
export function lookFrame(height: number, top = 0, bottom = 0): LookFrame {
  const free = height - top - bottom;
  if (free < height * 0.15) return lookFrame(height);
  return { rider: top + free * 0.85 - height / 2, turn: top + free / 3 - height / 2 };
}

/**
 * How far behind the ground at the map's middle lies the ground under a line `below` the middle,
 * in map points at the middle's scale, on a map `height` points tall tilted by `tilt` radians
 * (MapLibre's camera; both rays are measured from straight down).
 */
function groundBehind(below: number, tilt: number, height: number): number {
  const toCamera = CAMERA_DISTANCE * height;
  return toCamera * Math.cos(tilt) * (Math.tan(tilt) - Math.tan(tilt - Math.atan(below / toCamera)));
}

const metersPerPoint = (lat: number, zoom: number) => (2 * Math.PI * EARTH * Math.cos(lat / DEG)) / (512 * 2 ** zoom);

/**
 * The look view's zoom for a next turn `ahead` meters on: the one that puts the turn on its line of
 * the frame when the rider faces it, within LOOK_ZOOM_FAR and LOOK_ZOOM_NEAR.
 */
export function lookZoom(
  ahead: number | undefined,
  lat: number,
  pitch: number,
  height: number,
  frame: LookFrame,
): number {
  if (ahead === undefined) return LOOK_ZOOM_FAR;
  const tilt = pitch / DEG;
  const points = groundBehind(frame.rider, tilt, height) - groundBehind(frame.turn, tilt, height);
  const zoom = Math.log2(metersPerPoint(lat, 0) / (ahead / points));
  return Math.max(LOOK_ZOOM_FAR, Math.min(LOOK_ZOOM_NEAR, zoom));
}

/**
 * Where to center the look camera so the rider stands `below` the middle of the map (lookFrame),
 * with the way ahead above them: that far ahead along `heading`, for a map `height` points tall at
 * `zoom` and tilted by `pitch` (MapLibre's camera, 512-point tiles).
 */
export function lookCenter(
  rider: { lat: number; lon: number },
  heading: number,
  pitch: number,
  height: number,
  zoom: number,
  below: number,
): [number, number] {
  const ahead = groundBehind(below, pitch / DEG, height) * metersPerPoint(rider.lat, zoom);
  const perDegree = (EARTH * Math.PI) / 180;
  const h = heading / DEG;
  return [
    rider.lon + (ahead * Math.sin(h)) / (perDegree * Math.cos(rider.lat / DEG)),
    rider.lat + (ahead * Math.cos(h)) / perDegree,
  ];
}
