import type { TrainClass } from "@twc/contracts";
import metroStations from "./metro-stations.json";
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
  route?: RouteNames | null,
): { shortName?: string; shortNameEn?: string; trainClass?: TrainClass; headsign?: string; headsignEn?: string } {
  const train = traTrain(otpRouteId);
  // TDX names the Airport MRT's routes after their ends too ("台北車站 - 機場第二航廈站"); riders and
  // its signs call it 機場捷運, and the headsign already says where the train goes.
  const airport = /:TYMC_/.test(otpRouteId);
  const name = airport ? "機場捷運" : shortName;
  const nameEn = train
    ? undefined
    : airport
      ? "Airport MRT"
      : (metroLineEn(otpRouteId) ?? routeNameEn({ shortName, ...route }));
  const end = train && !headsign ? shortName?.split("-").at(-1)?.trim() : undefined;
  const head = headsign || end;
  // Taipei Metro heads for a station ("動物園站") its GTFS names in Chinese only.
  const headEn = train
    ? traStationEnByName(head)
    : feedId(otpRouteId) === "trtc"
      ? TRTC_BY_ZH.get(sameTai(head?.replace(/站$/, "") ?? ""))
      : undefined;
  return {
    ...(train ? { shortName: train.trainNo } : name ? { shortName: name } : {}),
    ...(nameEn ? { shortNameEn: nameEn } : {}),
    ...(train?.trainClass ? { trainClass: train.trainClass } : {}),
    ...(head ? { headsign: head } : {}),
    ...(headEn ? { headsignEn: headEn } : {}),
  };
}

interface RouteNames {
  shortName?: string | null;
  longName?: string | null;
  longNameEn?: string | null;
}

const CJK = /[\u3400-\u9fff\uf900-\ufaff]/;
const COLORS: Record<string, string> = {
  藍: "Blue",
  綠: "Green",
  紅: "Red",
  橘: "Orange",
  棕: "Brown",
  黃: "Yellow",
  紫: "Purple",
};

/**
 * A bus route's name in English, when its name has Chinese in it. TDX's GTFS translates many
 * routes, but OTP applies the translation only to `longName`, which TDX sets to the same text as
 * the short name. Where TDX has none (no Hsinchu bus has one), a glossary of the words routes are
 * made of, in TDX's own style (`藍1` Blue 1, `128區` 128S, `105副` 105V, `105延` 105E): used only
 * when it leaves no Chinese, so place names stay as they are.
 */
export function routeNameEn({ shortName, longName, longNameEn }: RouteNames): string | undefined {
  if (!shortName || !CJK.test(shortName)) return undefined;
  if (longNameEn && longName === shortName && longNameEn !== shortName && !CJK.test(longNameEn)) return longNameEn;
  const en = shortName
    .replace(/^([藍綠紅橘棕黃紫])(線)?/, (_, c: string, line?: string) => `${COLORS[c]}${line ? " Line" : ""} `)
    .replace(/^快捷/, "Express ")
    .replace(/^世博/, "Expo ")
    .replace(/^觀光/, "Tourist ")
    .replace(/^先導公車/, "Pilot Bus ")
    .replace(/(\w)號線?/g, "$1")
    .replace(/(\d)路/g, "$1")
    .replace(/(\w)支線?/g, "$1 Branch ")
    .replace(/(\w)區/g, "$1S")
    .replace(/(\w)副/g, "$1V")
    .replace(/(\w)延/g, "$1E")
    .replace(/(\w)夜(間公車)?/g, "$1 Night")
    .replace(/\s+/g, " ")
    .trim();
  return CJK.test(en) ? undefined : en;
}

/** TRA stations' [Chinese, English] names by StationID (TDX /v2/Rail/TRA/Station, 2026-11-11): the GTFS has no English. */
const TRA_STATIONS: Record<string, string[]> = traStations;
const sameTai = (zh: string) => zh.trim().replace(/台/g, "臺");
const TRA_EN_BY_ZH = new Map(Object.values(TRA_STATIONS).map(([zh = "", en = ""]) => [sameTai(zh), en]));

