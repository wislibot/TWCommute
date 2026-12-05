import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Itinerary, LegMode, Locale, PlaceInput, PlanRequestInput } from "@twc/contracts";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { distanceMeters } from "./geo";
import type { JourneyState } from "./journey";
import { addPastTrip, type PastTrip } from "./trips";
import { SAME_ORIGIN_METERS, type StartNote, type UsualWay, withStart } from "./usual";
import type { When } from "./when";

/** Home's two arrangements: the live map with a sheet, or the next commute first. */
export type HomeLayout = "map" | "commute";
/** Places a rider can save for free; adding another opens the Pro test sheet (lib/pro.ts). */
export const FREE_PLACES = 3;
/** A place the rider saved, under a name they chose, in any language ("家", "Dorm", "아르바이트"). */
export interface SavedPlace extends PlaceInput {
  id: string;
  name: string;
}
/** A trip the rider started to a saved place, at Taipei's hour of day: how Home guesses the next one. */
export interface PlaceTrip {
  id: string;
  hour: number;
}
/** A place the rider picked in search, for the list before typing; `mode` picks its icon when it is a stop. */
export interface RecentPlace extends PlaceInput {
  mode?: LegMode;
}
export type ProEvent = "view" | "plan" | "fair" | "notify";
export type ProPlan = "yearly" | "monthly" | "trip";
export type ProFair = "0" | "30" | "45" | "60" | "90";
/** The Pro test sheet (Pro cannot be bought yet): the steps this install has done, and its answers. */
export interface ProInterest {
  done: ProEvent[];
  plan: ProPlan | null;
  fair: ProFair | null;
  notified: boolean;
}

interface SettingsState {
  /** null = follow the device language. */
  locale: Locale | null;
  tpassId: string | null;
  /** Backend address entered in Settings; null = the built-in API_URL. */
  apiUrl: string | null;
  /** The server's access key (API_TOKEN), when it has one. */
  apiToken: string | null;
  /** Where the user was last seen, so the map opens there instead of on Taipei. */
  lastPosition: { lat: number; lon: number } | null;
  /** Pinyin over Chinese text; null = on unless the app is in Chinese (see usePinyin). */
  pinyin: boolean | null;
  /** How a day with stops is drawn: the metro-style snake or the vertical list; null = choose by text size. */
  dayView: "map" | "list" | null;
  /** The last questions asked in Ask, newest first, with a one-line answer, to ask again in one tap. */
  recentAsks: Array<{ q: string; a: string }>;
  /** The trip's sounds and vibrations (lib/feedback): each can be turned off in Settings. */
  feedbackSound: boolean;
  feedbackHaptics: boolean;
  setFeedback: (change: { feedbackSound?: boolean; feedbackHaptics?: boolean }) => void;
  /** Lift to look (lib/lift), off until chosen: on a walk, the phone held upright shows the way ahead tilted. */
  lift: boolean;
  /** In that view: buildings in 3D (on unless turned off), and the camera tilting with the phone. */
  liftBuildings: boolean;
  liftTilt: boolean;
  setLift: (change: { lift?: boolean; liftBuildings?: boolean; liftTilt?: boolean }) => void;
  /** Which Home the rider chose at first launch; null until they have chosen (Home then runs the intro, lib/intro). */
  homeLayout: HomeLayout | null;
  /** The rider's own places, in their order, kept on the phone (no account). */
  savedPlaces: SavedPlace[];
  /** The last trips started to saved places, newest first (at most 60). */
  placeTrips: PlaceTrip[];
  /** Every trip followed from Start, newest first: the profile's history (lib/trips). Phone only. */
  pastTrips: PastTrip[];
  addPastTrip: (trip: PastTrip) => void;
  clearPastTrips: () => void;
  /** The last places picked in search, newest first (at most 6). Phone only. */
  recentPlaces: RecentPlace[];
  addRecentPlace: (place: RecentPlace) => void;
  /**
   * The usual way (lib/usual): trips started to saved places, the ways the rider keeps as usual, and
   * the ways already asked about (`place|way`), so each is asked once. Phone only.
   */
  starts: readonly StartNote[];
  usuals: UsualWay[];
  askedWays: string[];
  noteStart: (itinerary: Itinerary, placeId: string, from: { lat: number; lon: number }) => void;
  /** Answer the one question: keep this way as the usual one from here, or not. */
  answerUsual: (usual: UsualWay, keep: boolean) => void;
  pro: ProInterest;
  setPro: (change: Partial<ProInterest>) => void;
  setHomeLayout: (layout: HomeLayout) => void;
  /** Set a saved place's location, or add one (`"new"`, named after the place until renamed). */
  savePlace: (id: string, place: PlaceInput) => void;
  renamePlace: (id: string, name: string) => void;
  removePlace: (id: string) => void;
  noteTrip: (id: string, hour: number) => void;
  addRecentAsk: (q: string, a: string) => void;
  setLocale: (locale: Locale | null) => void;
  setPinyin: (on: boolean) => void;
  setTpassId: (id: string | null) => void;
  setApiUrl: (url: string | null) => void;
  setApiToken: (token: string | null) => void;
  setLastPosition: (pos: { lat: number; lon: number }) => void;
  setDayView: (view: "map" | "list") => void;
}

