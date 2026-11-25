import { create } from "zustand";
import { type HomeLayout, useSettings } from "./store";

/**
 * The first-launch intro, played on the live Home instead of on pictures of it. First the rider
 * swipes between the two looks and keeps one; then that look's missions run, one gesture each,
 * every one a real action (tap a live bus, save a place, swipe the sheet up), with a spotlight on
 * what to touch. Duolingo's "the lesson is the onboarding", in a transit app.
 */

/** One hands-on task of the intro. */
export type Mission = "vehicle" | "place" | "savePlace" | "sheetUp" | "go";

/**
 * A mission's target on screen, in window points. `variant` picks its words ("stop": no bus is near);
 * `finger` is where to tap inside it, when that is not the middle (the Go on a card).
 */
export interface Spot {
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
  variant?: string;
  finger?: { x: number; y: number };
}
/** Finds a mission's target now, or null while it is not on screen; `waited` is ms since the mission began. */
export type Find = (waited: number) => Spot | null | Promise<Spot | null>;

/** A mission's win, shown for a moment: an i18n key and its values. */
export interface Win {
  key: string;
  values?: Record<string, string | number>;
}

/**
 * Each look's missions. Map first: tap a live bus, tap a place (when there are places), swipe the
 * sheet up. My commute first: save the place you go most (or tap one you have), then Go.
 */
export function missionsFor(look: HomeLayout, places: number): Mission[] {
  if (look === "map") return places > 0 ? ["vehicle", "place", "sheetUp"] : ["vehicle", "sheetUp"];
  return [places > 0 ? "place" : "savePlace", "go"];
}

interface IntroState {
  phase: "off" | "pick" | "missions";
  /** The look on screen while picking. */
  look: HomeLayout;
  /** The looks the rider has seen while picking: after both, Home asks which to keep. */
  seen: HomeLayout[];
  /** Nothing on Home has been touched or moving for QUIET_MS: the picker's switch and Keep show. */
  calm: boolean;
  missions: Mission[];
  step: number;
  /** The last win, with when it came (ms), so the same text twice still shows twice. */
  win: (Win & { at: number }) | null;
  startedAt: number;
  /** Who can find each mission's target, latest last: both looks are mounted while picking. */
  finders: Partial<Record<Mission, Find[]>>;
}

const OFF: Omit<IntroState, "finders"> = {
  phase: "off",
  look: "map",
  seen: [],
  calm: true,
  missions: [],
  step: 0,
  win: null,
  startedAt: 0,
};

export const useIntro = create<IntroState>()(() => ({ ...OFF, finders: {} }));

const set = useIntro.setState;
const get = useIntro.getState;

/** Seconds since the intro began, in the dev log: how the intro is timed on a phone. */
function note(event: string) {
  if (__DEV__) console.log(`[intro] ${event} +${((Date.now() - get().startedAt) / 1000).toFixed(1)}s`);
}

/** How long Home must be still before the picker's controls come back. */
export const QUIET_MS = 500;
/** What is being touched or moving on Home now: a finger, the map, the sheet, a list. */
const busy = new Set<string>();
let quiet: ReturnType<typeof setTimeout> | undefined;

function settle() {
  busy.clear();
  clearTimeout(quiet);
}

/**
 * While picking, the switch and Keep step aside as soon as anything on Home is touched or starts
 * moving (`on`), and come back once all of it has been still for QUIET_MS. Each mover reports its
 * own start and end: the map and the sheet take a drag over from the app's touch events, so a
 * finger's end alone would bring the controls back under a pan still going.
 */
export function stir(source: string, on: boolean) {
  if (get().phase !== "pick") return;
  if (on) busy.add(source);
  else busy.delete(source);
  clearTimeout(quiet);
  if (busy.size > 0) {
    if (get().calm) {
      set({ calm: false });
      note(`hide (${source})`);
    }
    return;
  }
  quiet = setTimeout(() => {
    if (get().calm) return;
    set({ calm: true });
    note("show");
  }, QUIET_MS);
}

/** A list's scroll events, as one mover: a drag, then the glide it may carry on with. */
export const stirOnScroll = {
  onScrollBeginDrag: () => stir("scroll", true),
  onScrollEndDrag: () => stir("scroll", false),
  onMomentumScrollBegin: () => stir("scroll", true),
  onMomentumScrollEnd: () => stir("scroll", false),
};

/** Open the intro on `look`: at first launch, or again from Settings. */
export function startIntro(look: HomeLayout) {
  settle();
  set({ ...OFF, phase: "pick", look, seen: [look], startedAt: Date.now() });
  note(`start ${look}`);
}

export function showLook(look: HomeLayout) {
  const { phase, seen } = get();
  if (phase !== "pick") return;
  set({ look, seen: seen.includes(look) ? seen : [...seen, look] });
  note(`show ${look}`);
}

/**
 * Keep the look on screen and start its missions. A screen reader skips them: the spotlight blocks
 * the rest of the screen, and the sheet's swipe needs sight.
 */
export function keepLook(screenReader = false) {
  const { look } = get();
  useSettings.getState().setHomeLayout(look);
  const missions = screenReader ? [] : missionsFor(look, useSettings.getState().savedPlaces.length);
  settle();
  set(missions.length ? { phase: "missions", missions, step: 0 } : { phase: "off" });
  note(`keep ${look}`);
}

/** Skip the rest: while picking, the look on screen is kept. */
export function skipIntro() {
  const { phase, look } = get();
  if (phase === "pick") useSettings.getState().setHomeLayout(look);
  settle();
  set({ phase: "off" });
  note("skip");
}

/**
 * The rider did `mission`: when it is the current one, show its win and move on. Returns whether it
 * was, so a tap that only finishes a mission (a place, in the intro) can stop there.
 */
export function missionDone(mission: Mission, win?: Win): boolean {
  const { phase, missions, step } = get();
  if (phase !== "missions" || missions[step] !== mission) return false;
  const next = step + 1;
  const last = next >= missions.length;
  set({
    step: next,
    phase: last ? "off" : "missions",
    win: last ? { key: "intro.win.done", at: Date.now() } : win ? { ...win, at: Date.now() } : null,
  });
  note(mission);
  return true;
}

/** Register where a mission's target is; the returned function removes this one again. */
export function registerFinder(mission: Mission, find: Find) {
  set((s) => ({ finders: { ...s.finders, [mission]: [...(s.finders[mission] ?? []), find] } }));
  return () =>
    set((s) => ({ finders: { ...s.finders, [mission]: (s.finders[mission] ?? []).filter((f) => f !== find) } }));
}

/** The latest registered finder for a mission's target. */
export const finderFor = (mission: Mission): Find | undefined => get().finders[mission]?.at(-1);

// A place saved while its mission runs finishes it: the rider went through search and back.
useSettings.subscribe((s, prev) => {
  if (s.savedPlaces.length <= prev.savedPlaces.length) return;
  const place = s.savedPlaces.at(-1)?.name ?? "";
  missionDone("savePlace", { key: "intro.win.savePlace", values: { place } });
});
