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
  heading: number;
  pitch: number;
  at: number;
  sent: { heading: number; pitch: number; at: number };
  turning: { heading: number; pitch: number; at: number } | null;
}

export const LOWERED: Look = {
  lift: { lifted: false, since: -1 },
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

/** One sensor reading through the look camera. */
export function lookStep(look: Look, pose: Pose, now: number, tiltFollow: boolean): [Look, LookEvent | null] {
  "worklet";
  const lift = nextLift(look.lift, pose, now);
  const target = tiltFollow ? pitchFor(pose.tilt) : LOOK_PITCH;
  if (lift.lifted !== look.lift.lifted) {
    const sent = { heading: pose.heading, pitch: target, at: now };
    const kind = lift.lifted ? "lift" : "drop";
    return [
      { lift, heading: pose.heading, pitch: target, at: now, sent, turning: null },
      { kind, ...sent, ms: 0 },
    ];
  }
  if (!lift.lifted) return [lift === look.lift ? look : { ...look, lift }, null];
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
 * Where to center the look camera so the rider stands a sixth of the map's height below the middle,
 * with the way ahead above them: that far ahead along `heading`, for a map `height` points tall at
 * `zoom` and tilted by `pitch` (MapLibre's camera, 512-point tiles).
 */
export function lookCenter(
  rider: { lat: number; lon: number },
  heading: number,
  pitch: number,
  height: number,
  zoom: number,
): [number, number] {
  const metersPerPoint = (2 * Math.PI * EARTH * Math.cos(rider.lat / DEG)) / (512 * 2 ** zoom);
  const toCamera = CAMERA_DISTANCE * height;
  const tilt = pitch / DEG;
  // The rider's ray from the camera, below the middle one; both measured from straight down.
  const below = Math.atan(height / 6 / toCamera);
  const ahead = toCamera * metersPerPoint * Math.cos(tilt) * (Math.tan(tilt) - Math.tan(tilt - below));
  const perDegree = (EARTH * Math.PI) / 180;
  const h = heading / DEG;
  return [
    rider.lon + (ahead * Math.sin(h)) / (perDegree * Math.cos(rider.lat / DEG)),
    rider.lat + (ahead * Math.cos(h)) / perDegree,
  ];
}
