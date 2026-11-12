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

/** Where a row of the day's overview starts or ends: the start, a stay, or the end. */
export interface DayAnchor {
  kind: "start" | "stay" | "end";
  name: string;
  time: LegTime;
  minutes?: number;
}

/** One row of the overview: from an anchor, the legs to the next stay; the last row also ends. */
export interface DayRow {
  from: DayAnchor;
  legs: Leg[];
  to?: DayAnchor;
}

/**
 * The day folded into rows for the snake-shaped overview: a new row starts at every stay, so each
 * row is the travel between two places the rider chose, and stations where they change drop out.
 */
export function dayRows(steps: readonly DayStep[]): DayRow[] {
  const rows: DayRow[] = [];
  let row: DayRow | null = null;
  for (const s of steps) {
    if (s.kind === "leg") row?.legs.push(s.leg);
    else if (s.kind === "stay") {
      if (row) rows.push(row);
      row = { from: { kind: "stay", name: s.name, time: s.from, minutes: s.minutes }, legs: [] };
    } else if (s.role === "start") row = { from: { kind: "start", name: s.name, time: s.time }, legs: [] };
    else if (s.role === "end" && row) row.to = { kind: "end", name: s.name, time: s.time };
  }
  if (row) rows.push(row);
  return rows;
}
