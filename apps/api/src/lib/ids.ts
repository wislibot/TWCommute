import type { TrainClass } from "@twc/contracts";
import traStations from "./tra-stations.json";

/** OTP ids are `FeedId:LocalId`; TDX ids are the local part. */
export function localId(otpId: string | null | undefined): string | undefined {
  if (!otpId) return undefined;
  const i = otpId.indexOf(":");
  return i === -1 ? otpId : otpId.slice(i + 1);
}

export function feedId(otpId: string | null | undefined): string | undefined {
  if (!otpId) return undefined;
  const i = otpId.indexOf(":");
  return i === -1 ? undefined : otpId.slice(0, i);
}

/**
 * TDX GTFS bus route ids are `<SubRouteUID>_<Direction>` (e.g. `TPE104710_0`, verified in the
 * Phase 0 audit). Returns the TDX sub-route and direction used by live ETAs.
 */
export function tdxRouteKey(
  otpRouteId: string | null | undefined,
): { subRouteUid: string; direction?: number } | undefined {
  const local = localId(otpRouteId);
  if (!local) return undefined;
  const m = /^(.+)_(\d+)$/.exec(local);
  return m?.[1] ? { subRouteUid: m[1], direction: Number(m[2]) } : { subRouteUid: local };
}

/**
 * TRA class codes, the `<type>` in TDX route ids `TRA_<trainNo>_<direction>_<type>`. Matched against
 * TRA's open timetable of 2026-10-24: 1101 Taroko, 1107 Puyuma, 110G/110H/110K/110M EMU3000;
 * 1108/1109 push-pull 自強, 110A/110F other 自強, 1110 莒光, 1131 區間, 1132 區間快.
 */
const TRA_CLASSES: Record<string, TrainClass> = {
  "1101": "taroko",
  "1107": "puyuma",
  "110G": "tc3000",
  "110H": "tc3000",
  "110K": "tc3000",
  "110M": "tc3000",
  "1108": "tzeChiang",
  "1109": "tzeChiang",
  "110A": "tzeChiang",
  "110F": "tzeChiang",
  "1110": "chuKuang",
  "1131": "local",
  "1132": "fastLocal",
};

/** A TRA train from its OTP route id: number, class code and, when known, class. */
export function traTrain(
  otpRouteId: string | null | undefined,
): { trainNo: string; type: string; trainClass?: TrainClass } | undefined {
  const m = /^TRA_([0-9A-Za-z]+)_\d+_([0-9A-Za-z]+)$/.exec(localId(otpRouteId) ?? "");
  if (!m?.[1] || !m[2]) return undefined;
  const trainClass = TRA_CLASSES[m[2]];
  return { trainNo: m[1], type: m[2], ...(trainClass ? { trainClass } : {}) };
}

/**
 * How a route reads in the app. TDX names a TRA "route" after its ends (新竹-彰化), so a train shows
 * its number and class instead, and heads for the far end when the trip has no headsign.
 */
export function routeLabel(
  otpRouteId: string,
  shortName: string | null | undefined,
  headsign: string | null | undefined,
): { shortName?: string; trainClass?: TrainClass; headsign?: string; headsignEn?: string } {
  const train = traTrain(otpRouteId);
  const end = train && !headsign ? shortName?.split("-").at(-1)?.trim() : undefined;
  const head = headsign || end;
  const headEn = train ? traStationEnByName(head) : undefined;
  return {
    ...(train ? { shortName: train.trainNo } : shortName ? { shortName } : {}),
    ...(train?.trainClass ? { trainClass: train.trainClass } : {}),
    ...(head ? { headsign: head } : {}),
    ...(headEn ? { headsignEn: headEn } : {}),
  };
}

/** TRA stations' [Chinese, English] names by StationID (TDX /v2/Rail/TRA/Station, 2026-11-11): the GTFS has no English. */
const TRA_STATIONS: Record<string, string[]> = traStations;
const sameTai = (zh: string) => zh.trim().replace(/台/g, "臺");
const TRA_EN_BY_ZH = new Map(Object.values(TRA_STATIONS).map(([zh = "", en = ""]) => [sameTai(zh), en]));

/** A TRA station's English name from its stop id (`TRA_1210` → Hsinchu). */
export function traStationEn(otpStopId: string | null | undefined): string | undefined {
  const m = /^TRA[_-](\d{3,5})$/.exec(localId(otpStopId) ?? "");
  return m?.[1] ? TRA_STATIONS[m[1]]?.[1] : undefined;
}

/** A TRA station's English name from its Chinese one (彰化 → Changhua; 台 and 臺 alike). */
export function traStationEnByName(zh: string | null | undefined): string | undefined {
  return zh ? TRA_EN_BY_ZH.get(sameTai(zh)) : undefined;
}
