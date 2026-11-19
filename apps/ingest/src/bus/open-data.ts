import { gunzipSync } from "node:zlib";
import type { BusCity, TdxBusEta, TdxBusPosition } from "@twc/tdx";
import { taiwanTime } from "../bike/open-data";

/**
 * Bus ETAs Taipei's 公共運輸處 publishes for free for Taipei and New Taipei (政府資料開放授權條款,
 * attribution required; see docs/FREE_FEEDS.md). The same numbers TDX serves with a city code in
 * front: RouteID 10471 is TDX's TPE10471.
 */
export const OPEN_BUS_FEEDS: Partial<Record<BusCity, { code: string; base: string }>> = {
  Taipei: { code: "TPE", base: "https://tcgbusfs.blob.core.windows.net/blobbus" },
  NewTaipei: { code: "NWT", base: "https://tcgbusfs.blob.core.windows.net/ntpcbus" },
};

interface Feed<T> {
  EssentialInfo?: { UpdateTime?: string };
  BusInfo?: T[];
}
interface EtaRow {
  RouteID: number | string;
  StopID: number | string;
  EstimateTime: number | string;
  GoBack: number | string;
}
interface GpsRow {
  BusID: string;
  RouteID: number | string;
  GoBack: number | string;
  Latitude: number | string;
  Longitude: number | string;
  Speed?: number | string;
  Azimuth?: number | string;
  DutyStatus?: number | string;
  BusStatus?: number | string;
  DataTime?: string;
}
interface StopRow {
  Id: number | string;
  goBack: number | string;
}

/** Each stop's direction (0 outbound, 1 inbound), from GetStop. StopIDs are per route and direction. */
export type StopDirections = ReadonlyMap<string, number>;

export function parseStopDirections(gz: Uint8Array): StopDirections {
  const feed = JSON.parse(gunzipSync(gz).toString("utf8")) as Feed<StopRow>;
  return new Map((feed.BusInfo ?? []).map((s) => [String(s.Id), Number(s.goBack)]));
}

/**
 * TDX-shaped ETA rows. EstimateTime is seconds, or -1..-4 for TDX StopStatus 1..4 (not departed,
 * not stopping, last bus gone, not running today).
 */
export function parseOpenBusEta(code: string, gz: Uint8Array, directions: StopDirections): TdxBusEta[] {
  const feed = JSON.parse(gunzipSync(gz).toString("utf8")) as Feed<EtaRow>;
  const asOf = taiwanTime(feed.EssentialInfo?.UpdateTime?.replaceAll("/", "-"));
  const out: TdxBusEta[] = [];
  for (const r of feed.BusInfo ?? []) {
    const stopId = String(r.StopID);
    const est = Number(r.EstimateTime);
    const goBack = Number(r.GoBack);
    // The row's GoBack disagrees with the stop list on ~1 in 5 live rows, so the stop list decides.
    const direction = directions.get(stopId) ?? (goBack <= 1 ? goBack : undefined);
    if (!Number.isFinite(est) || direction === undefined || !Number.isFinite(direction)) continue;
    out.push({
      StopUID: `${code}${stopId}`,
      StopID: stopId,
      RouteUID: `${code}${r.RouteID}`,
      RouteID: String(r.RouteID),
      Direction: direction,
      EstimateTime: est >= 0 ? est : undefined,
      StopStatus: est >= 0 ? 0 : (Math.min(4, -est) as 1 | 2 | 3 | 4),
      SrcUpdateTime: asOf,
    });
  }
  if (out.length === 0) throw new Error("the bus ETA feed had no rows");
  return out;
}

/**
 * TDX-shaped GPS fixes from the city's GetBusData file: the same buses TDX's RealTimeByFrequency
 * serves, for free. RouteID is TDX's SubRouteID for these cities (TPE10471 is route 10471), and
 * GoBack its direction; the API tries a bus against both directions of its route anyway.
 */
export function parseOpenBusPositions(code: string, gz: Uint8Array): TdxBusPosition[] {
  const feed = JSON.parse(gunzipSync(gz).toString("utf8")) as Feed<GpsRow>;
  const out: TdxBusPosition[] = [];
  for (const r of feed.BusInfo ?? []) {
    const lat = Number(r.Latitude);
    const lon = Number(r.Longitude);
    const goBack = Number(r.GoBack);
    if (!r.BusID || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const speed = Number(r.Speed);
    const azimuth = Number(r.Azimuth);
    out.push({
      PlateNumb: r.BusID,
      RouteUID: `${code}${r.RouteID}`,
      SubRouteUID: `${code}${r.RouteID}`,
      Direction: goBack === 1 ? 1 : 0,
      BusPosition: { PositionLat: lat, PositionLon: lon },
      ...(Number.isFinite(speed) ? { Speed: speed } : {}),
      ...(Number.isFinite(azimuth) ? { Azimuth: azimuth } : {}),
      DutyStatus: Number(r.DutyStatus ?? 0),
      BusStatus: Number(r.BusStatus ?? 0),
      GPSTime: taiwanTime(r.DataTime),
    });
  }
  if (out.length === 0) throw new Error("the bus GPS feed had no rows");
  return out;
}

async function fetchGz(url: string, fetchFn: typeof fetch): Promise<Uint8Array> {
  const res = await fetchFn(url, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

/** Polls one city's free ETA feed; stop directions are refreshed with the route lists. */
export class OpenBusEtaFeed {
  private directions: StopDirections = new Map();
  private readonly feed: { code: string; base: string };

  constructor(
    city: BusCity,
    private readonly fetchFn: typeof fetch = fetch,
  ) {
    const feed = OPEN_BUS_FEEDS[city];
    if (!feed) throw new Error(`no free bus ETA feed for ${city}`);
    this.feed = feed;
  }

  async refreshStops(): Promise<number> {
    this.directions = parseStopDirections(await fetchGz(`${this.feed.base}/GetStop.gz`, this.fetchFn));
    return this.directions.size;
  }

  async positions(): Promise<TdxBusPosition[]> {
    return parseOpenBusPositions(this.feed.code, await fetchGz(`${this.feed.base}/GetBusData.gz`, this.fetchFn));
  }

  async eta(): Promise<TdxBusEta[]> {
    if (this.directions.size === 0) await this.refreshStops();
    return parseOpenBusEta(
      this.feed.code,
      await fetchGz(`${this.feed.base}/GetEstimateTime.gz`, this.fetchFn),
      this.directions,
    );
  }
}
