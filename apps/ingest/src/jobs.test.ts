import { gzipSync } from "node:zlib";
import { TDX_AUTH_URL, TdxClient } from "@twc/tdx";
import { describe, expect, it, vi } from "vitest";
import { BikeStore } from "./bike/store";
import { BusDemand } from "./bus/demand";
import { BusEtaStore } from "./bus/eta-store";
import { loadConfig } from "./config";
import type { BusStopRoutes } from "./gtfs/indexes";
import { emptyTraIndex } from "./gtfs/tra-index";
import { buildJobs, resolveIntercityRoutes, type State } from "./jobs";
import { VehicleStore } from "./vehicles/store";

const creds = { TDX_CLIENT_ID: "id", TDX_CLIENT_SECRET: "secret" };
const logger = () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() });
const at = { first: 1, last: 1 };
const hsinchuStops: BusStopRoutes = new Map([
  [
    "THB100903",
    new Map([
      ["THB560801|0", at],
      ["HSZ000101|0", at],
    ]),
  ],
]);

describe("resolveIntercityRoutes", () => {
  it("polls the whole feed for '' and the given routes for a list", () => {
    const log = logger();
    expect(resolveIntercityRoutes([], hsinchuStops, log)).toBeUndefined();
    expect(resolveIntercityRoutes(["THB9003"], hsinchuStops, log)).toEqual(["THB9003"]);
    expect(log.warn).not.toHaveBeenCalled();
  });

  it("takes 'auto' from the GTFS index, else falls back to the whole feed with a warning", () => {
    const log = logger();
    expect(resolveIntercityRoutes("auto", hsinchuStops, log)).toEqual(["THB5608"]);
    expect(log.warn).not.toHaveBeenCalled();
    expect(resolveIntercityRoutes("auto", null, log)).toBeUndefined();
    expect(resolveIntercityRoutes("auto", new Map(), log)).toBeUndefined();
    expect(log.warn).toHaveBeenCalledTimes(2);
  });
});

