import type { Locale, SearchResult } from "@twc/contracts";
import { stationEn } from "../lib/ids";
import type { OtpClient } from "../otp/client";
import { SEARCH_INDEX_QUERY } from "../otp/queries";
import type { OtpSearchIndexData, OtpSearchStop } from "../otp/types";
import { mapMode } from "../plan/map";

export const MAX_RESULTS = 20;

/**
 * A place from OpenStreetMap, as ingest's osm-places writes them (apps/ingest/src/osm/places.ts):
 * `[id, name, English name, lat, lon, other names joined by ";"]`.
 */
export type PlaceRow = [id: string, name: string, en: string | null, lat: number, lon: number, alt: string | null];

/** Stop names change with timetable updates; reload them this often. */
const INDEX_REFRESH_MS = 6 * 3600_000;

/**
 * Lowercase, without spaces, punctuation or symbols, with 臺 as 台: "Tsing Hua" finds "Tsing-Hua",
 * "台北" finds "臺北", and full-width letters match half-width ones.
 */
export function normalizeName(s: string): string {
  return s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/臺/g, "台")
    .replace(/[\s\p{P}\p{S}]/gu, "");
}

interface Entry {
  id: string;
  kind: SearchResult["kind"];
  zh: string;
  en: string;
  lat: number;
  lon: number;
  modes: SearchResult["modes"];
  parent?: string;
  /** Both names, normalized. */
  keys: string[];
  /** Both names from each word on, normalized: Latin queries match from the start of a word. */
  wordStarts: string[];
}

/** "National Tsing-Hua University" → nationaltsinghuauniversity, tsinghuauniversity, huauniversity, university. */
function fromEachWord(name: string): string[] {
  const words = name
    .normalize("NFKC")
    .split(/[\s\p{P}\p{S}]+/u)
    .filter(Boolean);
  return words.map((_, i) => normalizeName(words.slice(i).join("")));
}

function toEntry(s: OtpSearchStop, kind: Entry["kind"]): Entry {
  // OTP repeats the Chinese name when there is no English one; TRA stations have none in the GTFS.
  const en = s.en && s.en !== s.zh ? s.en : (stationEn(s.gtfsId) ?? s.en);
  return {
    id: s.gtfsId,
    kind,
    zh: s.zh,
    en,
    lat: s.lat,
    lon: s.lon,
    modes: s.vehicleMode ? [mapMode(s.vehicleMode)] : [],
    ...(s.parentStation ? { parent: s.parentStation.gtfsId } : {}),
    keys: [...new Set([normalizeName(s.zh), normalizeName(en)])],
    wordStarts: [...new Set([...fromEachWord(s.zh), ...fromEachWord(en)])],
  };
}

/**
 * Chinese text has no spaces, so a Chinese query matches anywhere in a name. A Latin one matches
 * from the start of a word: without spaces, "NTHU" would also hit "Mi(n Th U)niversity".
 */
function matches(e: Entry, query: string, latin: boolean): boolean {
  return latin ? e.wordStarts.some((w) => w.startsWith(query)) : e.keys.some((k) => k.includes(query));
}

/** A place is found by its name, English name and other names (short, old, official), shown by the first two. */
function placeEntry([id, zh, en, lat, lon, alt]: PlaceRow): Entry {
  const names = [zh, en ?? "", ...(alt?.split(";") ?? [])].filter(Boolean);
  return {
    id,
    kind: "place",
    zh,
    en: en ?? zh,
    lat,
    lon,
    modes: [],
    keys: [...new Set(names.map(normalizeName))],
    wordStarts: [...new Set(names.flatMap(fromEachWord))],
  };
}

/**
 * All stations and stops with their Chinese and English names, loaded from OTP when first needed,
 * and the places from OpenStreetMap when there are any (read once: they change only with a rebuild).
 */
export class StopIndex {
  private entries: Promise<Entry[]> | null = null;
  private places: Promise<Entry[]> | null = null;
  private loadedAt = 0;

  constructor(
    private readonly otp: Pick<OtpClient, "query">,
    private readonly now: () => number = Date.now,
    private readonly readPlaces?: () => Promise<PlaceRow[]>,
  ) {}

  async load(): Promise<Entry[]> {
    this.places ??= (this.readPlaces?.() ?? Promise.resolve([]))
      .then((rows) => rows.map(placeEntry))
      .catch((err: Error) => {
        console.warn(`Search has no places: ${err.message}`);
        return [];
      });
    const [stops, places] = await Promise.all([this.stops(), this.places]);
    return stops.concat(places);
  }

