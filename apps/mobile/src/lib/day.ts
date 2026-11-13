import type { Itinerary, Leg, LegTime } from "@twc/contracts";

/** One step of a day drawn as a line: a place on it, a stay at one of the rider's stops, or a leg. */
export type DayStep =
  | { kind: "place"; role: "start" | "change" | "end"; name: string; time: LegTime }
  | { kind: "stay"; name: string; from: LegTime; to: LegTime; minutes: number }
  | { kind: "leg"; leg: Leg };

const at = (t: LegTime) => Date.parse(t.estimated ?? t.scheduled);
const isWalk = (l: Leg) => l.mode === "WALK";

/**
 * A trip with stops as the steps of its line: where it starts, each leg, a stay block at every stop
 * the rider asked for (named as they named it), a station where they change, and where it ends.
 * Places are drawn only where a ride starts or ends; walks that are under a minute are dropped.
 */
export function daySteps(it: Itinerary, viaNames: readonly (string | undefined)[] = []): DayStep[] {
  const legs = it.legs.filter((l) => !isWalk(l) || l.durationSeconds >= 60 || l.to.viaIndex !== undefined);
  const first = legs[0];
  const last = legs.at(-1);
  if (!first || !last) return [];
  const steps: DayStep[] = [{ kind: "place", role: "start", name: first.from.name, time: first.start }];
  legs.forEach((leg, i) => {
    steps.push({ kind: "leg", leg });
    const next = legs[i + 1];
    if (!next) return;
    if (leg.to.viaIndex !== undefined) {
      steps.push({
        kind: "stay",
        name: viaNames[leg.to.viaIndex] ?? leg.to.name,
        from: leg.end,
        to: next.start,
        minutes: Math.max(0, Math.round((at(next.start) - at(leg.end)) / 60_000)),
      });
    } else if (!isWalk(leg) || !isWalk(next)) {
      steps.push({ kind: "place", role: "change", name: leg.to.bikeStation?.name ?? leg.to.name, time: leg.end });
    }
  });
  steps.push({ kind: "place", role: "end", name: last.to.name, time: last.end });
  return steps;
}

/** A place on the snake: where the day starts, changes, stays or ends. */
export type SnakeNode =
  | { kind: "start" | "change" | "end"; name: string; time: LegTime }
  | { kind: "stay"; name: string; from: LegTime; to: LegTime; minutes: number };

/**
 * One row of the metro-style day: a node, the leg it rides, the node it reaches, and the walk that
 * turns it into the next row. A row with no leg is the last node alone; `shared` marks a row that
 * starts where the one above ended, so that node is drawn once.
 */
export interface SnakeRow {
  start: SnakeNode;
  shared: boolean;
  leg?: Leg;
  end?: SnakeNode;
  turn?: Leg;
}

/**
 * Fold the day into rows like a metro map: each leg is a row, except a walk right after a row,
 * which becomes the turn down to the next one. So rides keep whole rows and short walks between
 * them become the bends, as in the Figma "Day as a line".
 */
export function snakeRows(steps: readonly DayStep[]): SnakeRow[] {
  const node = (s: DayStep | undefined): SnakeNode | undefined =>
    s?.kind === "place"
      ? { kind: s.role, name: s.name, time: s.time }
      : s?.kind === "stay"
        ? { kind: "stay", name: s.name, from: s.from, to: s.to, minutes: s.minutes }
        : undefined;
  const first = node(steps[0]);
  if (!first) return [];
  const rows: SnakeRow[] = [{ start: first, shared: false }];
  steps.forEach((s, i) => {
    if (s.kind !== "leg") return;
    const to = node(steps[i + 1]);
    const row = rows[rows.length - 1] as SnakeRow;
    if (!to) return;
    if (!row.leg) {
      row.leg = s.leg;
      row.end = to;
    } else if (s.leg.mode === "WALK") {
      row.turn = s.leg;
      rows.push({ start: to, shared: false });
    } else {
      rows.push({ start: row.end as SnakeNode, shared: true, leg: s.leg, end: to });
    }
  });
  return rows;
}