let markLoaded: () => void = () => {};
const loaded = new Promise<void>((resolve) => {
  markLoaded = resolve;
});

/**
 * Resolves once saved settings have been read from storage (or failed to read), so the first
 * requests after launch go to the saved server.
 */
export const settingsLoaded = () => loaded;

export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      locale: null,
      tpassId: null,
      apiUrl: null,
      apiToken: null,
      lastPosition: null,
      pinyin: null,
      dayView: null,
      recentAsks: [],
      homeLayout: null,
      feedbackSound: true,
      feedbackHaptics: true,
      setFeedback: (change) => set(change),
      lift: false,
      liftBuildings: true,
      liftTilt: false,
      setLift: (change) => set(change),
      savedPlaces: [],
      placeTrips: [],
      pastTrips: [],
      addPastTrip: (trip) => set((s) => ({ pastTrips: addPastTrip(s.pastTrips, trip) })),
      clearPastTrips: () => set({ pastTrips: [] }),
      recentPlaces: [],
      addRecentPlace: (place) =>
        set((s) => ({
          recentPlaces: [place, ...s.recentPlaces.filter((p) => p.lat !== place.lat || p.lon !== place.lon)].slice(
            0,
            6,
          ),
        })),
      starts: [],
      usuals: [],
      askedWays: [],
      noteStart: (itinerary, placeId, from) => set((s) => ({ starts: withStart(s.starts, itinerary, placeId, from) })),
      answerUsual: (usual, keep) =>
        set((s) => ({
          askedWays: [...s.askedWays, `${usual.placeId}|${usual.way}`],
          // One usual way per place and origin: a new one replaces the old.
          usuals: keep
            ? [
                ...s.usuals.filter(
                  (u) => u.placeId !== usual.placeId || distanceMeters(u.from, usual.from) > SAME_ORIGIN_METERS,
                ),
                usual,
              ]
            : s.usuals,
        })),
      pro: { done: [], plan: null, fair: null, notified: false },
      setPro: (change) => set((s) => ({ pro: { ...s.pro, ...change } })),
      setHomeLayout: (homeLayout) => set({ homeLayout }),
      savePlace: (id, place) =>
        set((s) => {
          if (id !== "new")
            return { savedPlaces: s.savedPlaces.map((p) => (p.id === id ? { ...place, id, name: p.name } : p)) };
          if (s.savedPlaces.length >= FREE_PLACES) return s;
          return { savedPlaces: [...s.savedPlaces, { ...place, id: newPlaceId(), name: place.label ?? "" }] };
        }),
      renamePlace: (id, name) =>
        set((s) => ({ savedPlaces: s.savedPlaces.map((p) => (p.id === id ? { ...p, name } : p)) })),
      removePlace: (id) =>
        set((s) => ({
          savedPlaces: s.savedPlaces.filter((p) => p.id !== id),
          placeTrips: s.placeTrips.filter((t) => t.id !== id),
          starts: s.starts.filter((t) => t.placeId !== id),
          usuals: s.usuals.filter((u) => u.placeId !== id),
        })),
      noteTrip: (id, hour) => set((s) => ({ placeTrips: [{ id, hour }, ...s.placeTrips].slice(0, 60) })),
      addRecentAsk: (q, a) =>
        set((s) => ({ recentAsks: [{ q, a }, ...s.recentAsks.filter((r) => r.q !== q)].slice(0, 3) })),
      setLocale: (locale) => set({ locale }),
      setPinyin: (pinyin) => set({ pinyin }),
      setTpassId: (tpassId) => set({ tpassId }),
      setApiUrl: (apiUrl) => set({ apiUrl }),
      setApiToken: (apiToken) => set({ apiToken }),
      setLastPosition: (lastPosition) => set({ lastPosition }),
      setDayView: (dayView) => set({ dayView }),
    }),
    {
      name: "twc-settings",
      storage: createJSONStorage(() => AsyncStorage),
      // 1: Home/Work/School slots became a list of named places; old ones keep their slot's name.
      version: 1,
      migrate: async (state, version) => {
        const s = state as Record<string, unknown>;
        if (version < 1) {
          const { default: i18n } = await import("./i18n");
          s.savedPlaces = fromSlots(s.savedPlaces as OldSlots | undefined, (kind) => i18n.t(`home.place.${kind}`));
          s.placeTrips = [];
        }
        return s as unknown as SettingsState;
      },
      // The returned callback runs after loading, whether it succeeded or failed.
      onRehydrateStorage: () => () => markLoaded(),
    },
  ),
);

