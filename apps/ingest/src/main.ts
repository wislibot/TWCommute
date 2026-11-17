import { TdxClient } from "@twc/tdx";
import { BikeStore } from "./bike/store";
import { BusDemand } from "./bus/demand";
import { BusEtaStore } from "./bus/eta-store";
import { estimatedCallsPerMinute, loadConfig } from "./config";
import { gtfsPaths, readIfExists } from "./gtfs/files";
import { type BusStopRoutes, loadGtfsIndexes } from "./gtfs/indexes";
import { emptyTraIndex } from "./gtfs/tra-index";
import { buildJobs, resolveIntercityRoutes, type State } from "./jobs";
import { HealthRegistry } from "./lib/health";
import { Scheduler } from "./lib/scheduler";
import { TdxUsage } from "./lib/tdx-usage";
import { createServer } from "./server";
import { VehicleStore } from "./vehicles/store";

async function main() {
  const config = loadConfig();
  const health = new HealthRegistry();
  const tdxUsage = new TdxUsage();
  // GPS where it is polled; elsewhere a city's map buses come from its bus times (BUS_CITIES only).
  const vehicleEtaCities = config.VEHICLE_ETA_CITIES.filter(
    (c) => config.BUS_CITIES.includes(c) && !config.VEHICLE_CITIES.includes(c),
  );
  const state: State = {
    bikes: new BikeStore(),
    busEta: new BusEtaStore(),
    busDemand: new BusDemand(config.BUS_IDLE_MINUTES * 60_000),
    traIndex: emptyTraIndex(),
    traTripUpdates: null,
    vehicles: new VehicleStore(),
    vehicleDemand: new BusDemand(config.VEHICLE_IDLE_MINUTES * 60_000),
    headways: new Map(),
  };
  const app = createServer({
    state,
    health,
    tdxUsage,
    publicBaseUrl: config.PUBLIC_BASE_URL,
    internalToken: config.INTERNAL_TOKEN,
    vehicleCities: config.VEHICLE_CITIES,
    vehicleEtaCities,
    logger: true,
  });
  const log = app.log;
  const ignored = config.VEHICLE_ETA_CITIES.filter((c) => !vehicleEtaCities.includes(c));
  if (ignored.length)
    log.warn({ ignored }, "VEHICLE_ETA_CITIES not in BUS_CITIES (no bus times polled) or in VEHICLE_CITIES (GPS)");

  const national = await readIfExists(config.GTFS_INDEX_PATH ?? gtfsPaths(config.DATA_DIR).national);
  let busStopRoutes: BusStopRoutes | null = null;
  if (national) {
    const indexes = loadGtfsIndexes(national.data);
    state.traIndex = indexes.tra;
    state.busEta.setStopRoutes(indexes.busStopRoutes);
    state.headways = indexes.headways;
    busStopRoutes = indexes.busStopRoutes;
    for (const [city, extent] of indexes.cityExtents) state.vehicles.seedExtent(city, extent);
    log.info(
      {
        trains: state.traIndex.tripIdsByTrainNo.size,
        stations: state.traIndex.stopIdByStationId.size,
        tripsWithStops: state.traIndex.stopsByTripId.size,
        busStops: indexes.busStopRoutes.size,
        headwayRoutes: indexes.headways.size,
      },
      "loaded TRA and bus stop indexes from GTFS",
    );
  } else {
    log.warn("no GTFS bundle found; TRA delays will not be mapped until `pnpm fetch-gtfs` has run");
  }

  const tdx = new TdxClient({
    clientId: config.TDX_CLIENT_ID,
    clientSecret: config.TDX_CLIENT_SECRET,
    ratePerMinute: config.TDX_RATE_PER_MINUTE,
    onResponse: ({ url }) => tdxUsage.record(url),
  });
  const perMinute = estimatedCallsPerMinute(config);
  log.info(
    { callsPerMinute: perMinute.toFixed(1), allowedPerMinute: config.TDX_RATE_PER_MINUTE },
    "estimated TDX usage",
  );
  if (perMinute > config.TDX_RATE_PER_MINUTE) {
    log.warn(
      { callsPerMinute: perMinute.toFixed(1), allowedPerMinute: config.TDX_RATE_PER_MINUTE },
      "polling needs more TDX requests than the plan allows; data will lag. Reduce cities/intervals or upgrade the TDX plan",
    );
  }

  let intercityRoutes: readonly string[] | undefined;
  if (config.BUS_INTERCITY) {
    intercityRoutes = resolveIntercityRoutes(config.BUS_INTERCITY_ROUTES, busStopRoutes, log);
    log.info({ routes: intercityRoutes?.length ?? "all" }, "InterCity ETA routes to poll");
  }

  const scheduler = new Scheduler(health, log);
  for (const { job, delayMs } of buildJobs(config, tdx, state, log, intercityRoutes)) scheduler.add(job, delayMs);
  state.busDemand.onWake((feed) => scheduler.trigger(`bus-eta:${feed}`));
  state.vehicleDemand.onWake((feed) => scheduler.trigger(feed === "TRA" ? "tra-board" : `bus-vehicles:${feed}`));

  const shutdown = async () => {
    scheduler.stop();
    await app.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  await app.listen({ host: config.HOST, port: config.PORT });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
