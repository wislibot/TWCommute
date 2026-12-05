/**
 * Request/response contracts shared by the API service and the mobile app.
 * The API validates inbound requests with these schemas; the app uses the
 * inferred types (and may validate responses in development builds).
 */
import { z } from "zod";

export const LOCALES = ["zh-TW", "en", "ja", "ko"] as const;
export const Locale = z.enum(LOCALES);
export type Locale = z.infer<typeof Locale>;

/** A localized string. `zh` is always present; other languages are optional. */
export const LocalizedName = z.object({
  zh: z.string(),
  en: z.string().optional(),
  ja: z.string().optional(),
  ko: z.string().optional(),
});
export type LocalizedName = z.infer<typeof LocalizedName>;

const Latitude = z.number().min(-90).max(90);
const Longitude = z.number().min(-180).max(180);

/** A place the user typed or picked: a coordinate, optionally pinned to a stop/station. */
export const PlaceInput = z.object({
  lat: Latitude,
  lon: Longitude,
  label: z.string().max(200).optional(),
  /** OTP stop/station id (`FeedId:StopId`) when the user picked a stop. */
  stopId: z.string().max(200).optional(),
});
export type PlaceInput = z.infer<typeof PlaceInput>;

export const MAX_VIAS = 5;
export const MAX_DWELL_MINUTES = 12 * 60;

export const ViaInput = z.object({
  place: PlaceInput,
  /** How long the user stays at this stop before continuing. */
  dwellMinutes: z.number().int().min(0).max(MAX_DWELL_MINUTES),
});
export type ViaInput = z.infer<typeof ViaInput>;

export const TRANSIT_MODES = ["SUBWAY", "RAIL", "BUS", "COACH", "TRAM", "FERRY", "GONDOLA", "AIRPLANE"] as const;
export const TransitMode = z.enum(TRANSIT_MODES);
export type TransitMode = z.infer<typeof TransitMode>;

export const PlanRequest = z.object({
  from: PlaceInput,
  to: PlaceInput,
  vias: z.array(ViaInput).max(MAX_VIAS).default([]),
  /** ISO-8601 with offset. Defaults to "now" on the server. */
  time: z.iso.datetime({ offset: true }).optional(),
  arriveBy: z.boolean().default(false),
  transitModes: z.array(TransitMode).min(1).optional(),
  /** Allow YouBike for first/last mile and direct trips. */
  bikeShare: z.boolean().default(true),
  /** Selected TPASS pass id (see @twc/fares) to evaluate coverage. */
  tpassId: z.string().max(64).optional(),
  locale: Locale.default("en"),
  /** Pagination cursor from a previous response. */
  cursor: z.string().max(2000).optional(),
});
export type PlanRequest = z.infer<typeof PlanRequest>;
export type PlanRequestInput = z.input<typeof PlanRequest>;

export const LEG_MODES = ["WALK", "BICYCLE", ...TRANSIT_MODES, "OTHER"] as const;
export const LegMode = z.enum(LEG_MODES);
export type LegMode = z.infer<typeof LegMode>;

export const LegTime = z.object({
  scheduled: z.string(),
  /** Present when a live prediction is applied to this time. */
  estimated: z.string().optional(),
  delaySeconds: z.number().int().optional(),
});
export type LegTime = z.infer<typeof LegTime>;

export const DockInfo = z.object({
  stationId: z.string(),
  name: z.string(),
  lat: z.number(),
  lon: z.number(),
  bikesAvailable: z.number().int().nullable(),
  docksAvailable: z.number().int().nullable(),
});
export type DockInfo = z.infer<typeof DockInfo>;

export const RiskLevel = z.enum(["low", "medium", "high"]);
export type RiskLevel = z.infer<typeof RiskLevel>;

export const DockRisk = z.object({
  level: RiskLevel,
  /** Machine-readable reasons; the app maps these to localized text. */
  reasons: z.array(
    z.enum([
      "few_bikes_at_pickup",
      "no_bikes_at_pickup",
      "few_docks_at_dropoff",
      "no_docks_at_dropoff",
      "long_lead_time",
      "no_realtime",
    ]),
  ),
  backup: DockInfo.optional(),
});
export type DockRisk = z.infer<typeof DockRisk>;

