/** `[lon, lat]` */
export type LngLat = [number, number];
/** `[lon, lat, epochSeconds]` */
export type Knot = [number, number, number];

const R = 6_371_000;
const RAD = Math.PI / 180;

/** Meters between two points (equirectangular: exact enough for the few km a vehicle covers). */
export function meters(a: LngLat, b: LngLat): number {
  const x = (b[0] - a[0]) * RAD * Math.cos(((a[1] + b[1]) / 2) * RAD);
  const y = (b[1] - a[1]) * RAD;
  return Math.hypot(x, y) * R;
}

/** Degrees from north, a to b. */
export function bearing(a: LngLat, b: LngLat): number {
  const x = (b[0] - a[0]) * Math.cos(((a[1] + b[1]) / 2) * RAD);
  const y = b[1] - a[1];
  return (Math.atan2(x, y) / RAD + 360) % 360;
}

/**
 * A route's shape with the distance along it to each vertex, so a vehicle's place on it is one
 * number: meters from the start.
 */
export class Line {
  readonly cum: number[];

  constructor(readonly pts: LngLat[]) {
    this.cum = [0];
    for (let i = 1; i < pts.length; i++)
      this.cum.push((this.cum[i - 1] ?? 0) + meters(pts[i - 1] as LngLat, pts[i] as LngLat));
  }

  get length(): number {
    return this.cum.at(-1) ?? 0;
  }