let placeCount = 0;
const newPlaceId = () => `place-${Date.now().toString(36)}-${placeCount++}`;

type OldSlots = Partial<Record<"home" | "work" | "school", PlaceInput>>;
/** Settings before version 1 kept places in Home/Work/School slots: a list, each named after its slot. */
export function fromSlots(old: OldSlots | undefined, nameOf: (kind: "home" | "work" | "school") => string) {
  return (["home", "work", "school"] as const).flatMap((kind) => {
    const place = old?.[kind];
    return place ? [{ ...place, id: kind, name: nameOf(kind) }] : [];
  });
}

/** Which field a search/pick screen should fill; `save:new` adds a saved place, `save:<id>` moves one. */
export type PlaceTarget = "from" | "to" | `via:${number}` | `save:${string}`;

/** Fill a search or map pick's target: a field of the trip being planned, or one of the rider's places. */
export function setTarget(target: PlaceTarget, place: PlaceInput) {
  if (target.startsWith("save:")) useSettings.getState().savePlace(target.slice(5), place);
  else useDraft.getState().setPlace(target as Exclude<PlaceTarget, `save:${string}`>, place);
}

export interface DraftVia {
  /** Stable key for list rendering; vias are reordered/removed by index. */
  id: string;
  place: PlaceInput | null;
  dwellMinutes: number;
}

interface DraftState {
  /** null `from` means "current location". */
  from: PlaceInput | null;
  to: PlaceInput | null;
  vias: DraftVia[];
  /** null = now. */
  time: string | null;
  arriveBy: boolean;
  /** The time stands for "the last way there tonight" (lib/when), not for a time the rider set. */
  last: boolean;
  bikeShare: boolean;
  /** The request behind the results screen (kept so results/itinerary share one query). */
  submitted: PlanRequestInput | null;
  submit: (req: PlanRequestInput | null) => void;
  setPlace: (target: Exclude<PlaceTarget, `save:${string}`>, place: PlaceInput | null) => void;
  addVia: () => void;
  removeVia: (index: number) => void;
  setDwell: (index: number, minutes: number) => void;
  setTime: (time: string | null) => void;
  setArriveBy: (arriveBy: boolean) => void;
  /** Now, a departure or arrival time, or the last way tonight, set as one. */
  setWhen: (when: When) => void;
  setBikeShare: (on: boolean) => void;
  swap: () => void;
  /** Replace the whole trip at once (a route shared from a maps app); stops get the default stay. */
  loadTrip: (from: PlaceInput | null, vias: PlaceInput[], to: PlaceInput) => void;
}

