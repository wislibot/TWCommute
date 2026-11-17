import type { ShapeStop } from "./shapes";

/**
 * When a vehicle stands at one of its stops, as `[from, to]` epoch-second spans: where its planned
 * position (`knots` of `[seconds, metres along]`) stays put within `near` metres of a stop. A last
 * knot that is standing (the track ends there) holds until `until`. A bus waiting at a red light is
 * not at a stop, so standing alone is not enough: it must stand by one of its route's stops.
 */
export function standingAtStops(
  knots: ReadonlyArray<readonly [number, number]>,
  stops: readonly ShapeStop[],
  near: number,
  until: number,
): Array<[number, number]> {
  const atStop = (along: number) => stops.some((s) => Math.abs(s.along - along) <= near);
  const spans: Array<[number, number]> = [];
  const add = (from: number, to: number) => {
    const last = spans.at(-1);
    if (last && from - last[1] < 1) last[1] = Math.max(last[1], to);
    else spans.push([from, to]);
  };
  knots.forEach(([t, along], k) => {
    const next = knots[k + 1];
    if (!atStop(along)) return;
    if (!next) add(t, Math.max(t, until));
    else if (Math.abs(next[1] - along) < 1) add(t, next[0]);
  });
  return spans.map(([a, b]) => [Math.round(a), Math.round(b)]);
}