  /** The vertex index i with cum[i] <= along < cum[i + 1]. */
  private seg(along: number): number {
    let lo = 0;
    let hi = this.pts.length - 2;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if ((this.cum[mid] ?? 0) <= along) lo = mid;
      else hi = mid - 1;
    }
    return Math.max(0, lo);
  }

  at(along: number): LngLat {
    if (this.pts.length < 2) return this.pts[0] ?? [0, 0];
    const a = Math.min(Math.max(along, 0), this.length);
    const i = this.seg(a);
    const p = this.pts[i] as LngLat;
    const q = this.pts[i + 1] as LngLat;
    const d = (this.cum[i + 1] ?? 0) - (this.cum[i] ?? 0);
    const f = d > 0 ? (a - (this.cum[i] ?? 0)) / d : 0;
    return [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f];
  }

  bearingAt(along: number): number {
    if (this.pts.length < 2) return 0;
    const i = this.seg(Math.min(Math.max(along, 0), this.length - 0.01));
    return bearing(this.pts[i] as LngLat, this.pts[i + 1] as LngLat);
  }

  /**
   * Where `p` falls on the line: meters along it and meters off it. With `from`, only the line
   * from there on (less `back` meters) counts, so a vehicle on a route that doubles back on itself
   * is not put on the other side of the loop.
   */
  project(p: LngLat, from = 0, back = 50): { along: number; off: number } {
    const kx = Math.cos(p[1] * RAD) * RAD * R;
    const ky = RAD * R;
    let best = { along: 0, off: Number.POSITIVE_INFINITY };
    const start = from > 0 ? this.seg(Math.max(0, from - back)) : 0;
    for (let i = start; i < this.pts.length - 1; i++) {
      const a = this.pts[i] as LngLat;
      const b = this.pts[i + 1] as LngLat;
      const bx = (b[0] - a[0]) * kx;
      const by = (b[1] - a[1]) * ky;
      const px = (p[0] - a[0]) * kx;
      const py = (p[1] - a[1]) * ky;
      const len2 = bx * bx + by * by;
      const f = len2 > 0 ? Math.min(1, Math.max(0, (px * bx + py * by) / len2)) : 0;
      const off = Math.hypot(px - bx * f, py - by * f);
      if (off < best.off) best = { along: (this.cum[i] ?? 0) + f * Math.sqrt(len2), off };
    }
    return best;
  }

  /**
   * Meters along the line to each of `stops`, in order and never going back. Each stop takes the
   * nearest of its passes that keeps the whole sequence closest to the line: on a loop that comes
   * back past its early stops, nearest-from-the-last-stop would put stop 2 on the way home and pile
   * every later stop at the end.
   */
  placeStops(stops: readonly LngLat[]): number[] {
    if (this.pts.length < 2) return stops.map(() => 0);
    // Candidates: where each pass of the line comes closest to the stop (local minima of the offset).
    const passes = stops.map((p) => {
      const kx = Math.cos(p[1] * RAD) * RAD * R;
      const ky = RAD * R;
      const segs: Array<{ along: number; off: number; inside: boolean }> = [];
      for (let i = 0; i < this.pts.length - 1; i++) {
        const a = this.pts[i] as LngLat;
        const b = this.pts[i + 1] as LngLat;
        const bx = (b[0] - a[0]) * kx;
        const by = (b[1] - a[1]) * ky;
        const px = (p[0] - a[0]) * kx;
        const py = (p[1] - a[1]) * ky;
        const len2 = bx * bx + by * by;
        const f = len2 > 0 ? Math.min(1, Math.max(0, (px * bx + py * by) / len2)) : 0;
        segs.push({
          along: (this.cum[i] ?? 0) + f * Math.sqrt(len2),
          off: Math.hypot(px - bx * f, py - by * f),
          inside: f > 0 && f < 1,
        });
      }
      const best = Math.min(...segs.map((s) => s.off));
      // A foot of the perpendicular inside a segment is always a closest point of its pass; a corner
      // is one when it is nearer than both its neighbours.
      return segs.filter(
        (s, i) =>
          s.off <= best + 200 &&
          (s.inside ||
            (s.off <= (segs[i - 1]?.off ?? Number.POSITIVE_INFINITY) &&
              s.off < (segs[i + 1]?.off ?? Number.POSITIVE_INFINITY))),
      );
    });
    // Cheapest in-order choice (total meters off the line); a stop that cannot follow in order is
    // still placed, at a heavy cost, so there is always an answer.
    const cost: number[][] = [];
    const prev: number[][] = [];
    passes.forEach((cands, i) => {
      cost.push([]);
      prev.push([]);
      cands.forEach((c, j) => {
        let best = i === 0 ? 0 : Number.POSITIVE_INFINITY;
        let from = -1;
        (passes[i - 1] ?? []).forEach((b, k) => {
          const total = (cost[i - 1]?.[k] ?? 0) + (b.along <= c.along ? 0 : 1e9);
          if (total < best) [best, from] = [total, k];
        });
        (cost[i] as number[])[j] = best + c.off;
        (prev[i] as number[])[j] = from;
      });
    });
    const last = cost.at(-1) ?? [];
    let j = last.indexOf(Math.min(...last));
    const out: number[] = [];
    for (let i = stops.length - 1; i >= 0; i--) {
      out[i] = passes[i]?.[j]?.along ?? 0;
      j = prev[i]?.[j] ?? -1;
    }
    // A stop forced out of order (cost above) still must not run the sequence backwards.
    for (let i = 1; i < out.length; i++) out[i] = Math.max(out[i] ?? 0, out[i - 1] ?? 0);
    return out;
  }

  /**
   * A timed track along the line from `knots` of `[seconds, along]` (time order, along not
   * decreasing): each knot, and each vertex passed between two of them at its own time, so the
   * track follows the street rather than cutting its corners.
   */
  /** The line's points from `from` to `to` metres along it, ends included. */
  slice(from: number, to: number): LngLat[] {
    const out: LngLat[] = [this.at(from)];
    for (let i = 0; i < this.pts.length; i++) {
      const c = this.cum[i] ?? 0;
      if (c > from && c < to) out.push(this.pts[i] as LngLat);
    }
    out.push(this.at(to));
    return out;
  }

  track(knots: ReadonlyArray<readonly [number, number]>): Knot[] {
    const out: Knot[] = [];
    const push = (t: number, along: number) => {
      const [lon, lat] = this.at(along);
      out.push([round(lon, 6), round(lat, 6), Math.round(t * 10) / 10]);
    };
    knots.forEach(([t, along], k) => {
      push(t, along);
      const next = knots[k + 1];
      if (!next || next[1] <= along) return;
      const rate = (next[0] - t) / (next[1] - along);
      for (let i = this.seg(along) + 1; i < this.pts.length && (this.cum[i] ?? 0) < next[1]; i++) {
        const c = this.cum[i] ?? 0;
        if (c > along) push(t + (c - along) * rate, c);
      }
    });
    return out;
  }
}

const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;
