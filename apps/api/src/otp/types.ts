/** Response shapes for the queries in ./queries.ts (subset of the OTP schema). */

export interface OtpLegTime {
  scheduledTime: string;
  estimated: { time: string; delay: string } | null;
}

export interface OtpRentalStation {
  stationId: string | null;
  name: string;
  lat: number | null;
  lon: number | null;
  realtime: boolean | null;
  availableVehicles: { total: number } | null;
  availableSpaces: { total: number } | null;
}

export interface OtpPlace {
  name: string | null;
  lat: number;
  lon: number;
  stop: { gtfsId: string; code: string | null } | null;
  vehicleRentalStation: OtpRentalStation | null;
}

export interface OtpLeg {
  mode: string | null;
  distance: number | null;
  duration: number | null;
  transitLeg: boolean | null;
  rentedBike: boolean | null;
  realTime: boolean | null;
  realtimeState: "SCHEDULED" | "UPDATED" | "CANCELED" | "ADDED" | "MODIFIED" | null;
  headsign: string | null;
  start: OtpLegTime;
  end: OtpLegTime;
  from: OtpPlace;
  to: OtpPlace;
  route: {
    gtfsId: string;
    shortName: string | null;
    longName: string | null;
    longNameEn?: string | null;
    color: string | null;
    textColor: string | null;
    agency: { gtfsId: string; name: string } | null;
  } | null;
  trip: { gtfsId: string; directionId: string | null } | null;
  legGeometry: { points: string | null } | null;
  /** Every stop the ride calls at, boarding and alighting included; empty for walks. Absent in old fixtures. */
  stopCalls?: OtpStopCall[];
}

export interface OtpStopCall {
  /** Empty for flexible-zone calls, which are not a Stop. */
  stopLocation: { gtfsId?: string; name?: string; nameEn?: string | null; lat?: number; lon?: number };
  schedule: { time: { arrival?: string | null; departure?: string | null } | null } | null;
  realTime: { arrival: { time: string } | null } | null;
}

export interface OtpItinerary {
  start: string | null;
  end: string | null;
  duration: number | null;
  numberOfTransfers: number;
  walkDistance: number | null;
  legs: (OtpLeg | null)[];
}

export interface OtpPlanData {
  planConnection: {
    routingErrors: { code: string; description: string }[];
    pageInfo: { startCursor: string | null; endCursor: string | null; hasNextPage: boolean; hasPreviousPage: boolean };
    edges: ({ node: OtpItinerary } | null)[] | null;
  } | null;
}

export interface OtpStopsNearbyData {
  stopsByRadius: {
    edges:
      | ({
          node: {
            distance: number | null;
            stop: {
              gtfsId: string;
              name: string;
              nameEn: string | null;
              code: string | null;
              lat: number;
              lon: number;
              vehicleMode: string | null;
            } | null;
          } | null;
        } | null)[]
      | null;
  } | null;
}

export interface OtpStoptime {
  scheduledDeparture: number | null;
  realtimeDeparture: number | null;
  realtime: boolean | null;
  realtimeState: string | null;
  serviceDay: number | null;
  headsign: string | null;
  trip: {
    gtfsId: string;
    directionId: string | null;
    route: {
      gtfsId: string;
      shortName: string | null;
      longName?: string | null;
      longNameEn?: string | null;
      mode: string | null;
      color?: string | null;
    };
    /** The trip's stops in order (only on the departure board query). */
    stoptimes?:
      | ({
          scheduledDeparture: number | null;
          stop: { gtfsId: string; name: string; nameEn: string | null } | null;
        } | null)[]
      | null;
  } | null;
}

export interface OtpStopDeparturesData {
  stop: {
    gtfsId: string;
    name: string;
    nameEn: string | null;
    code: string | null;
    lat: number;
    lon: number;
    vehicleMode: string | null;
    patterns:
      | ({
          directionId: number | null;
          headsign: string | null;
          route: {
            gtfsId: string;
            shortName: string | null;
            longName?: string | null;
            longNameEn?: string | null;
            mode: string | null;
            color?: string | null;
          };
          /** The pattern's stops in order (for headway routes, which have no trip times on the board). */
          stops?: ({ gtfsId: string; name: string; nameEn: string | null } | null)[] | null;
        } | null)[]
      | null;
    stoptimesWithoutPatterns: (OtpStoptime | null)[] | null;
  } | null;
}

export interface OtpSearchStop {
  gtfsId: string;
  zh: string;
  en: string;
  lat: number;
  lon: number;
  vehicleMode: string | null;
  parentStation?: { gtfsId: string } | null;
}

export interface OtpSearchIndexData {
  stations: (OtpSearchStop | null)[] | null;
  stops: (OtpSearchStop | null)[] | null;
}
