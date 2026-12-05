import type { BBox, Departure, DepartureBoard, LineStop, StopSummary } from "@twc/contracts";
import { lineColor, localId, routeLabel, routeNameEn, stationEn, tdxRouteKey } from "../lib/ids";
import type { EtaQuery, EtaResult, IngestClient } from "../lib/ingest-client";
import type { OtpClient } from "../otp/client";
import { STOP_DEPARTURES_QUERY, STOPS_IN_BOX_QUERY, STOPS_NEARBY_QUERY } from "../otp/queries";
import type {
  OtpNearbyStop,
  OtpStopDeparturesData,
  OtpStopsInBoxData,
  OtpStopsNearbyData,
  OtpStoptime,
} from "../otp/types";
import { mapMode } from "../plan/map";
import { serviceAlert, silentFeeds } from "../plan/service-alert";
import { meters } from "../vehicles/line";
import stopBearings from "./bearings.json";
import stationExits from "./exits.json";

/**
 * A station's exits by each of its platform ids, from TDX StationExit (Taipei, New Taipei and Taoyuan
 * Metro, high-speed rail; TDX has none for TRA or light rail). 95% carry the same number within 50 m
 * as OpenStreetMap's entrances.
 * shortcut: a snapshot of 2026-11-30 built by hand, move it into the data refresh when exits change.
 */
const EXITS = new Map(stationExits.flatMap((s) => s.ids.map((id) => [id, s.exits] as const)));

/**
 * The way buses drive off from each pole (degrees from north, by TDX StopUID), from TDX's `Bearing`:
 * it tells a pole from its twin across the road, which has the same name. 94% of our bus stops have one.
 * shortcut: a snapshot of 2026-11-30 built by hand, move it into the data refresh with the exits.
 */
const BEARINGS = new Map(
  Object.entries(stopBearings).flatMap(([degrees, ids]) => ids.split(",").map((id) => [id, Number(degrees)] as const)),
);
function heading(id: string): { bearing?: number } {
  const bearing = BEARINGS.get(localId(id) ?? "");
  return bearing === undefined ? {} : { bearing };
}

export interface StopDeps {
  otp: Pick<OtpClient, "query">;
  ingest: Pick<IngestClient, "busEta"> & Partial<Pick<IngestClient, "health">>;
  now?: () => Date;
}

/** OTP gives the Chinese name again when a stop has no English one; TRA stations have none in the GTFS. */
function english(id: string, zh: string, en: string | null): { nameEn?: string } {
  const name = en && en !== zh ? en : stationEn(id);
  return name ? { nameEn: name } : {};
}

/** Stops asked of OTP, nearest first; those returned; and at most this many sharing one name. */
const OTP_FIRST = 200;
const MAX_NEARBY = 30;
const IDS_PER_NAME = 6;

/** Taipei Metro names each platform ("士林-上行月臺(淡水信義線)"); riders know the station, and its platforms then group as one. */
export const stationName = (name: string) => name.replace(/-[上下]行月臺(\(.*\))?$/, "");

function summary(s: OtpNearbyStop, distance?: number | null): StopSummary {
  return {
    id: s.gtfsId,
    name: stationName(s.name),
    ...english(s.gtfsId, s.name, s.nameEn),
    ...(s.code ? { code: s.code } : {}),
    lat: s.lat,
    lon: s.lon,
    ...(distance !== null && distance !== undefined ? { distanceMeters: distance } : {}),
    ...heading(s.gtfsId),
    modes: s.vehicleMode ? [mapMode(s.vehicleMode)] : [],
  };
}