  private stops(): Promise<Entry[]> {
    if (!this.entries || this.now() - this.loadedAt > INDEX_REFRESH_MS) {
      this.loadedAt = this.now();
      const loading = this.otp
        .query<OtpSearchIndexData>(SEARCH_INDEX_QUERY, {})
        .then((data) => [
          ...(data.stations ?? []).filter((s): s is OtpSearchStop => !!s).map((s) => toEntry(s, "station")),
          ...(data.stops ?? []).filter((s): s is OtpSearchStop => !!s).map((s) => toEntry(s, "stop")),
        ]);
      // A failed load is retried by the next search instead of being kept.
      loading.catch(() => {
        if (this.entries === loading) this.entries = null;
      });
      this.entries = loading;
    }
    return this.entries;
  }
}

/**
 * Search stations, stops and places by name in Chinese or English, whatever the app's language.
 * Stations and rail stops rank first; stops of one mode that share a name (one per direction) collapse into one
 * result, and so do places of one name within about a kilometre (a shop mapped as a point and as
 * its building). Exact and prefix matches rank higher; then, given where the rider is, the nearest
 * (the 星巴克 down the road before the one in Zhubei). Names are shown in English for English, else in
 * Chinese (the feed has no Japanese or Korean names).
 */
export async function searchStops(
  q: string,
  locale: Locale,
  deps: { index: StopIndex },
  near?: { lat: number; lon: number },
): Promise<SearchResult[]> {
  let query = normalizeName(q);
  if (!query) return [];
  const entries = await deps.index.load();
  const latin = !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(query);
  // Riders add "Station" or 車站, while TRA and metro names are bare (Hsinchu, 新竹): a rail stop named
  // what comes before it is the station meant. 車站 is the train station; the HSR's is 高鐵新竹站.
  const suffix = STATION_SUFFIX.exec(query)?.[0] ?? "";
  const bare = query.slice(0, query.length - suffix.length);
  const station = (e: Entry) =>
    !!suffix && !!bare && rail(e) && e.keys.includes(bare) && !(suffix.endsWith("車站") && HSR.test(e.id));
  let hits = entries.filter((e) => matches(e, query, latin) || station(e));
  // People say "city hall" for 市政府, which OSM and Wikidata call the city government.
  const official = query.replace(/(city|county)hall/, "$1government");
  if (!hits.length && official !== query) {
    query = official;
    hits = entries.filter((e) => matches(e, query, latin));
  }
  // Platforms/exits of a matched station are redundant.
  const stationIds = new Set(hits.filter((e) => e.kind === "station").map((e) => e.id));

  const seen = new Set<string>();
  const results: Array<SearchResult & { score: number; away: number }> = [];
  for (const e of hits) {
    if (e.parent && stationIds.has(e.parent)) continue;
    const name = locale === "en" ? e.en : e.zh;
    // Names that differ only in spacing or punctuation are the same place to the user. Rail stops of
    // one name can be towns apart (TRA and HSR 新竹), so they collapse only nearby, like places.
    const where = `${Math.round(e.lat * 100)}:${Math.round(e.lon * 100)}`;
    const key =
      e.kind === "place"
        ? `place:${normalizeName(name)}:${where}`
        : `${e.kind}:${e.modes.join()}:${normalizeName(name)}${rail(e) ? `:${where}` : ""}`;
    // The places file can list one OSM object twice (a school's outline split across tiles): one result.
    if (seen.has(key) || seen.has(e.id)) continue;
    seen.add(key);
    seen.add(e.id);
    results.push({
      id: e.id,
      name,
      lat: e.lat,
      lon: e.lon,
      kind: e.kind,
      modes: e.modes,
      score: (railish(e) ? 0 : 10) + (station(e) ? 0 : Math.min(...e.keys.map((k) => matchRank(k, query)))),
      away: near ? (e.lat - near.lat) ** 2 + ((e.lon - near.lon) * Math.cos((near.lat * Math.PI) / 180)) ** 2 : 0,
    });
  }
  return results
    .sort((a, b) => a.score - b.score || a.away - b.away || a.name.length - b.name.length)
    .slice(0, MAX_RESULTS)
    .map(({ score: _score, away: _away, ...r }) => r);
}

/** Stations and train, metro and ferry stops: what a name like 內灣 or 竹北 most often means. */
function railish(e: Entry): boolean {
  return e.kind === "station" || (e.kind === "stop" && e.modes.length > 0 && !e.modes.includes("BUS"));
}

/** Trains, metro and light rail. Not the national feed's stations without trips, which have no mode. */
function rail(e: Entry): boolean {
  return e.modes.some((m) => m === "RAIL" || m === "SUBWAY" || m === "TRAM");
}

/** "Station", 火車站, 車站 or 站 at the end of a normalized query. */
const STATION_SUFFIX = /(station|火車站|車站|站)$/;
const HSR = /:THSR[_-]\d{4}$/;

function matchRank(key: string, query: string): number {
  if (key === query) return 0;
  if (key.startsWith(query)) return 1;
  return key.includes(query) ? 2 : 3;
}
