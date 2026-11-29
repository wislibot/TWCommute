import {
  type BikeCity,
  type BusCity,
  getBikeAvailability,
  getBikeStations,
  getBusEta,
  getBusPositions,
  getBusRoutes,
  getTraLiveBoard,
  getTraLiveTrainDelay,
  type TdxClient,
} from "@twc/tdx";
import { fetchOpenBikeFeed, OPEN_BIKE_FEEDS } from "./bike/open-data";
import type { BikeStore } from "./bike/store";
import type { BusDemand } from "./bus/demand";
import type { BusEtaStore } from "./bus/eta-store";
import { OPEN_BUS_FEEDS, OpenBusEtaFeed } from "./bus/open-data";
import type { Config } from "./config";
import type { RouteHeadways } from "./gtfs/indexes";
import { type BusStopRoutes, intercityRouteUids } from "./gtfs/indexes";
import type { TraIndex } from "./gtfs/tra-index";
import type { Job, Logger } from "./lib/scheduler";
import { buildTraTripUpdates } from "./rail/tra-trip-updates";
import type { VehicleStore } from "./vehicles/store";

export interface State {
  bikes: BikeStore;
  busEta: BusEtaStore;
  /** Which bus feeds riders use, so quiet TDX feeds are not polled. */
  busDemand: BusDemand;
  traIndex: TraIndex;
  /** Latest encoded GTFS-RT TripUpdates for TRA, served to OTP. */
  traTripUpdates: Uint8Array | null;
  /** Buses' GPS and where trains are, for the live map. */
  vehicles: VehicleStore;
  /** Which cities' buses (and "TRA") someone has on the map, so nothing else is polled. */
  vehicleDemand: BusDemand;
  /** Routes that run every few minutes (GTFS frequencies), by route_id. */
  headways: RouteHeadways;
}

/** Route lists change rarely; refresh twice a day (1 request per city per 12 h). */
const BUS_ROUTES_INTERVAL_MS = 12 * 3600_000;

/**
 * RouteUIDs to poll InterCity ETAs for; undefined polls the whole national feed. "auto" takes the
 * intercity routes of the loaded GTFS index (`busStopRoutes`, null when none was loaded), and falls
 * back to the whole feed, with a warning, when that gives none or too many for one request.
 */
export function resolveIntercityRoutes(
  setting: Config["BUS_INTERCITY_ROUTES"],
  busStopRoutes: BusStopRoutes | null,
  log: Logger,
): readonly string[] | undefined {
  if (setting !== "auto") return setting.length > 0 ? setting : undefined;
  const routes = busStopRoutes ? intercityRouteUids(busStopRoutes) : null;
  if (routes?.length) return routes;
  const reason = !busStopRoutes
    ? "no GTFS index loaded"
    : routes
      ? "no intercity routes in the GTFS index"
      : "too many intercity routes for one request";
  log.warn({ reason }, "BUS_INTERCITY_ROUTES=auto: polling the whole InterCity ETA feed");
  return undefined;
}

/**
 * All polling jobs, with start offsets so cities are spread across the interval. `intercityRoutes`
 * (see `resolveIntercityRoutes`) narrows the InterCity ETA polls; route lists stay national.
 */
