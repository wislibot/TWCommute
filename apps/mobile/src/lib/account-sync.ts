import type { Locale } from "@twc/contracts";
import { distanceMeters } from "./geo";
import type { HomeLayout, PlaceTrip, SavedPlace } from "./store";

/**
 * What an account keeps across phones (supabase/migrations, `profiles.data`): saved places and the
 * habits that order them, and the few settings a rider would set again on a new phone. Never the
 * server address, the API key setting or where the rider last was.
 */
export interface AccountDoc {
  v: 1;
  places: SavedPlace[];
  trips: PlaceTrip[];
  prefs: {
    locale: Locale | null;
    tpassId: string | null;
    pinyin: boolean | null;
    homeLayout: HomeLayout | null;
  };
}

export interface Cloud {
  doc: AccountDoc;
  /** When the rider last changed it, on any phone (epoch ms). */
  changedAt: number;
}

/** Two saved places are the same place if they share an id, a name, or sit within this of each other. */
const SAME_PLACE_METERS = 50;
const MAX_TRIPS = 60;

const samePlace = (a: SavedPlace, b: SavedPlace) =>
  a.id === b.id ||
  (a.name.trim() !== "" && a.name.trim().toLowerCase() === b.name.trim().toLowerCase()) ||
  distanceMeters(a, b) < SAME_PLACE_METERS;

/**
 * One phone's copy against the account's. The first time an account meets this phone, both are
 * kept: the account's places first, then this phone's that it lacks, up to `maxPlaces`, and the
 * account's settings over this phone's unset ones. After that, the copy changed last wins whole,
 * so a place deleted on one phone stays deleted on the others.
 */
export function resolve(
  local: AccountDoc,
  localChangedAt: number,
  cloud: Cloud | null,
  firstOnThisPhone: boolean,
  maxPlaces: number,
): { doc: AccountDoc; push: boolean; dropped: number } {
  if (!cloud) return { doc: local, push: true, dropped: 0 };
  if (firstOnThisPhone) {
    const extra = local.places.filter((p) => !cloud.doc.places.some((c) => samePlace(c, p)));
    const places = [...cloud.doc.places, ...extra].slice(0, Math.max(maxPlaces, cloud.doc.places.length));
    const kept = new Set(places.map((p) => p.id));
    const p = cloud.doc.prefs;
    const l = local.prefs;
    return {
      doc: {
        v: 1,
        places,
        trips: [...cloud.doc.trips, ...local.trips].filter((t) => kept.has(t.id)).slice(0, MAX_TRIPS),
        prefs: {
          locale: p.locale ?? l.locale,
          tpassId: p.tpassId ?? l.tpassId,
          pinyin: p.pinyin ?? l.pinyin,
          homeLayout: p.homeLayout ?? l.homeLayout,
        },
      },
      push: true,
      dropped: cloud.doc.places.length + extra.length - places.length,
    };
  }
  if (cloud.changedAt > localChangedAt) return { doc: cloud.doc, push: false, dropped: 0 };
  return { doc: local, push: localChangedAt > cloud.changedAt, dropped: 0 };
}

/** A stored document, or null when it isn't one this app wrote. */
export function readDoc(data: unknown): AccountDoc | null {
  const d = data as Partial<AccountDoc> | null;
  if (!d || d.v !== 1 || !Array.isArray(d.places) || !Array.isArray(d.trips) || !d.prefs || typeof d.prefs !== "object")
    return null;
  return d as AccountDoc;
}