export const DEFAULT_DWELL_MINUTES = 60;
/**
 * Stops along the way a day can have for free. The API takes up to MAX_VIAS (5); the rest is for Pro,
 * which cannot be bought yet, so "Add a stop" past this opens the Pro test sheet (lib/pro.ts).
 */
export const FREE_STOPS = 2;

let counter = 0;
const newId = () => `via-${Date.now().toString(36)}-${counter++}`;

export const useDraft = create<DraftState>()((set) => ({
  from: null,
  to: null,
  vias: [],
  time: null,
  arriveBy: false,
  last: false,
  bikeShare: true,
  submitted: null,
  submit: (submitted) => set({ submitted }),
  setPlace: (target, place) =>
    set((s) => {
      if (target === "from") return { from: place };
      if (target === "to") return { to: place };
      const i = Number(target.slice(4));
      return { vias: s.vias.map((v, j) => (j === i ? { ...v, place } : v)) };
    }),
  addVia: () =>
    set((s) =>
      s.vias.length >= FREE_STOPS
        ? s
        : { vias: [...s.vias, { id: newId(), place: null, dwellMinutes: DEFAULT_DWELL_MINUTES }] },
    ),
  removeVia: (index) => set((s) => ({ vias: s.vias.filter((_, j) => j !== index) })),
  setDwell: (index, minutes) =>
    set((s) => ({
      vias: s.vias.map((v, j) => (j === index ? { ...v, dwellMinutes: Math.max(0, Math.min(720, minutes)) } : v)),
    })),
  setTime: (time) => set({ time, last: false }),
  setArriveBy: (arriveBy) => set({ arriveBy }),
  setWhen: (when) =>
    set(
      when.kind === "now"
        ? { time: null, arriveBy: false, last: false }
        : { time: when.time, arriveBy: when.kind !== "depart", last: when.kind === "last" },
    ),
  setBikeShare: (bikeShare) => set({ bikeShare }),
  swap: () => set((s) => ({ from: s.to, to: s.from })),
  loadTrip: (from, vias, to) =>
    set({
      from,
      to,
      vias: vias.slice(0, FREE_STOPS).map((place) => ({ id: newId(), place, dwellMinutes: DEFAULT_DWELL_MINUTES })),
    }),
}));

/** Build an API request from the draft; returns null until it is complete. */
export function draftToRequest(
  draft: Pick<DraftState, "from" | "to" | "vias" | "time" | "arriveBy" | "bikeShare">,
  current: PlaceInput | null,
  extras: { locale: Locale; tpassId: string | null },
): PlanRequestInput | null {
  const from = draft.from ?? current;
  if (!from || !draft.to) return null;
  const vias = draft.vias.flatMap((v) => (v.place ? [{ place: v.place, dwellMinutes: v.dwellMinutes }] : []));
  return {
    from,
    to: draft.to,
    vias,
    ...(draft.time ? { time: draft.time } : {}),
    arriveBy: draft.arriveBy,
    bikeShare: draft.bikeShare,
    locale: extras.locale,
    ...(extras.tpassId ? { tpassId: extras.tpassId } : {}),
  };
}

interface JourneyStore {
  /** The trip being followed, copied when the rider pressed Start: a new plan must not change it. */
  itinerary: Itinerary | null;
  state: JourneyState | null;
  start: (itinerary: Itinerary, state: JourneyState) => void;
  setState: (state: JourneyState) => void;
  end: () => void;
  /** The YouBike the rider took on a leg, and when (lib/bike-ride): set by "I've got a bike". */
  bike: { leg: number; at: number } | null;
  rentBike: (leg: number, at: number) => void;
  returnBike: () => void;
}

/** The trip in progress. Kept on the phone, so it carries on after the app is closed and opened again. */
export const useJourney = create<JourneyStore>()(
  persist(
    (set) => ({
      itinerary: null,
      state: null,
      start: (itinerary, state) => set({ itinerary, state, bike: null }),
      setState: (state) => set({ state }),
      end: () => set({ itinerary: null, state: null, bike: null }),
      bike: null,
      rentBike: (leg, at) => set({ bike: { leg, at } }),
      returnBike: () => set({ bike: null }),
    }),
    { name: "twc-journey", storage: createJSONStorage(() => AsyncStorage) },
  ),
);