/**
 * High Speed Rail stations by THSR station id: OTP has no English for them, and the line has
 * only these twelve. "HSR" sets them apart from the TRA station of the same city.
 */
const THSR_STATIONS: Record<string, string> = {
  "0990": "Nangang HSR",
  "1000": "Taipei HSR",
  "1010": "Banqiao HSR",
  "1020": "Taoyuan HSR",
  "1030": "Hsinchu HSR",
  "1035": "Miaoli HSR",
  "1040": "Taichung HSR",
  "1043": "Changhua HSR",
  "1047": "Yunlin HSR",
  "1050": "Chiayi HSR",
  "1060": "Tainan HSR",
  "1070": "Zuoying HSR",
};

/** Taipei Metro's own GTFS names its stops in Chinese only (metro-stations.json says where the English is from). */
const TRTC_STOPS: Record<string, string> = metroStations.stops;
const TRTC_LINES: Record<string, string> = metroStations.lines;
const TRTC_BY_ZH = new Map(Object.entries(metroStations.stations).map(([zh, en]) => [sameTai(zh), en]));

/** A Taipei Metro line's English name from its route id (`trtc:Brown` → Wenhu Line). */
export const metroLineEn = (otpRouteId: string | null | undefined): string | undefined =>
  feedId(otpRouteId) === "trtc" ? TRTC_LINES[localId(otpRouteId) ?? ""] : undefined;

/**
 * A rail station's English name from its stop id (`TRA_1210` → Hsinchu, `THSR_1030` → Hsinchu HSR,
 * `trtc:BR13_DN` → Songshan Airport).
 */
export function stationEn(otpStopId: string | null | undefined): string | undefined {
  const id = localId(otpStopId) ?? "";
  if (feedId(otpStopId) === "trtc") return TRTC_STOPS[id];
  const tra = /^TRA[_-](\d{3,5})$/.exec(id);
  if (tra?.[1]) return TRA_STATIONS[tra[1]]?.[1];
  const hsr = /^THSR[_-](\d{4})$/.exec(id);
  return hsr?.[1] ? THSR_STATIONS[hsr[1]] : undefined;
}

/** A TRA station's English name from its Chinese one (彰化 → Changhua; 台 and 臺 alike). */
export function traStationEnByName(zh: string | null | undefined): string | undefined {
  return zh ? TRA_EN_BY_ZH.get(sameTai(zh)) : undefined;
}

/**
 * Line colours riders know from station signs, for metro and light-rail lines whose GTFS gives none
 * (Taipei Metro's own feed has no route_color). Light rail: Danhai is vermilion, Ankeng khaki.
 */
const LINE_COLORS: Array<[RegExp, string, string]> = [
  [/^trtc:Blue$/, "#0070BD", "BL"],
  [/^trtc:Red$/, "#E3002C", "R"],
  [/^trtc:Green$/, "#008659", "G"],
  [/^trtc:Orange$/, "#F8B61C", "O"],
  [/^trtc:Brown$/, "#C48C31", "BR"],
  [/^trtc:(Yellow|Circular)$|:NTMC_Y_/, "#FFDB00", "Y"],
  [/:TYMC_/, "#8246AF", "A"],
  [/:NTDLRT_/, "#E34234", "V"],
  [/:NTALRT_/, "#C3B091", "K"],
];

/** A metro line's code on station signs ("R", "BL"), short enough to label every train on a map. */
export const lineCode = (routeId: string) => LINE_COLORS.find(([re]) => re.test(routeId))?.[2];

/** A route's colour as `#RRGGBB`: its own (GTFS, without the #), else the line's known colour. */
export function lineColor(routeId: string, gtfsColor?: string | null, name?: string | null): string | undefined {
  if (gtfsColor && /^[0-9a-f]{6}$/i.test(gtfsColor)) return `#${gtfsColor}`;
  if (name?.includes("環狀")) return "#FFDB00";
  return LINE_COLORS.find(([re]) => re.test(routeId))?.[1];
}
