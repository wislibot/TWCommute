import type { BikeCity, TdxBikeAvailability, TdxBikeServiceType, TdxBikeStation } from "@twc/tdx";
import { parseCsv } from "../gtfs/csv";

/**
 * YouBike feeds the cities publish for free (政府資料開放授權條款, attribution required; see
 * docs/FREE_FEEDS.md). All carry YouBike's own station fields under slightly different names.
 * `code` is TDX's city code: TDX StationUIDs are the code + YouBike's `sno` (TPE500101001).
 */
export const OPEN_BIKE_FEEDS: Partial<Record<BikeCity, { code: string; url: string }>> = {
  Taipei: { code: "TPE", url: "https://tcgbusfs.blob.core.windows.net/dotapp/youbike/v2/youbike_immediate.json" },
  NewTaipei: {
    code: "NWT",
    url: "https://data.ntpc.gov.tw/api/datasets/010e5b15-3823-4b20-b401-b1cf000550c5/csv/file",
  },
  Taoyuan: {
    code: "TAO",
    url: "https://opendata.tycg.gov.tw/api/dataset/5ca2bfc7-9ace-4719-88ae-4034b9a5a55c/resource/08274d61-edbe-419d-8fcc-7a643831283d/download",
  },
  Taichung: {
    code: "TXG",
    url: "https://newdatacenter.taichung.gov.tw/api/v1/no-auth/resource.download?rid=bf0fee92-9980-418c-a095-2eacf2eb49f6",
  },
  Kaohsiung: { code: "KHH", url: "https://openapi.kcg.gov.tw/Api/Service/Get/b4dd9c40-9027-4125-8666-06bef1756092" },
};

export interface OpenBikeData {
  stations: TdxBikeStation[];
  availability: TdxBikeAvailability[];
}

type Row = Record<string, unknown>;

/** The station rows of any of the feeds: a bare array, `{retVal}`, `{data: {retVal}}` or CSV. */
export function bikeRows(body: string): Row[] {
  const text = body.replace(/^﻿/, "").trim();
  if (!text.startsWith("[") && !text.startsWith("{")) return parseCsv(text);
  const json = JSON.parse(text) as unknown;
  const rows = Array.isArray(json)
    ? json
    : ((json as { retVal?: unknown }).retVal ?? (json as { data?: { retVal?: unknown } }).data?.retVal);
  if (!Array.isArray(rows)) throw new Error("no station rows in the YouBike feed");
  return rows as Row[];
}

const num = (v: unknown): number | undefined => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : Number.NaN;
  return Number.isFinite(n) ? n : undefined;
};
const first = (r: Row, ...keys: string[]) => keys.map((k) => r[k]).find((v) => v !== undefined && v !== "");

/** "2026-11-10 23:27:02", "20261110231903" or "20261110T231903", Taiwan time, as ISO 8601. */
export function taiwanTime(v: unknown): string | undefined {
  const m = /^(\d{4})-?(\d\d)-?(\d\d)[ T]?(\d\d):?(\d\d):?(\d\d)$/.exec(String(v ?? "").trim());
  return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}+08:00` : undefined;
}

/** E-bikes for rent: `sbi_detail` as {eyb} or "yb2,eyb", or New Taipei's `eyb_quantity`. */
function ebikes(r: Row): number | undefined {
  const d = r.sbi_detail;
  if (typeof d === "string") return num(d.split(",")[1]);
  if (d && typeof d === "object") return num((d as Row).eyb);
  return num(r.eyb_quantity);
}

/** Parse a city's feed into TDX-shaped station and availability rows. */
export function parseOpenBikeFeed(code: string, body: string): OpenBikeData {
  const stations: TdxBikeStation[] = [];
  const availability: TdxBikeAvailability[] = [];
  for (const r of bikeRows(body)) {
    const id = String(r.sno ?? "").trim();
    const lat = num(first(r, "lat", "latitude"));
    const lon = num(first(r, "lng", "longitude"));
    if (!id || lat === undefined || lon === undefined) continue;
    const uid = `${code}${id}`;
    const name = String(r.sna ?? id);
    const serviceType: TdxBikeServiceType = /^YouBike\s*1/i.test(name) ? 1 : 2;
    const updated = taiwanTime(first(r, "srcUpdateTime", "mday"));
    stations.push({
      StationUID: uid,
      StationID: id,
      StationName: { Zh_tw: name, En: r.snaen ? String(r.snaen) : undefined },
      StationPosition: { PositionLat: lat, PositionLon: lon },
      BikesCapacity: num(first(r, "tot", "tot_quantity", "Quantity", "total")),
      ServiceType: serviceType,
      SrcUpdateTime: updated,
    });
    const bikes = num(first(r, "sbi", "sbi_quantity", "available_rent_bikes"));
    if (bikes === undefined) continue;
    const eb = ebikes(r);
    availability.push({
      StationUID: uid,
      StationID: id,
      // act 0 is YouBike's "not in service": TDX's 暫停營運 (2), as on typhoon days.
      ServiceStatus: num(r.act) === 1 ? 1 : 2,
      ServiceType: serviceType,
      AvailableRentBikes: bikes,
      AvailableReturnBikes: num(first(r, "bemp", "available_return_bikes")),
      AvailableRentBikesDetail: eb === undefined ? undefined : { ElectricBikes: eb, GeneralBikes: bikes - eb },
      SrcUpdateTime: updated,
    });
  }
  if (stations.length === 0) throw new Error("the YouBike feed had no stations");
  return { stations, availability };
}

/** Fetch and parse a city's free YouBike feed. */
export async function fetchOpenBikeFeed(city: BikeCity, fetchFn: typeof fetch = fetch): Promise<OpenBikeData> {
  const feed = OPEN_BIKE_FEEDS[city];
  if (!feed) throw new Error(`no free YouBike feed for ${city}`);
  const res = await fetchFn(feed.url, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`YouBike feed for ${city}: HTTP ${res.status}`);
  return parseOpenBikeFeed(feed.code, await res.text());
}