/**
 * "live": times include a real-time prediction (GTFS-RT in the router, or a TDX ETA overlay).
 * "scheduled": timetable only; the app must label it as such.
 */
export const Realtime = z.enum(["live", "scheduled"]);
export type Realtime = z.infer<typeof Realtime>;

export const LegPlace = z.object({
  name: z.string(),
  lat: z.number(),
  lon: z.number(),
  stopId: z.string().optional(),
  stopCode: z.string().optional(),
  /** Set when this place is one of the user's via stops. */
  viaIndex: z.number().int().optional(),
  bikeStation: DockInfo.optional(),
});
export type LegPlace = z.infer<typeof LegPlace>;

/** TRA train classes the app names (the class code in TDX route ids; see api lib/ids.ts). */
export const TrainClass = z.enum(["taroko", "puyuma", "tc3000", "tzeChiang", "chuKuang", "local", "fastLocal"]);
export type TrainClass = z.infer<typeof TrainClass>;

export const RouteInfo = z.object({
  id: z.string(),
  /** For a TRA train, its train number. */
  shortName: z.string().optional(),
  /** The route's name in English when it has Chinese in it: TDX's translation, or our glossary (lib/ids.ts). */
  shortNameEn: z.string().optional(),
  trainClass: TrainClass.optional(),
  longName: z.string().optional(),
  color: z.string().optional(),
  textColor: z.string().optional(),
  agencyName: z.string().optional(),
});
export type RouteInfo = z.infer<typeof RouteInfo>;

/**
 * Why a bus may not run although the timetable lists it: TDX marks the route "not operating today"
 * at this stop (StopStatus 4), or the operator reports no live bus at all during service hours (e.g.
 * a typhoon suspension). The timetable is still shown; the app warns next to it.
 */
export const ServiceAlert = z.enum(["not_operating_today", "no_live_service"]);
export type ServiceAlert = z.infer<typeof ServiceAlert>;

export const LiveArrival = z.object({
  /** Seconds until the vehicle reaches the boarding stop, as of `asOf`. */
  etaSeconds: z.number().int().nullable(),
  asOf: z.string(),
  source: z.enum(["tdx-eta", "gtfs-rt"]),
  isLastBus: z.boolean().optional(),
});
export type LiveArrival = z.infer<typeof LiveArrival>;

/** A stop a ride calls at, so the app can count stops down to the one to get off at. */
export const LegStop = z.object({
  stopId: z.string(),
  name: z.string(),
  lat: z.number(),
  lon: z.number(),
  /** When the vehicle is due here: the live estimate if there is one, else the timetable. */
  time: z.string().optional(),
});
export type LegStop = z.infer<typeof LegStop>;

export const Leg = z.object({
  mode: LegMode,
  from: LegPlace,
  to: LegPlace,
  start: LegTime,
  end: LegTime,
  durationSeconds: z.number(),
  distanceMeters: z.number(),
  /** Google encoded polyline (precision 5). */
  geometry: z.string().optional(),
  route: RouteInfo.optional(),
  headsign: z.string().optional(),
  /** The headsign in English, when it is a TRA station (the GTFS has no English for those). */
  headsignEn: z.string().optional(),
  tripId: z.string().optional(),
  /** Transit legs: every stop called at, boarding and alighting included. */
  stops: z.array(LegStop).optional(),
  realtime: Realtime,
  live: LiveArrival.optional(),
  serviceAlert: ServiceAlert.optional(),
  rentedBike: z.boolean().default(false),
  dockRisk: DockRisk.optional(),
});
export type Leg = z.infer<typeof Leg>;

export const TpassCoverage = z.object({
  passId: z.string(),
  coverage: z.enum(["covered", "partial", "not_covered", "unknown"]),
});
export type TpassCoverage = z.infer<typeof TpassCoverage>;

export const Itinerary = z.object({
  id: z.string(),
  start: z.string(),
  end: z.string(),
  durationSeconds: z.number(),
  transfers: z.number().int(),
  walkDistanceMeters: z.number(),
  legs: z.array(Leg),
  tpass: TpassCoverage.optional(),
});
export type Itinerary = z.infer<typeof Itinerary>;