export function buildJobs(
  config: Config,
  tdx: TdxClient,
  state: State,
  log: Logger,
  intercityRoutes?: readonly string[],
): Array<{ job: Job; delayMs: number }> {
  const jobs: Array<{ job: Job; delayMs: number }> = [];
  const spread = (i: number, n: number, intervalMs: number) => Math.floor((i / Math.max(1, n)) * intervalMs);

  config.BIKE_CITIES.forEach((city: BikeCity, i) => {
    const availabilityMs = config.BIKE_AVAILABILITY_INTERVAL_S * 1000;
    if (config.FREE_CITY_FEEDS && OPEN_BIKE_FEEDS[city]) {
      // One free file has both the stations and their counts; TDX only when it fails.
      jobs.push({
        delayMs: spread(i, config.BIKE_CITIES.length, 5_000),
        job: {
          name: `bike-availability:${city}`,
          intervalMs: availabilityMs,
          run: async () => {
            try {
              const open = await fetchOpenBikeFeed(city);
              state.bikes.setStations(city, open.stations);
              state.bikes.setAvailability(city, open.availability);
              return;
            } catch (err) {
              log.warn({ city, err: (err as Error).message }, "free YouBike feed failed; using TDX");
            }
            if (!state.bikes.hasStations(city)) state.bikes.setStations(city, await getBikeStations(tdx, city));
            state.bikes.setAvailability(city, await getBikeAvailability(tdx, city));
          },
        },
      });
      return;
    }
    jobs.push({
      delayMs: spread(i, config.BIKE_CITIES.length, 5_000),
      job: {
        name: `bike-stations:${city}`,
        intervalMs: config.BIKE_STATIONS_INTERVAL_S * 1000,
        run: async () => state.bikes.setStations(city, await getBikeStations(tdx, city)),
      },
    });
    jobs.push({
      // Start after station lists have had a chance to load.
      delayMs: 5_000 + spread(i, config.BIKE_CITIES.length, availabilityMs),
      job: {
        name: `bike-availability:${city}`,
        intervalMs: availabilityMs,
        run: async () => state.bikes.setAvailability(city, await getBikeAvailability(tdx, city)),
      },
    });
  });

  const busFeeds: Array<BusCity | "InterCity"> = [
    ...config.BUS_CITIES,
    ...(config.BUS_INTERCITY ? (["InterCity"] as const) : []),
  ];
  const busMs = config.BUS_ETA_INTERVAL_S * 1000;
  busFeeds.forEach((feed, i) => {
    const open =
      config.FREE_CITY_FEEDS && feed !== "InterCity" && OPEN_BUS_FEEDS[feed] ? new OpenBusEtaFeed(feed) : null;
    jobs.push({
      delayMs: spread(i, busFeeds.length, 10_000),
      job: {
        name: `bus-routes:${feed}`,
        intervalMs: BUS_ROUTES_INTERVAL_MS,
        run: async () => {
          state.busEta.setRoutes(feed, await getBusRoutes(tdx, feed));
          await open
            ?.refreshStops()
            .catch((err: Error) => log.warn({ feed, err: err.message }, "free stop list failed"));
        },
      },
    });
    jobs.push({
      delayMs: spread(i, busFeeds.length, busMs),
      job: {
        name: `bus-eta:${feed}`,
        intervalMs: busMs,
        run: async () => {
          if (open) {
            try {
              const rows = await open.eta();
              // Our IDs are TDX's with a city code added; a mismatch would silently drop every ETA.
              const known = state.busEta.knownStopShare(rows);
              if (known !== null && known < 0.5)
                throw new Error(`only ${Math.round(known * 100)}% of its stops are in the GTFS`);
              state.busEta.replace(feed, rows);
              return;
            } catch (err) {
              log.warn({ feed, err: (err as Error).message }, "free bus ETA feed failed; using TDX");
            }
          }
          if (!state.busDemand.isActive(feed)) {
            state.busEta.drop(feed);
            return;
          }
          state.busEta.replace(feed, await getBusEta(tdx, feed, feed === "InterCity" ? intercityRoutes : undefined));
        },
      },
    });
  });

  jobs.push({
    delayMs: 0,
    job: {
      name: "tra-delay",
      intervalMs: config.TRA_DELAY_INTERVAL_S * 1000,
      run: async () => {
        const delays = await getTraLiveTrainDelay(tdx);
        const result = buildTraTripUpdates(delays, state.traIndex);
        state.traTripUpdates = result.feed;
        if (result.unmatchedTrains + result.unmatchedStations > 0) {
          log.info(
            {
              matched: result.matched,
              viaNextStop: result.offPattern,
              unmatchedTrains: result.unmatchedTrains,
              unmatchedStations: result.unmatchedStations,
            },
            "tra delays mapped to GTFS",
          );
        }
      },
    },
  });

  // The live map: no TDX call is made unless someone has it open (vehicleDemand).
  config.VEHICLE_CITIES.forEach((city, i) => {
    const ms = config.VEHICLE_INTERVAL_S * 1000;
    // Taipei and New Taipei publish their buses' GPS for free; TDX only when that file fails.
    const open = config.FREE_CITY_FEEDS && OPEN_BUS_FEEDS[city] ? new OpenBusEtaFeed(city) : null;
    jobs.push({
      delayMs: spread(i, config.VEHICLE_CITIES.length, ms),
      job: {
        name: `bus-vehicles:${city}`,
        intervalMs: ms,
        run: async () => {
          // The free file is polled always: the file changes once a minute, so a map opened over a
          // quiet city would otherwise draw a third of its buses standing until their second fix.
          if (open) {
            try {
              return state.vehicles.setBuses(city, await open.positions());
            } catch (err) {
              log.warn({ city, err: (err as Error).message }, "free bus GPS feed failed; using TDX");
            }
          }
          if (!state.vehicleDemand.isActive(city)) return state.vehicles.dropBuses(city);
          state.vehicles.setBuses(city, await getBusPositions(tdx, city));
        },
      },
    });
  });
  jobs.push({
    delayMs: 0,
    job: {
      name: "tra-board",
      intervalMs: config.TRA_BOARD_INTERVAL_S * 1000,
      run: async () => {
        if (state.vehicleDemand.isActive("TRA")) state.vehicles.setTraBoard(await getTraLiveBoard(tdx));
      },
    },
  });

  return jobs;
}