describe("buildJobs", () => {
  it("filters only the InterCity ETA poll by route, keeping the job names", async () => {
    const urls: string[] = [];
    const fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      urls.push(url);
      return Response.json(url === TDX_AUTH_URL ? { access_token: "t", expires_in: 86_400 } : []);
    }) as typeof globalThis.fetch;
    const tdx = new TdxClient({ clientId: "id", clientSecret: "secret", fetch, ratePerMinute: 1000 });
    const state: State = {
      bikes: new BikeStore(),
      busEta: new BusEtaStore(),
      busDemand: new BusDemand(0),
      traIndex: emptyTraIndex(),
      traTripUpdates: null,
      vehicles: new VehicleStore(),
      vehicleDemand: new BusDemand(0),
      headways: new Map(),
    };
    const config = loadConfig({ ...creds, BUS_CITIES: "Hsinchu", BIKE_CITIES: "", BUS_INTERCITY: "true" });
    const jobs = buildJobs(config, tdx, state, logger(), ["THB5608", "THB9003"]).map((j) => j.job);
    expect(jobs.map((j) => j.name)).toEqual([
      "bus-routes:Hsinchu",
      "bus-eta:Hsinchu",
      "bus-routes:InterCity",
      "bus-eta:InterCity",
      "tra-delay",
      "tra-board",
    ]);
    for (const job of jobs.filter((j) => j.name.startsWith("bus-"))) await job.run();
    const filters = Object.fromEntries(
      urls.filter((u) => u !== TDX_AUTH_URL).map((u) => [new URL(u).pathname, new URL(u).searchParams.get("$filter")]),
    );
    expect(filters).toEqual({
      "/api/basic/v2/Bus/Route/City/Hsinchu": null,
      "/api/basic/v2/Bus/EstimatedTimeOfArrival/City/Hsinchu": null,
      "/api/basic/v2/Bus/Route/InterCity": null,
      "/api/basic/v2/Bus/EstimatedTimeOfArrival/InterCity": "RouteUID eq 'THB5608' or RouteUID eq 'THB9003'",
    });
  });

  function setup(env: Record<string, string>, demand = new BusDemand(0)) {
    const urls: string[] = [];
    const fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      urls.push(url);
      return Response.json(url === TDX_AUTH_URL ? { access_token: "t", expires_in: 86_400 } : []);
    }) as typeof globalThis.fetch;
    const tdx = new TdxClient({ clientId: "id", clientSecret: "secret", fetch, ratePerMinute: 1000 });
    const state: State = {
      bikes: new BikeStore(),
      busEta: new BusEtaStore(),
      busDemand: demand,
      traIndex: emptyTraIndex(),
      traTripUpdates: null,
      vehicles: new VehicleStore(),
      vehicleDemand: new BusDemand(0),
      headways: new Map(),
    };
    const jobs = buildJobs(loadConfig({ ...creds, ...env }), tdx, state, logger());
    const tdxPaths = () => urls.filter((u) => u !== TDX_AUTH_URL).map((u) => new URL(u).pathname);
    return { jobs: jobs.map((j) => j.job), state, tdxPaths };
  }

  it("polls the live map's buses and trains only while someone has it open", async () => {
    let now = 0;
    const demand = new BusDemand(60_000, () => now);
    const { jobs, state, tdxPaths } = setup({ BUS_CITIES: "", BIKE_CITIES: "", VEHICLE_CITIES: "Hsinchu" });
    state.vehicleDemand = demand;
    const run = (name: string) => jobs.find((j) => j.name === name)?.run();
    await run("bus-vehicles:Hsinchu");
    await run("tra-board");
    expect(tdxPaths()).toEqual([]);
    demand.touchFeed("Hsinchu");
    demand.touchFeed("TRA");
    await run("bus-vehicles:Hsinchu");
    await run("tra-board");
    expect(tdxPaths()).toEqual([
      "/api/basic/v2/Bus/RealTimeByFrequency/City/Hsinchu",
      "/api/basic/v3/Rail/TRA/TrainLiveBoard",
    ]);
    now = 61_000;
    await run("bus-vehicles:Hsinchu");
    expect(tdxPaths()).toHaveLength(2);
    expect(state.vehicles.hasBuses("Hsinchu")).toBe(false);
  });

  it("polls a city's free bus GPS file always, and TDX only while the map is open", async () => {
    // Taipei time now, as the file writes it.
    const dataTime = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 19).replace("T", " ");
    const row = {
      BusID: "EAL-0001",
      RouteID: "10471",
      GoBack: "1",
      Latitude: "25.04",
      Longitude: "121.51",
      DataTime: dataTime,
    };
    let down = false;
    vi.stubGlobal("fetch", async () =>
      down ? new Response("down", { status: 503 }) : new Response(gzipSync(JSON.stringify({ BusInfo: [row] }))),
    );
    const demand = new BusDemand(60_000);
    const { jobs, state, tdxPaths } = setup({ BUS_CITIES: "", BIKE_CITIES: "", VEHICLE_CITIES: "Taipei" });
    state.vehicleDemand = demand;
    const run = () => jobs.find((j) => j.name === "bus-vehicles:Taipei")?.run();
    await run();
    expect(state.vehicles.hasBuses("Taipei")).toBe(true);
    down = true;
    await run();
    expect(tdxPaths()).toEqual([]);
    expect(state.vehicles.hasBuses("Taipei")).toBe(false);
    demand.touchFeed("Taipei");
    await run();
    expect(tdxPaths()).toEqual(["/api/basic/v2/Bus/RealTimeByFrequency/City/Taipei"]);
    vi.unstubAllGlobals();
  });

  it("polls a TDX bus feed only while riders use it", async () => {
    let now = 0;
    const demand = new BusDemand(15 * 60_000, () => now);
    const { jobs, tdxPaths } = setup({ BUS_CITIES: "Hsinchu", BIKE_CITIES: "" }, demand);
    const eta = jobs.find((j) => j.name === "bus-eta:Hsinchu");
    await eta?.run();
    expect(tdxPaths()).toEqual([]);
    demand.touch("HSZ000101");
    await eta?.run();
    expect(tdxPaths()).toEqual(["/api/basic/v2/Bus/EstimatedTimeOfArrival/City/Hsinchu"]);
    now = 16 * 60_000;
    await eta?.run();
    expect(tdxPaths()).toHaveLength(1);
  });

  it("uses a city's free YouBike feed, and TDX when it fails", async () => {
    const { jobs, state, tdxPaths } = setup({ BUS_CITIES: "", BIKE_CITIES: "Taipei" });
    expect(jobs.map((j) => j.name)).toEqual(["bike-availability:Taipei", "tra-delay", "tra-board"]);
    const bike = jobs[0];
    vi.stubGlobal("fetch", async () =>
      Response.json([
        { sno: "500101001", sna: "YouBike2.0_A", latitude: 25, longitude: 121.5, available_rent_bikes: 3 },
      ]),
    );
    await bike?.run();
    expect(state.bikes.all().map((s) => [s.id, s.bikes])).toEqual([["TPE500101001", 3]]);
    expect(tdxPaths()).toEqual([]);
    vi.stubGlobal("fetch", async () => new Response("down", { status: 503 }));
    await bike?.run();
    expect(tdxPaths()).toEqual(["/api/basic/v2/Bike/Availability/City/Taipei"]);
    vi.unstubAllGlobals();
  });
});