export const PlanError = z.object({
  code: z.string(),
  message: z.string(),
});
export type PlanError = z.infer<typeof PlanError>;

export const PlanResponse = z.object({
  itineraries: z.array(Itinerary),
  errors: z.array(PlanError),
  nextCursor: z.string().optional(),
  previousCursor: z.string().optional(),
});
export type PlanResponse = z.infer<typeof PlanResponse>;

export const StopSummary = z.object({
  id: z.string(),
  name: z.string(),
  /** The stop's English name, when the GTFS has one. */
  nameEn: z.string().optional(),
  code: z.string().optional(),
  lat: z.number(),
  lon: z.number(),
  distanceMeters: z.number().optional(),
  /** The way buses drive off from this pole, in degrees clockwise from north (one of eight). */
  bearing: z.number().optional(),
  modes: z.array(LegMode).default([]),
});
export type StopSummary = z.infer<typeof StopSummary>;

/** A stop on a departure's trip, near the boarding stop (see `Departure.line`). */
export const LineStop = z.object({
  name: z.string(),
  nameEn: z.string().optional(),
  /** Timetabled seconds from the boarding stop to this one: negative before it, positive after. */
  offsetSeconds: z.number().int(),
});
export type LineStop = z.infer<typeof LineStop>;

export const Departure = z.object({
  routeId: z.string(),
  /** The line's colour (`#RRGGBB`), e.g. an MRT line's; the app falls back to the mode's colour. */
  routeColor: z.string().optional(),
  /** For a TRA train, its train number. */
  routeShortName: z.string().optional(),
  /** The route's name in English when it has Chinese in it (see `RouteInfo.shortNameEn`). */
  routeShortNameEn: z.string().optional(),
  trainClass: TrainClass.optional(),
  mode: LegMode,
  /** Where it goes; the trip's last stop when the feed gives no headsign. */
  headsign: z.string().optional(),
  /** The headsign in English: a TRA station's, or the last stop's English name. */
  headsignEn: z.string().optional(),
  /**
   * Timetabled time. For a bus with no timetabled departure in the board's window (headway
   * trips, or a timetable that misses buses TDX tracks) it is the predicted time, as `estimated`.
   */
  scheduled: z.string(),
  estimated: z.string().optional(),
  realtime: Realtime,
  live: LiveArrival.optional(),
  serviceAlert: ServiceAlert.optional(),
  /**
   * The trip's stops around the boarding stop, in order, for drawing the route as a line: a few
   * before it (where the vehicle comes from) and one after. Absent for headway-only buses.
   */
  line: z.object({ stops: z.array(LineStop), boardIndex: z.number().int().min(0) }).optional(),
});
export type Departure = z.infer<typeof Departure>;

/** A station's way in from the street. */
export const StationExit = z.object({
  /** As signed at the entrance ("3", "M1", "2A"); empty for a station's one unnumbered exit. */
  ref: z.string(),
  lat: z.number(),
  lon: z.number(),
  lift: z.boolean(),
});
export type StationExit = z.infer<typeof StationExit>;

export const DepartureBoard = z.object({
  stop: StopSummary,
  departures: z.array(Departure),
  /** The exits of the station this platform belongs to: metro and high-speed rail only. */
  exits: z.array(StationExit).optional(),
});
export type DepartureBoard = z.infer<typeof DepartureBoard>;

export const BIKE_SERVICE_TYPES = ["youbike1", "youbike2", "moovo"] as const;
export const BikeServiceType = z.enum(BIKE_SERVICE_TYPES);
export type BikeServiceType = z.infer<typeof BikeServiceType>;

export const BikeStation = z.object({
  id: z.string(),
  name: LocalizedName,
  lat: z.number(),
  lon: z.number(),
  serviceType: BikeServiceType,
  capacity: z.number().int().nullable(),
  bikes: z.number().int().nullable(),
  /** Electric-assist (YouBike 2.0E) bikes, a subset of `bikes`. */
  ebikes: z.number().int().nullable(),
  docks: z.number().int().nullable(),
  status: z.enum(["active", "suspended", "closed", "unknown"]),
  updatedAt: z.string().nullable(),
});
export type BikeStation = z.infer<typeof BikeStation>;

