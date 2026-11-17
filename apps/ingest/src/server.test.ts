import { describe, expect, it } from "vitest";
import { BikeStore } from "./bike/store";
import { BusDemand } from "./bus/demand";
import { BusEtaStore } from "./bus/eta-store";
import { emptyTraIndex } from "./gtfs/tra-index";
import type { State } from "./jobs";
import { HealthRegistry } from "./lib/health";
import { createServer } from "./server";
import { bikeAvailability, bikeStations, busEtas } from "./test-fixtures";
import { VehicleStore } from "./vehicles/store";

function setup(internalToken?: string) {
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
  state.bikes.setStations("Taipei", bikeStations.slice(0, 2));
  state.bikes.setAvailability("Taipei", bikeAvailability);
  state.busEta.replace("Taipei", busEtas);
  const health = new HealthRegistry();
  return { state, app: createServer({ state, health, publicBaseUrl: "http://ingest:8081", internalToken }) };
}

describe("ingest server", () => {
  it("serves GBFS feeds and 404s unknown ones", async () => {
    const { app } = setup();
    const res = await app.inject("/gbfs/youbike2/station_status.json");
    expect(res.statusCode).toBe(200);
    expect(res.json().data.stations).toHaveLength(2);
    expect((await app.inject("/gbfs/youbike2/free_bike_status.json")).statusCode).toBe(404);
    expect((await app.inject("/gbfs/moovo/gbfs.json")).statusCode).toBe(404);
  });

  it("returns 503 for TRA updates until the first poll", async () => {
    const { app, state } = setup();
    expect((await app.inject("/rt/tra-trip-updates.pb")).statusCode).toBe(503);
    state.traTripUpdates = new Uint8Array([1, 2, 3]);
    const res = await app.inject("/rt/tra-trip-updates.pb");
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toContain("application/x-protobuf");
  });

  it("answers bus ETA queries", async () => {
    const { app } = setup();
    const res = await app.inject({
      method: "POST",
      url: "/internal/bus-eta",
      payload: { queries: [{ stopUid: "TPE10001", routeUid: "TPE10307", direction: 0 }, { stopUid: "NOPE" }] },
    });
    expect(res.json().results[0].etaSeconds).toBe(420);
    expect(res.json().results[1]).toBeNull();
  });

  it("finds nearby bikes and validates bbox size", async () => {
    const { app } = setup();
    const near = await app.inject("/internal/bikes/nearby?lat=25.0261&lon=121.5436&radius=200");
    expect(near.json().stations[0].id).toBe("TPE500101001");
    const big = await app.inject("/internal/bikes?minLat=21&minLon=119&maxLat=26&maxLon=122");
    expect(big.statusCode).toBe(400);
  });

  it("protects internal routes when a token is configured", async () => {
    const { app } = setup("s3cret");
    expect((await app.inject("/internal/bus-eta/stop/TPE10001")).statusCode).toBe(401);
    const ok = await app.inject({ url: "/internal/bus-eta/stop/TPE10001", headers: { "x-internal-token": "s3cret" } });
    expect(ok.statusCode).toBe(200);
    // GBFS stays public for OTP.
    expect((await app.inject("/gbfs/youbike2/gbfs.json")).statusCode).toBe(200);
  });
});

describe("live vehicles", () => {
  it("wakes the polls of the cities a map shows, and says the first poll is pending", async () => {
    const state: State = {
      bikes: new BikeStore(),
      busEta: new BusEtaStore(),
      busDemand: new BusDemand(0),
      traIndex: emptyTraIndex(),
      traTripUpdates: null,
      vehicles: new VehicleStore(),
      vehicleDemand: new BusDemand(60_000),
      headways: new Map(),
    };
    const woken: string[] = [];
    state.vehicleDemand.onWake((f) => woken.push(f));
    const app = createServer({ state, health: new HealthRegistry(), publicBaseUrl: "", vehicleCities: ["Hsinchu"] });
    const res = await app.inject("/internal/vehicles?minLat=24.79&minLon=120.95&maxLat=24.82&maxLon=120.99");
    expect(res.json()).toEqual({ buses: [], busTimes: [], tra: [], traAt: null, pending: true });
    expect(woken).toEqual(["Hsinchu", "TRA"]);
    expect((await app.inject("/internal/vehicles?minLat=20&minLon=118&maxLat=26&maxLon=123")).statusCode).toBe(400);
  });

  it("keeps the bus-time poll of a city shown from bus times awake, and only for cities on the map", async () => {
    const state: State = {
      bikes: new BikeStore(),
      busEta: new BusEtaStore(),
      busDemand: new BusDemand(60_000),
      traIndex: emptyTraIndex(),
      traTripUpdates: null,
      vehicles: new VehicleStore(),
      vehicleDemand: new BusDemand(60_000),
      headways: new Map(),
    };
    state.vehicles.seedExtent("Hsinchu", { minLat: 24.75, minLon: 120.9, maxLat: 24.85, maxLon: 121.0 });
    state.vehicles.seedExtent("Taichung", { minLat: 24.0, minLon: 120.5, maxLat: 24.4, maxLon: 121.0 });
    const woken: string[] = [];
    state.busDemand.onWake((f) => woken.push(f));
    const app = createServer({
      state,
      health: new HealthRegistry(),
      publicBaseUrl: "",
      vehicleEtaCities: ["Hsinchu", "Taichung"],
    });
    const map = "/internal/vehicles?minLat=24.79&minLon=120.95&maxLat=24.82&maxLon=120.99";
    expect((await app.inject(map)).json()).toMatchObject({ busTimes: [], pending: true });
    expect(woken).toEqual(["Hsinchu"]);
    state.busEta.replace("Hsinchu", [
      {
        StopUID: "HSZ1",
        RouteUID: "HSZ0007",
        SubRouteUID: "HSZ000702",
        Direction: 1,
        PlateNumb: "FAD-358",
        EstimateTime: 60,
      },
    ]);
    const res = (await app.inject(map)).json();
    expect(res.pending).toBe(false);
    expect(res.busTimes).toMatchObject([{ plate: "FAD-358", subRouteUid: "HSZ000702" }]);
  });
});