export async function nearbyStops(
  lat: number,
  lon: number,
  radius: number,
  deps: Pick<StopDeps, "otp">,
): Promise<StopSummary[]> {
  const data = await deps.otp.query<OtpStopsNearbyData>(STOPS_NEARBY_QUERY, { lat, lon, radius, first: OTP_FIRST });
  // Taipei's buses have one stop per route at the same pole (26 "臺北車站(忠孝)" at Taipei Main), so
  // the nearest 30 stops could all be one pole and hide the metro 190 m away: a few per name instead.
  const perName = new Map<string, number>();
  return (
    (data.stopsByRadius?.edges ?? [])
      .map((e) => e?.node)
      .filter((n): n is NonNullable<typeof n> => !!n?.stop)
      // No route stops there (e.g. the national feed's metro platforms, whose trips we leave out).
      .filter((n) => !!n.stop?.vehicleMode)
      // OTP does not return them nearest first; the per-name cap and the app both need that order.
      .sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0))
      .filter((n) => {
        // biome-ignore lint/style/noNonNullAssertion: filtered above
        const name = stationName(n.stop!.name);
        const seen = perName.get(name) ?? 0;
        perName.set(name, seen + 1);
        return seen < IDS_PER_NAME;
      })
      .slice(0, MAX_NEARBY)
      // biome-ignore lint/style/noNonNullAssertion: filtered above
      .map((n) => summary(n.stop!, n.distance))
  );
}

/** For a map: at most this many records of one name at one spot (a pole), and this many poles. */
const IDS_PER_POLE = 4;
const MAX_POLES_IN_BOX = 1000;

/**
 * Every stop in `box`, for a map of it, nearest `near` (the middle of what the rider sees) first.
 * The nearest 30 reach only 400 m at Taipei Main, a quarter of a phone's screen there. A pole keeps
 * a few of its one-per-route records: the app draws one dot for it and asks those records' boards
 * when it is tapped. No distance: the middle of a map is not where the rider stands.
 */
export async function stopsInBox(
  box: BBox,
  near: { lat: number; lon: number },
  deps: Pick<StopDeps, "otp">,
): Promise<StopSummary[]> {
  const data = await deps.otp.query<OtpStopsInBoxData>(STOPS_IN_BOX_QUERY, { ...box });
  const perPole = new Map<string, number>();
  return (
    (data.stopsByBbox ?? [])
      // No route stops there (see nearbyStops).
      .filter((s): s is OtpNearbyStop => !!s?.vehicleMode)
      .map((s) => ({ s, d: meters([near.lon, near.lat], [s.lon, s.lat]) }))
      // One pole's records are equally far: by id then, so the same few stand for it on every ask.
      .sort((a, b) => a.d - b.d || (a.s.gtfsId < b.s.gtfsId ? -1 : 1))
      .filter(({ s }) => {
        // To about 10 m: one pole's records share a spot; the pole across the street is its own.
        const pole = `${stationName(s.name)}|${s.lat.toFixed(4)}|${s.lon.toFixed(4)}`;
        const seen = perPole.get(pole);
        // The limit counts poles, so a pole's extra records never push the poles at the map's edge out.
        if (seen === undefined && perPole.size >= MAX_POLES_IN_BOX) return false;
        perPole.set(pole, (seen ?? 0) + 1);
        return (seen ?? 0) < IDS_PER_POLE;
      })
      .map(({ s }) => summary(s))
  );
}

/**
 * Stops drawn on a departure's line: up to this many before the boarding stop, and the rest of six
 * after it (at least one), so a trip that starts here still fills the strip.
 */
const LINE_BEFORE = 4;
const LINE_STOPS = 6;

/**
 * The trip's stops around the boarding stop, for the app's line strip. The boarding stop is the one
 * with this stop's id at this departure's time (a loop route passes a stop twice).
 */