export const BBox = z.object({
  minLat: Latitude,
  minLon: Longitude,
  maxLat: Latitude,
  maxLon: Longitude,
});
export type BBox = z.infer<typeof BBox>;

/** A walk between two points, for guiding the rider on foot. */
export const WalkQuery = z.object({
  fromLat: z.coerce.number().min(21).max(27),
  fromLon: z.coerce.number().min(118).max(123),
  toLat: z.coerce.number().min(21).max(27),
  toLon: z.coerce.number().min(118).max(123),
  locale: Locale.default("en"),
});
export type WalkQuery = z.infer<typeof WalkQuery>;

/** OTP's turn at the start of a step (DEPART for the first; CONTINUE when the street name changes). */
export const WALK_TURNS = [
  "DEPART",
  "CONTINUE",
  "LEFT",
  "RIGHT",
  "SLIGHTLY_LEFT",
  "SLIGHTLY_RIGHT",
  "HARD_LEFT",
  "HARD_RIGHT",
  "UTURN_LEFT",
  "UTURN_RIGHT",
  "CIRCLE_CLOCKWISE",
  "CIRCLE_COUNTERCLOCKWISE",
  "ELEVATOR",
  "ENTER_STATION",
  "EXIT_STATION",
  "FOLLOW_SIGNS",
] as const;
export const WalkTurn = z.enum(WALK_TURNS);
export type WalkTurn = z.infer<typeof WalkTurn>;

/** One instruction: at (lat, lon), make `turn` onto `street`, then walk `distance` meters. */
export const WalkStep = z.object({
  lat: z.number(),
  lon: z.number(),
  turn: WalkTurn,
  /** Absent for unnamed paths and sidewalks. */
  street: z.string().optional(),
  distance: z.number(),
});
export type WalkStep = z.infer<typeof WalkStep>;

export const WalkRoute = z.object({
  /** Meters along the path. */
  distance: z.number(),
  /** Seconds at OTP's walking speed. */
  duration: z.number(),
  /** Encoded polyline (precision 5), as legGeometry. */
  points: z.string(),
  steps: z.array(WalkStep),
});
export type WalkRoute = z.infer<typeof WalkRoute>;

export const FeedHealth = z.object({
  feed: z.string(),
  lastSuccessAt: z.string().nullable(),
  lastError: z.string().nullable(),
  ageSeconds: z.number().nullable(),
  healthy: z.boolean(),
});
export type FeedHealth = z.infer<typeof FeedHealth>;

export const HealthResponse = z.object({
  status: z.enum(["ok", "degraded"]),
  feeds: z.array(FeedHealth),
  /** Per bus ETA feed (TDX city name or "InterCity"): how many stop/route rows carry a live prediction. */
  busLive: z.record(z.string(), z.number().int()).optional(),
});
export type HealthResponse = z.infer<typeof HealthResponse>;

export const SearchResult = z.object({
  id: z.string(),
  name: z.string(),
  lat: z.number(),
  lon: z.number(),
  /** A place is from OpenStreetMap (a shop, school, park, street...): no stop, no modes. */
  kind: z.enum(["station", "stop", "place"]),
  modes: z.array(LegMode).default([]),
});
export type SearchResult = z.infer<typeof SearchResult>;

export const SearchResponse = z.object({ results: z.array(SearchResult) });
export type SearchResponse = z.infer<typeof SearchResponse>;

/**
 * A bus or train on the live map. Where it is comes as a timed track the app interpolates, so it
 * moves smoothly between refreshes: buses from their GPS, TRA trains from the timetable moved by
 * their live delay and held to where TRA's live board puts them, other trains from the timetable.
 */
