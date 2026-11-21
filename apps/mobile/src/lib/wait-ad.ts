/**
 * When the waiting card shows its one ad (docs/PRODUCT.md, "Waiting card"). Only while the rider
 * stands at the stop with time to spare: never while walking or riding, and gone for good once the
 * ride is arriving, so the ad never competes with getting on the bus.
 */

/** How long the rider must stand at the stop before the ad shows. */
export const STILL_MS = 10_000;
/** Under this, the ride is "arriving": the ad leaves and does not come back for this ride. */
export const ARRIVING_MS = 3 * 60_000;
/** Within this of the boarding stop counts as at the stop. */
export const AT_STOP_METERS = 60;
/** Once shown, the ad stays until the rider is this far away (GPS drift and pacing don't flicker it). */
export const LEFT_STOP_METERS = 90;
/** Faster than this (m/s) is moving, not standing. */
export const STILL_SPEED = 0.6;

export interface WaitAd {
  show: boolean;
  /** When the rider started standing at the stop, epoch ms. */
  stillSince: number | null;
  /** Shown and taken away, or the ride is arriving: no ad again for this ride. */
  spent: boolean;
}

export const WAIT_AD_START: WaitAd = { show: false, stillSince: null, spent: false };

export interface WaitAdInput {
  /** On a wait stage that isn't missed. */
  waiting: boolean;
  /** Distance to the boarding stop; null with no usable fix. */
  meters: number | null;
  /** GPS speed in m/s; null when the phone doesn't know. */
  speed: number | null;
  /** Time until the ride leaves. */
  leftMs: number;
  now: number;
}

/** The next ad state; reset to WAIT_AD_START for each ride. */
export function nextWaitAd(prev: WaitAd, i: WaitAdInput): WaitAd {
  if (prev.spent) return prev;
  if (!i.waiting || i.leftMs < ARRIVING_MS) {
    return { show: false, stillSince: null, spent: prev.show || i.waiting };
  }
  if (prev.show) {
    return i.meters !== null && i.meters > LEFT_STOP_METERS ? { show: false, stillSince: null, spent: false } : prev;
  }
  const standing = i.meters !== null && i.meters <= AT_STOP_METERS && (i.speed ?? 0) <= STILL_SPEED;
  if (!standing) return prev.stillSince === null ? prev : { ...prev, stillSince: null };
  const since = prev.stillSince ?? i.now;
  return { show: i.now - since >= STILL_MS, stillSince: since, spent: false };
}