export function lineAround(
  stoptimes: NonNullable<OtpStoptime["trip"]>["stoptimes"],
  stopId: string,
  departure: number,
): Departure["line"] | undefined {
  const times = (stoptimes ?? []).filter(
    (t): t is { scheduledDeparture: number; stop: { gtfsId: string; name: string; nameEn: string | null } } =>
      !!t?.stop && t.scheduledDeparture !== null,
  );
  const board = times.findIndex((t) => t.stop.gtfsId === stopId && t.scheduledDeparture === departure);
  if (board < 0) return undefined;
  const from = Math.max(0, board - LINE_BEFORE);
  const after = Math.max(1, LINE_STOPS - 1 - (board - from));
  const stops: LineStop[] = times.slice(from, board + after + 1).map((t) => ({
    name: stationName(t.stop.name),
    ...english(t.stop.gtfsId, t.stop.name, t.stop.nameEn),
    offsetSeconds: t.scheduledDeparture - departure,
  }));
  return { stops, boardIndex: board - from };
}

/** A city bus's typical time between stops, for headway routes that have no stop times. */
const HEADWAY_STOP_S = 90;

type Pattern = NonNullable<NonNullable<NonNullable<OtpStopDeparturesData["stop"]>["patterns"]>[number]>;

/** The ingest endpoint accepts at most this many queries per call. */
const ETA_BATCH = 50;
/** A board shows departures in the next hour, at most this many in total across routes. */
const BOARD_WINDOW_S = 3600;
const BOARD_DEPARTURES = 20;

interface BoardRow {
  dep: Departure;
  /** TDX lookup key for a bus departure without its own realtime data. */
  query?: EtaQuery;
}

/**
 * Departures for a stop: OTP timetable (with rail delays where available) plus TDX live ETAs
 * per bus route. TDX gives one ETA per route and direction = the next bus, so it is attached to
 * the first scheduled departure of that route only. ETAs come from `ingest.busEta`, the same
 * lookup trip legs use, so a departure board and a trip agree on what is live.
 */