export const Vehicle = z.object({
  /** Stable while it runs: a bus's plate, a train's trip. */
  id: z.string(),
  mode: LegMode,
  routeId: z.string(),
  /** Route number, or a train's number. */
  name: z.string().optional(),
  nameEn: z.string().optional(),
  trainClass: TrainClass.optional(),
  headsign: z.string().optional(),
  headsignEn: z.string().optional(),
  color: z.string().optional(),
  textColor: z.string().optional(),
  plate: z.string().optional(),
  /** Seen live (GPS, TRA's live board, a bus's live arrival times); false: where the timetable says it is. */
  live: z.boolean(),
  /** Placed from its predicted arrivals at the stops ahead, not GPS: roughly where, often a stop either way. */
  fromTimes: z.boolean().optional(),
  /** Standing at its first stop, waiting to leave. */
  waiting: z.boolean().optional(),
  /** When it was last seen (a GPS fix, the board), or now for a timetable position. */
  seenAt: z.string(),
  delaySeconds: z.number().int().optional(),
  /** Degrees from north, for a vehicle standing still. */
  bearing: z.number().optional(),
  /** `[lon, lat, epochSeconds]` knots, in time order; before the first and after the last it stands still. */
  track: z.array(z.tuple([z.number(), z.number(), z.number()])).min(1),
  /** The next stop, and when it gets there (epoch seconds) when known. */
  next: z.object({ stopId: z.string(), name: z.string(), at: z.number().optional() }).optional(),
  /** `[from, to]` epoch-second spans of its track when it stands at one of its stops. */
  atStops: z.array(z.tuple([z.number(), z.number()])).optional(),
});
export type Vehicle = z.infer<typeof Vehicle>;

export const VehiclesResponse = z.object({
  vehicles: z.array(Vehicle),
  /** Polling just started for this area: ask again in a few seconds. */
  pending: z.boolean().optional(),
});
export type VehiclesResponse = z.infer<typeof VehiclesResponse>;

/** A stop on a route, in the order the route serves it, with when the next vehicle gets there. */
export const RouteStop = z.object({
  id: z.string(),
  name: z.string(),
  nameEn: z.string().optional(),
  lat: z.number(),
  lon: z.number(),
  /** When the next vehicle reaches it (epoch seconds): a live prediction, or a train's timetable. */
  at: z.number().optional(),
  /** `at` comes from live data (TDX's ETA, TRA's live board). */
  live: z.boolean().optional(),
  /** No more vehicles today: the last one has gone, or the route does not run today. */
  noService: z.boolean().optional(),
  /** The next vehicle has not left its first stop yet, so there is no time to give. */
  notYet: z.boolean().optional(),
});
export type RouteStop = z.infer<typeof RouteStop>;

/** A stretch of the day a route runs every few minutes rather than to a timetable ("06:00"–"09:00", every 10). */
export const RouteHeadway = z.object({ from: z.string(), to: z.string(), minutes: z.number() });
export type RouteHeadway = z.infer<typeof RouteHeadway>;

/** A vehicle on a route, and where along its stops: 3.4 is 40% of the way from the fourth stop to the fifth. */
export const RouteVehicle = Vehicle.extend({ progress: z.number() });
export type RouteVehicle = z.infer<typeof RouteVehicle>;

/** One route (a bus route one way, or one train) with its stops, vehicles and timetable. */
export const RouteView = z.object({
  route: z.object({
    id: z.string(),
    mode: LegMode,
    name: z.string().optional(),
    nameEn: z.string().optional(),
    trainClass: TrainClass.optional(),
    color: z.string().optional(),
    headsign: z.string().optional(),
    headsignEn: z.string().optional(),
  }),
  /** The same route the other way, when there is one. */
  reverseId: z.string().optional(),
  /** `[lon, lat]` along the route. */
  shape: z.array(z.tuple([z.number(), z.number()])),
  stops: z.array(RouteStop),
  /** The rider's stop in `stops`: the one asked for, or the nearest to them; none when they are not near the route. */
  you: z.number().int().optional(),
  vehicles: z.array(RouteVehicle),
  /**
   * Today's timetabled departures from the rider's stop, or from the first stop without one (ISO),
   * in order; empty for a train or a headway route.
   */
  times: z.array(z.string()),
  /** For a route that runs every few minutes: how often, through the day. */
  headways: z.array(RouteHeadway).optional(),
});
export type RouteView = z.infer<typeof RouteView>;
