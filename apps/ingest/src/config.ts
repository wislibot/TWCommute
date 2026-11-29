import { BIKE_CITIES, type BikeCity, BUS_CITIES, type BusCity, ROUTE_UID_PATTERN } from "@twc/tdx";
import { z } from "zod";
import { OPEN_BIKE_FEEDS } from "./bike/open-data";
import { OPEN_BUS_FEEDS } from "./bus/open-data";

function cityList<T extends string>(all: readonly T[], fallback: string) {
  return z
    .string()
    .default(fallback)
    .transform((raw, ctx) => {
      if (raw.trim() === "all") return [...all];
      if (raw.trim() === "") return [];
      const items = raw.split(",").map((s) => s.trim());
      const unknown = items.filter((c) => !all.includes(c as T));
      if (unknown.length) ctx.addIssue({ code: "custom", message: `Unknown cities: ${unknown.join(", ")}` });
      return items as T[];
    });
}

/** "auto", or a comma list of TDX RouteUIDs; "" (an empty list) means every route. */
const routeList = z
  .string()
  .default("")
  .transform((raw, ctx): string[] | "auto" => {
    if (raw.trim().toLowerCase() === "auto") return "auto";
    const ids = raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const invalid = ids.filter((id) => !ROUTE_UID_PATTERN.test(id));
    if (invalid.length) ctx.addIssue({ code: "custom", message: `Invalid RouteUIDs: ${invalid.join(", ")}` });
    return ids;
  });

const seconds = (def: number) => z.coerce.number().int().positive().default(def);

const EnvSchema = z.object({
  TDX_CLIENT_ID: z.string().min(1),
  TDX_CLIENT_SECRET: z.string().min(1),
  /**
   * Requests/minute allowed for the TDX key. The free member plan allows 5/minute (measured in
   * Phase 0 from TDX's ratelimit-limit headers); polling all cities needs a paid plan.
   */
  TDX_RATE_PER_MINUTE: z.coerce.number().int().positive().default(5),
  HOST: z.string().default("0.0.0.0"),
  PORT: z.coerce.number().int().default(8081),
  /** Base URL other services (OTP) use to reach this service; used inside gbfs.json. */
  PUBLIC_BASE_URL: z.string().default("http://localhost:8081"),
  /** Optional shared secret for /internal/* routes. */
  INTERNAL_TOKEN: z.string().optional(),
  DATA_DIR: z.string().default("./data"),
  /**
   * GTFS zip to index TRA trains and bus stops from (default: the national download in DATA_DIR).
   * A regional setup points this at the trimmed feed OTP uses, which needs far less memory.
   */
  GTFS_INDEX_PATH: z.string().optional(),
  // Defaults fit the free TDX plan (5 requests/minute): one city, about 2 requests a minute in all.
  // Production (all cities, 30-60 s freshness) needs ~60 requests/minute; see docs/DATA.md.
  BIKE_CITIES: cityList<BikeCity>(BIKE_CITIES, "Taipei"),
  BUS_CITIES: cityList<BusCity>(BUS_CITIES, "Taipei"),
  /** Also poll intercity (公路客運) ETAs. */
  BUS_INTERCITY: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  /**
   * Which intercity routes to poll ETAs for: "" the whole national feed; "auto" those in the GTFS
   * index (GTFS_INDEX_PATH, a region's trimmed feed), so a region downloads only its few dozen
   * routes; or a comma list of RouteUIDs (THB5608,THB9003). Still one request per poll.
   */
  BUS_INTERCITY_ROUTES: routeList,
  /**
   * Use the cities' free feeds where they exist (Taipei and New Taipei buses; YouBike in Taipei,
   * New Taipei, Taoyuan, Taichung and Kaohsiung), falling back to TDX when one fails.
   */
  FREE_CITY_FEEDS: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),
  /** Poll a TDX bus ETA feed only while riders asked about it in the last N minutes; 0 always polls. */
  BUS_IDLE_MINUTES: z.coerce.number().int().min(0).default(15),
  BIKE_AVAILABILITY_INTERVAL_S: seconds(120),
  BIKE_STATIONS_INTERVAL_S: seconds(6 * 3600),
  BUS_ETA_INTERVAL_S: seconds(60),
  TRA_DELAY_INTERVAL_S: seconds(120),
  /**
   * Cities whose buses' GPS positions are polled for the live map ("" none). Polled from TDX only
   * while someone has the map open over the city (VEHICLE_IDLE_MINUTES), one call per city per
   * poll; a city's free GPS file (Taipei, New Taipei) is polled always.
   */
  VEHICLE_CITIES: cityList<BusCity>(BUS_CITIES, ""),
  /**
   * Cities whose buses are put on the map from their bus times instead of GPS: each ETA row names
   * the bus due (PlateNumb), so this needs no TDX calls beyond the city's ETA poll (BUS_CITIES).
   * About 150 m less exact for a moving bus than GPS every minute (Hsinchu, 2026-11-15). A city in
   * VEHICLE_CITIES too uses its GPS.
   */
  VEHICLE_ETA_CITIES: cityList<BusCity>(BUS_CITIES, ""),
  VEHICLE_INTERVAL_S: seconds(30),
  /** Where TRA trains are (one national call), polled while someone has the map open. */
  TRA_BOARD_INTERVAL_S: seconds(120),
  /** Stop polling vehicles this long after the last map request. */
  VEHICLE_IDLE_MINUTES: z.coerce.number().positive().default(3),
});

export type Config = z.infer<typeof EnvSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("\n  ");
    throw new Error(`Invalid ingest configuration:\n  ${issues}`);
  }
  return parsed.data;
}

/**
 * Most TDX calls per minute for this configuration: free city feeds are left out, and with
 * BUS_IDLE_MINUTES quiet bus feeds cost nothing. It does not depend on how many people use the app.
 */
export function estimatedCallsPerMinute(c: Config): number {
  const free = (city: string, feeds: object) => c.FREE_CITY_FEEDS && city in feeds;
  const busFeeds = c.BUS_CITIES.length + (c.BUS_INTERCITY ? 1 : 0);
  const tdxBusEta = busFeeds - c.BUS_CITIES.filter((city) => free(city, OPEN_BUS_FEEDS)).length;
  const tdxBikes = c.BIKE_CITIES.filter((city) => !free(city, OPEN_BIKE_FEEDS)).length;
  return (
    60 *
    (tdxBusEta / c.BUS_ETA_INTERVAL_S +
      tdxBikes / c.BIKE_AVAILABILITY_INTERVAL_S +
      tdxBikes / c.BIKE_STATIONS_INTERVAL_S +
      busFeeds / (12 * 3600) +
      1 / c.TRA_DELAY_INTERVAL_S +
      // While the live map is open; nothing otherwise.
      c.VEHICLE_CITIES.filter((city) => !free(city, OPEN_BUS_FEEDS)).length / c.VEHICLE_INTERVAL_S +
      1 / c.TRA_BOARD_INTERVAL_S)
  );
}
