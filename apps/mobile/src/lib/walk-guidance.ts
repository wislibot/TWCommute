import type { WalkStep, WalkTurn } from "@twc/contracts";
import type { TFunction } from "i18next";
import { useEffect, useMemo, useRef, useState } from "react";
import { Vibration } from "react-native";
import type { IconName } from "@/components/icon";
import { useWalkRoute } from "./hooks";
import { aheadLine, OFF_ROUTE_METERS, progress, TURN_WARNING_METERS, walkPath } from "./walk";

/** Ask for a new walk only after this many fixes in a row off the path, and not more often than this. */
const OFF_FIXES = 2;
const REROUTE_EVERY_MS = 15_000;

export const TURN_ICONS: Record<WalkTurn, IconName> = {
  DEPART: "straight",
  CONTINUE: "straight",
  LEFT: "turnLeft",
  RIGHT: "turnRight",
  SLIGHTLY_LEFT: "slightLeft",
  SLIGHTLY_RIGHT: "slightRight",
  HARD_LEFT: "turnLeft",
  HARD_RIGHT: "turnRight",
  UTURN_LEFT: "uturnLeft",
  UTURN_RIGHT: "uturnRight",
  CIRCLE_CLOCKWISE: "roundClockwise",
  CIRCLE_COUNTERCLOCKWISE: "roundCounterclockwise",
  ELEVATOR: "elevator",
  ENTER_STATION: "rail",
  EXIT_STATION: "walk",
  FOLLOW_SIGNS: "signs",
};

/** What to do at a step, in words: "Turn left onto Datong Road". */
export function instruction(t: TFunction, step: WalkStep): string {
  const street = step.street;
  if (step.turn === "DEPART") return street ? t("walk.depart", { street }) : t("walk.departPlain");
  if (step.turn === "CONTINUE") return street ? t("walk.continue", { street }) : t("walk.CONTINUE");
  const turn = t(`walk.${step.turn}`);
  return street ? t("walk.onto", { turn, street }) : turn;
}

type Point = { lat: number; lon: number };

/**
 * Turn-by-turn walking to `to` from the fixes it is given: the walk OTP finds on the streets,
 * a countdown to each turn with a buzz just before it, and a new walk when the rider leaves the
 * path. `to` null turns it off (the journey is not on a walk).
 */
export function useWalkGuidance(fix: (Point & { accuracy?: number }) | null, to: Point | null) {
  // Where the current walk starts: the first fix, then wherever the rider was when they left the path.
  const [origin, setOrigin] = useState<Point | null>(null);
  const [target, setTarget] = useState(to);
  // A new destination (the journey moved to the next walk) starts over from where the rider is.
  if (to?.lat !== target?.lat || to?.lon !== target?.lon) {
    setTarget(to);
    setOrigin(null);
  }
  if (to && !origin && fix) setOrigin({ lat: fix.lat, lon: fix.lon });
  const route = useWalkRoute(to ? origin : null, to);
  const path = useMemo(() => (route.data ? walkPath(route.data) : null), [route.data]);

  // How far along the rider was at the last fix, so a corner passed twice does not send them back.
  const along = useRef(0);
  const raw = path && fix ? progress(path, fix, along.current, fix.accuracy) : null;
  // OTP starts the walk on the nearest street, which can be well inside a block away (a building,
  // a park): until the rider first reaches the path, being off it is expected, not a wrong turn.
  const joined = useRef(false);
  if (raw && raw.off <= OFF_ROUTE_METERS) joined.current = true;
  const p = raw && { ...raw, offRoute: raw.offRoute && joined.current };

  const offFixes = useRef(0);
  const reroutedAt = useRef(0);
  const warned = useRef(-1);
  const arrived = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new walk starts the counters over.
  useEffect(() => {
    along.current = 0;
    joined.current = false;
    warned.current = -1;
    arrived.current = false;
  }, [target]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once per GPS fix.
  useEffect(() => {
    if (!p || !fix) return;
    along.current = p.along;
    if (p.arrived) {
      if (!arrived.current) Vibration.vibrate([0, 250, 150, 250]);
      arrived.current = true;
      return;
    }
    offFixes.current = p.offRoute ? offFixes.current + 1 : 0;
    if (offFixes.current >= OFF_FIXES && Date.now() - reroutedAt.current > REROUTE_EVERY_MS) {
      reroutedAt.current = Date.now();
      offFixes.current = 0;
      along.current = 0;
      warned.current = -1;
      joined.current = false;
      setOrigin({ lat: fix.lat, lon: fix.lon });
      return;
    }
    // One buzz as a turn comes up.
    if (p.next && p.next.meters <= TURN_WARNING_METERS && warned.current !== p.next.index) {
      warned.current = p.next.index;
      Vibration.vibrate(300);
    }
  }, [fix]);

  const ahead = path && p ? aheadLine(path, p.along) : null;
  return {
    route,
    path,
    progress: p,
    arrived: arrived.current || !!p?.arrived,
    // Off the path, or the old walk still showing while the new one loads.
    rerouting: !!p?.offRoute || route.isPlaceholderData,
    nextStep: p?.next ? path?.steps[p.next.index] : undefined,
    afterNext: p?.next ? path?.steps[p.next.index + 1] : undefined,
    ahead,
    // Before the rider is on the path, a dotted line shows the way onto it.
    onto: fix && ahead?.[0] && !joined.current ? ([[fix.lon, fix.lat], ahead[0]] as [number, number][]) : null,
  };
}

export type WalkGuidance = ReturnType<typeof useWalkGuidance>;
