import type { Leg, Locale } from "@twc/contracts";
import type { TFunction } from "i18next";
import { type IconName, modeIcon } from "@/components/icon";
import { formatDistance, formatTime, routeName } from "./format";
import { isTransit, type JourneyState, legEnd, legStart, type PreparedLeg, rideLeft, tripDone } from "./journey";
import { legColor } from "./modes";
import { instruction, TURN_ICONS, type WalkGuidance } from "./walk-guidance";

/** What the journey says right now, the same on the screen, in the notification and on the lock screen. */
export interface JourneyView {
  icon: IconName;
  /** Meters to the next turn or the end of a walk, shown big. */
  meters?: number;
  title: string;
  detail?: string;
  /** A few characters for the status-bar chip and the Dynamic Island. */
  chip: string;
  tone: "go" | "warn" | "done";
  /** Share of the trip done, 0–1. */
  progress: number;
  /** When the rider gets there, epoch ms. */
  arriveAt: number;
  /** The current leg's colour. */
  color: string;
}

/** "Bus 182", "Train 2174". */
export function lineName(t: TFunction, leg: Leg, locale: Locale): string {
  const name = routeName(leg.route?.shortName, leg.route?.shortNameEn, locale);
  return [t(`leg.${leg.mode}`), name].filter(Boolean).join(" ");
}

function headsign(leg: Leg, locale: Locale) {
  return (locale !== "zh-TW" && leg.headsignEn) || leg.headsign;
}

const minutes = (ms: number) => Math.max(0, Math.round(ms / 60_000));

export function journeyView(input: {
  t: TFunction;
  locale: Locale;
  legs: PreparedLeg[];
  state: JourneyState;
  guide: WalkGuidance | null;
  departAt?: number;
  now: number;
}): JourneyView {
  const { t, locale, legs, state, guide, departAt, now } = input;
  const p = legs[state.leg];
  const last = legs.at(-1)?.leg;
  const progress = tripDone(legs, state);
  const end = last ? legEnd(last) : now;
  const color = p ? legColor(p.leg.mode, p.leg.route?.color) : "#1A73E8";
  const base = { progress, color, arriveAt: Math.max(now, end) };

  if (state.stage === "arrived" || !p) {
    return { ...base, icon: "check", title: t("walk.arrived"), detail: last?.to.name, chip: "✓", tone: "done" };
  }
  const leg = p.leg;
  const next = legs[state.leg + 1]?.leg;

  if (state.stage === "walk") {
    // The last walk ends when the rider gets there, not when the plan said.
    const walkEnd = guide?.progress ? now + guide.progress.remainingSeconds * 1000 : undefined;
    const arriveAt = !next && walkEnd ? walkEnd : base.arriveAt;
    const then =
      next && isTransit(next)
        ? t("journey.thenBoard", {
            line: lineName(t, next, locale),
            time: formatTime(new Date(legStart(next)).toISOString(), locale),
          })
        : undefined;
    if (leg.mode === "WALK" && guide) {
      if (guide.rerouting)
        return { ...base, arriveAt, icon: "refresh", title: t("walk.rerouting"), chip: "…", tone: "warn" };
      const g = guide.progress;
      if (g && guide.nextStep && g.next) {
        return {
          ...base,
          arriveAt,
          icon: TURN_ICONS[guide.nextStep.turn],
          meters: g.next.meters,
          title: instruction(t, guide.nextStep),
          detail: guide.afterNext ? t("walk.then", { instruction: instruction(t, guide.afterNext) }) : then,
          chip: formatDistance(g.next.meters),
          tone: "go",
        };
      }
      if (g) {
        return {
          ...base,
          arriveAt,
          icon: "flag",
          meters: g.remainingMeters,
          title: t("journey.walkTo", { place: leg.to.name }),
          detail: then,
          chip: formatDistance(g.remainingMeters),
          tone: "go",
        };
      }
    }
    const left = Math.max(0, p.path.distance - state.along);
    return {
      ...base,
      arriveAt,
      icon: leg.mode === "WALK" ? "walk" : modeIcon(leg.mode, leg.route?.id),
      meters: left,
      title: t(leg.mode === "WALK" ? "journey.walkTo" : "journey.bikeTo", { place: leg.to.name }),
      detail: then,
      chip: formatDistance(left),
      tone: "go",
    };
  }

  const line = lineName(t, leg, locale);
  if (state.stage === "wait") {
    const dep = departAt ?? legStart(leg);
    const m = minutes(dep - now);
    const towards = headsign(leg, locale);
    if (state.missed) {
      return {
        ...base,
        icon: "warning",
        title: t("journey.missed", { line }),
        detail: t("journey.missedDetail"),
        chip: "!",
        tone: "warn",
      };
    }
    return {
      ...base,
      icon: modeIcon(leg.mode, leg.route?.id),
      title: towards
        ? `${t("journey.board", { line })} · ${t("leg.towards", { headsign: towards })}`
        : t("journey.board", { line }),
      detail: [
        m > 0 ? t("journey.leavesIn", { count: m }) : t("journey.leavesNow"),
        t("journey.from", { place: leg.from.name }),
      ].join(" · "),
      chip: m > 0 ? t("common.minutes", { count: m }) : t("common.now"),
      tone: "go",
    };
  }

  // Riding.
  const left = rideLeft(p, state.along);
  const place = left.last?.name ?? leg.to.name;
  if (state.now) {
    return {
      ...base,
      icon: "warning",
      title: t("journey.getOffNow"),
      detail: place,
      chip: t("journey.stopsLeft", { count: 0 }),
      tone: "warn",
    };
  }
  if (state.soon) {
    return {
      ...base,
      icon: "warning",
      title: t("journey.getOffNext"),
      detail: t("leg.getOffAt", { place }),
      chip: t("journey.stopsLeft", { count: Math.max(1, left.stops) }),
      tone: "warn",
    };
  }
  return {
    ...base,
    icon: modeIcon(leg.mode, leg.route?.id),
    title: t("leg.getOffAt", { place }),
    detail: [
      line,
      left.stops > 0 ? t("journey.stopsLeft", { count: left.stops }) : undefined,
      left.next && left.stops > 1 ? t("journey.nextStop", { place: left.next.name }) : undefined,
    ]
      .filter(Boolean)
      .join(" · "),
    chip:
      left.stops > 0 ? t("journey.stopsLeft", { count: left.stops }) : formatDistance(p.path.distance - state.along),
    tone: "go",
  };
}