export async function stopDepartures(stopId: string, deps: StopDeps): Promise<DepartureBoard | null> {
  const now = deps.now?.() ?? new Date();
  const data = await deps.otp.query<OtpStopDeparturesData>(STOP_DEPARTURES_QUERY, {
    id: stopId,
    startTime: Math.floor(now.getTime() / 1000),
    timeRange: BOARD_WINDOW_S,
    n: BOARD_DEPARTURES,
  });
  const stop = data.stop;
  if (!stop) return null;

  const stopUid = localId(stop.gtfsId);
  const rows: BoardRow[] = (stop.stoptimesWithoutPatterns ?? [])
    .filter(
      (st): st is NonNullable<typeof st> => !!st?.trip && st.serviceDay !== null && st.scheduledDeparture !== null,
    )
    // A trip that ends here only arrives (TDX leaves its pickup open, so OTP lists it): the Airport
    // MRT's board at Taipei Main showed trains from Laojie River with nowhere to go.
    .filter((st) => {
      const last = st.trip?.stoptimes?.at(-1);
      return !(last?.stop?.gtfsId === stop.gtfsId && last.scheduledDeparture === st.scheduledDeparture);
    })
    .map((st) => {
      // biome-ignore lint/style/noNonNullAssertion: filtered above
      const trip = st.trip!;
      const base = (st.serviceDay ?? 0) * 1000;
      const hasRt = st.realtime === true && st.realtimeDeparture !== null;
      const label = routeLabel(trip.route.gtfsId, trip.route.shortName, st.headsign, trip.route);
      const dep: Departure = {
        routeId: trip.route.gtfsId,
        ...(label.shortName ? { routeShortName: label.shortName } : {}),
        ...(label.shortNameEn ? { routeShortNameEn: label.shortNameEn } : {}),
        ...(label.trainClass ? { trainClass: label.trainClass } : {}),
        mode: mapMode(trip.route.mode),
        ...(lineColor(trip.route.gtfsId, trip.route.color, trip.route.shortName)
          ? { routeColor: lineColor(trip.route.gtfsId, trip.route.color, trip.route.shortName) }
          : {}),
        ...(label.headsign ? { headsign: label.headsign } : {}),
        ...(label.headsignEn ? { headsignEn: label.headsignEn } : {}),
        scheduled: new Date(base + (st.scheduledDeparture ?? 0) * 1000).toISOString(),
        ...(hasRt ? { estimated: new Date(base + (st.realtimeDeparture ?? 0) * 1000).toISOString() } : {}),
        realtime: hasRt ? "live" : "scheduled",
      };
      const line = lineAround(trip.stoptimes, stop.gtfsId, st.scheduledDeparture ?? 0);
      if (line) dep.line = line;
      // Some feeds (e.g. Hsinchu city buses) leave the headsign blank: the trip's last stop says where it goes.
      const end = trip.stoptimes?.at(-1)?.stop;
      if (!dep.headsign && end && end.gtfsId !== stop.gtfsId) {
        dep.headsign = end.name;
        const en = english(end.gtfsId, end.name, end.nameEn).nameEn;
        if (en) dep.headsignEn = en;
      }
      const route = tdxRouteKey(trip.route.gtfsId);
      if (hasRt || !stopUid || !route || (dep.mode !== "BUS" && dep.mode !== "COACH")) return { dep };
      const direction = route.direction ?? (trip.directionId === null ? undefined : Number(trip.directionId));
      return { dep, query: { stopUid, ...route, ...(Number.isFinite(direction) ? { direction } : {}) } };
    })
    .sort((a, b) => Date.parse(a.dep.scheduled) - Date.parse(b.dep.scheduled));

  // One lookup per route and direction, answered on its first scheduled departure.
  const firsts = new Map<string, BoardRow>();
  for (const row of rows) {
    if (!row.query) continue;
    const key = `${row.query.subRouteUid}|${row.query.direction ?? ""}`;
    if (!firsts.has(key)) firsts.set(key, row);
  }
  const targets = [...firsts.values()];

  // Bus routes at this stop with no timetabled departure in the board's hour. OTP lists no stop
  // times for trips that run on headways (frequencies.txt: 219 routes in the TDX feed, e.g. 307莒光
  // at Taipei Main Station), and Taipei timetables miss buses TDX tracks (on 2026-10-12 at 20:05,
  // route 253's next timetabled trip was 21:18 while TDX predicted a bus in 5 minutes). A live
  // prediction within the hour is shown as the departure.
  const listed = new Set(rows.map((r) => r.dep.routeId));
  const headway = new Map<
    string,
    {
      route: { gtfsId: string; shortName: string | null; mode: string | null };
      headsign: string | null;
      stops: Pattern["stops"];
      query: EtaQuery;
    }
  >();
  for (const p of stop.patterns ?? []) {
    if (!p || listed.has(p.route.gtfsId) || !stopUid) continue;
    const mode = mapMode(p.route.mode);
    const route = tdxRouteKey(p.route.gtfsId);
    if ((mode !== "BUS" && mode !== "COACH") || !route) continue;
    const direction = route.direction ?? p.directionId ?? undefined;
    const key = `${route.subRouteUid}|${direction ?? ""}`;
    if (firsts.has(key) || headway.has(key)) continue;
    headway.set(key, {
      route: p.route,
      headsign: p.headsign,
      stops: p.stops,
      query: { stopUid, ...route, ...(direction !== undefined ? { direction } : {}) },
    });
  }
  const headwayRoutes = [...headway.values()];

  const [results, health] = await Promise.all([
    lookupEtas([...targets.map((t) => t.query as EtaQuery), ...headwayRoutes.map((h) => h.query)], deps.ingest),
    deps.ingest.health?.().catch(() => null) ?? null,
  ]);
  const silent = silentFeeds(health, now);
  for (const row of rows) {
    if (row.query && row.dep.realtime !== "live") {
      const alert = serviceAlert(stopUid ?? undefined, null, silent);
      if (alert) row.dep.serviceAlert = alert;
    }
  }
  for (const [k, row] of targets.entries()) {
    const eta = results[k];
    if (eta?.stopStatus === 4) row.dep.serviceAlert = "not_operating_today";
    if (!eta || eta.etaSeconds === null) continue;
    row.dep.realtime = "live";
    row.dep.live = { etaSeconds: eta.etaSeconds, asOf: eta.asOf, source: "tdx-eta", isLastBus: eta.isLastBus };
  }
  const extra: Departure[] = [];
  for (const [k, h] of headwayRoutes.entries()) {
    const eta = results[targets.length + k];
    if (!eta || eta.etaSeconds === null) continue;
    const dueMs = Date.parse(eta.asOf) + eta.etaSeconds * 1000;
    // Same window as the timetable: from a minute ago (bus at the stop) to an hour ahead.
    if (!Number.isFinite(dueMs) || dueMs < now.getTime() - 60_000 || dueMs > now.getTime() + BOARD_WINDOW_S * 1000) {
      continue;
    }
    const due = new Date(dueMs).toISOString();
    const dep: Departure = {
      routeId: h.route.gtfsId,
      ...(h.route.shortName ? { routeShortName: h.route.shortName } : {}),
      ...(routeNameEn(h.route) ? { routeShortNameEn: routeNameEn(h.route) } : {}),
      mode: mapMode(h.route.mode),
      ...(h.headsign ? { headsign: h.headsign } : {}),
      // No timetable for headway trips: the predicted time is the only time there is.
      scheduled: due,
      estimated: due,
      realtime: "live",
      live: { etaSeconds: eta.etaSeconds, asOf: eta.asOf, source: "tdx-eta", isLastBus: eta.isLastBus },
    };
    // shortcut: headway trips have no stop times, so the line spaces stops HEADWAY_STOP_S apart; use
    // TDX's per-stop ETAs if the vehicle's place on the strip needs to be exact.
    const stops = (h.stops ?? []).filter((x): x is NonNullable<typeof x> => !!x);
    const at = stops.findIndex((x) => x.gtfsId === stop.gtfsId);
    if (at >= 0) {
      const timed = stops.map((x, i) => ({ scheduledDeparture: i * HEADWAY_STOP_S, stop: x }));
      const line = lineAround(timed, stop.gtfsId, at * HEADWAY_STOP_S);
      if (line) dep.line = line;
      const end = stops.at(-1);
      if (!dep.headsign && end && end.gtfsId !== stop.gtfsId) {
        dep.headsign = end.name;
        const en = english(end.gtfsId, end.name, end.nameEn).nameEn;
        if (en) dep.headsignEn = en;
      }
    }
    extra.push(dep);
  }

  const departures = [...rows.map((r) => r.dep), ...extra].sort(
    (a, b) => Date.parse(a.estimated ?? a.scheduled) - Date.parse(b.estimated ?? b.scheduled),
  );
  return {
    stop: {
      id: stop.gtfsId,
      name: stationName(stop.name),
      ...english(stop.gtfsId, stop.name, stop.nameEn),
      ...(stop.code ? { code: stop.code } : {}),
      lat: stop.lat,
      lon: stop.lon,
      ...heading(stop.gtfsId),
      modes: stop.vehicleMode ? [mapMode(stop.vehicleMode)] : [],
    },
    departures,
    ...(EXITS.has(stop.gtfsId) ? { exits: EXITS.get(stop.gtfsId) } : {}),
  };
}

/** Batched ETA lookups; live data is best-effort, so a failed batch yields no ETAs. */
export async function lookupEtas(
  queries: EtaQuery[],
  ingest: Pick<IngestClient, "busEta">,
): Promise<(EtaResult | null)[]> {
  const batches: EtaQuery[][] = [];
  for (let i = 0; i < queries.length; i += ETA_BATCH) batches.push(queries.slice(i, i + ETA_BATCH));
  const answers = await Promise.all(
    batches.map((b) => ingest.busEta(b).catch(() => b.map((): EtaResult | null => null))),
  );
  return answers.flat();
}
