import type { DockInfo, Itinerary, Leg, LegMode, LegPlace, LegStop, Locale, Realtime } from "@twc/contracts";
import { parseIsoDuration } from "../lib/duration";
import { lineColor, routeLabel, stationEn } from "../lib/ids";
import type { OtpItinerary, OtpLeg, OtpLegTime, OtpPlace, OtpRentalStation, OtpStopCall } from "../otp/types";

const MODE_MAP: Record<string, LegMode> = {
  WALK: "WALK",
  BICYCLE: "BICYCLE",
  SCOOTER: "BICYCLE",
  BUS: "BUS",
  TROLLEYBUS: "BUS",
  COACH: "COACH",
  SUBWAY: "SUBWAY",
  MONORAIL: "SUBWAY",
  RAIL: "RAIL",
  TRAM: "TRAM",
  FERRY: "FERRY",
  GONDOLA: "GONDOLA",
  CABLE_CAR: "GONDOLA",
  AIRPLANE: "AIRPLANE",
};

export function mapMode(mode: string | null | undefined): LegMode {
  return (mode && MODE_MAP[mode]) || "OTHER";
}

function legTime(t: OtpLegTime) {
  return {
    scheduled: t.scheduledTime,
    ...(t.estimated ? { estimated: t.estimated.time, delaySeconds: parseIsoDuration(t.estimated.delay) } : {}),
  };
}

function dockInfo(s: OtpRentalStation | null, fallback: OtpPlace): DockInfo | undefined {
  if (!s) return undefined;
  const live = s.realtime !== false;
  return {
    stationId: s.stationId ?? s.name,
    name: s.name,
    lat: s.lat ?? fallback.lat,
    lon: s.lon ?? fallback.lon,
    bikesAvailable: live ? (s.availableVehicles?.total ?? null) : null,
    docksAvailable: live ? (s.availableSpaces?.total ?? null) : null,
  };
}

function place(p: OtpPlace, locale?: Locale): LegPlace {
  const bikeStation = dockInfo(p.vehicleRentalStation, p);
  // OTP has English for bus stops but not TRA stations, so those come from TDX's station list.
  const en = locale && locale !== "zh-TW" ? stationEn(p.stop?.gtfsId) : undefined;
  return {
    // TDX English names sometimes carry double spaces ("Dong  Men Market").
    name: (en ?? p.name ?? p.vehicleRentalStation?.name ?? "").replace(/\s+/g, " ").trim(),
    lat: p.lat,
    lon: p.lon,
    ...(p.stop ? { stopId: p.stop.gtfsId, ...(p.stop.code ? { stopCode: p.stop.code } : {}) } : {}),
    ...(bikeStation ? { bikeStation } : {}),
  };
}

function realtimeOf(leg: OtpLeg): Realtime {
  if (leg.realTime) return "live";
  return leg.realtimeState === "UPDATED" || leg.realtimeState === "MODIFIED" || leg.realtimeState === "ADDED"
    ? "live"
    : "scheduled";
}

function legStops(calls: OtpStopCall[] | undefined, locale?: Locale): LegStop[] {
  const stops: LegStop[] = [];
  for (const c of calls ?? []) {
    const s = c.stopLocation;
    if (!s.gtfsId || s.lat == null || s.lon == null) continue;
    const en = locale && locale !== "zh-TW" ? (stationEn(s.gtfsId) ?? s.nameEn ?? undefined) : undefined;
    const time = c.realTime?.arrival?.time ?? c.schedule?.time?.arrival ?? c.schedule?.time?.departure ?? undefined;
    const name = (en ?? s.name ?? "").replace(/\s+/g, " ").trim();
    stops.push({ stopId: s.gtfsId, name, lat: s.lat, lon: s.lon, ...(time ? { time } : {}) });
  }
  return stops;
}

export function mapLeg(leg: OtpLeg, locale?: Locale): Leg {
  const mode = mapMode(leg.mode);
  const label = routeLabel(leg.route?.gtfsId ?? "", leg.route?.shortName, leg.headsign, leg.route);
  const stops = leg.transitLeg ? legStops(leg.stopCalls, locale) : [];
  return {
    mode,
    from: place(leg.from, locale),
    to: place(leg.to, locale),
    start: legTime(leg.start),
    end: legTime(leg.end),
    durationSeconds: leg.duration ?? 0,
    distanceMeters: leg.distance ?? 0,
    ...(leg.legGeometry?.points ? { geometry: leg.legGeometry.points } : {}),
    ...(leg.route
      ? {
          route: {
            id: leg.route.gtfsId,
            ...(label.shortName ? { shortName: label.shortName } : {}),
            ...(label.shortNameEn ? { shortNameEn: label.shortNameEn } : {}),
            ...(label.trainClass ? { trainClass: label.trainClass } : {}),
            ...(leg.route.longName ? { longName: leg.route.longName } : {}),
            ...(lineColor(leg.route.gtfsId, leg.route.color, leg.route.longName ?? leg.route.shortName)
              ? { color: lineColor(leg.route.gtfsId, leg.route.color, leg.route.longName ?? leg.route.shortName) }
              : {}),
            ...(leg.route.textColor ? { textColor: `#${leg.route.textColor}` } : {}),
            ...(leg.route.agency?.name ? { agencyName: leg.route.agency.name } : {}),
          },
        }
      : {}),
    ...(label.headsign ? { headsign: label.headsign } : {}),
    ...(label.headsignEn ? { headsignEn: label.headsignEn } : {}),
    ...(leg.trip ? { tripId: leg.trip.gtfsId } : {}),
    ...(stops.length >= 2 ? { stops } : {}),
    realtime: leg.transitLeg ? realtimeOf(leg) : "scheduled",
    rentedBike: leg.rentedBike ?? false,
  };
}

/** Map an OTP itinerary. Stops on the way are marked by `joinSegments` (chain.ts). */
export function mapItinerary(it: OtpItinerary, id: string, locale?: Locale): Itinerary {
  const legs = it.legs.filter((l): l is OtpLeg => l !== null).map((l) => mapLeg(l, locale));
  const first = legs[0];
  const last = legs.at(-1);
  return {
    id,
    start: it.start ?? first?.start.scheduled ?? "",
    end: it.end ?? last?.end.scheduled ?? "",
    durationSeconds: it.duration ?? 0,
    transfers: it.numberOfTransfers,
    walkDistanceMeters: it.walkDistance ?? 0,
    legs,
  };
}
