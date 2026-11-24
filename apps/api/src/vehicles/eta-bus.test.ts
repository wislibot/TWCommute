import { describe, expect, it } from "vitest";
import { type IngestBusTimes, placeFromTimes, timesBusVehicle } from "./eta-bus";
import { Line, type LngLat } from "./line";
import type { Shape } from "./shapes";

// 2 km due east along latitude 24.8, with stops every 500 m.
const east = 2000 / (111_320 * Math.cos((24.8 * Math.PI) / 180));
const line = new Line([[121, 24.8] as LngLat, [121 + east, 24.8] as LngLat]);
const shape: Shape = {
  routeId: "tw:HSZ000702_1",
  mode: "BUS",
  shortName: "7",
  line,
  stops: [0, 500, 1000, 1500, 2000].map((along, i) => {
    const [lon, lat] = line.at(along);
    return { stopId: `tw:HSZ${i}`, name: `Stop ${i}`, lat, lon, along };
  }),
};
const T = Date.UTC(2026, 10, 15, 7, 0, 0);
const bus = (polledAt: number, due: Record<number, number>): IngestBusTimes => ({
  plate: "FAD-358",
  subRouteUid: "HSZ000702",
  direction: 1,
  polledAt,
  stops: Object.entries(due).map(([k, s]) => ({ stopUid: `HSZ${k}`, at: T + s * 1000 })),
});
const along = (b: IngestBusTimes, s: number) => placeFromTimes(b, shape, T / 1000 + s);

describe("placing a bus from its predicted arrivals", () => {
  it("puts it between the two stops whose times bracket now", () => {
    // Due at Stop 2 at +0 s and Stop 3 at +100 s: halfway at +50 s.
    expect(along(bus(T, { 2: 0, 3: 100, 4: 200 }), 50)).toEqual({ along: 1250, waiting: false });
  });

  it("backs it off its next stop at the pace its times imply, but not behind the stop before", () => {
    const b = bus(T, { 2: 60, 3: 160 }); // 500 m in 100 s: 5 m/s
    expect(along(b, 0)?.along).toBeCloseTo(700, 0);
    expect(along(b, -200)?.along).toBe(500);
  });

  it("holds it at its last timed stop once past that time", () => {
    expect(along(bus(T, { 3: 0, 4: 60 }), 300)?.along).toBe(2000);
  });

  it("keeps a bus long overdue at the first stop after its terminal waiting at the terminal", () => {
    // Polled 5 min after it was due at Stop 1: the operator still says "due now", it has not left.
    expect(along(bus(T + 300_000, { 1: 0, 2: 100 }), 300)).toEqual({ along: 0, waiting: true });
    // 2.5 min late: standing at Stop 1.
    expect(along(bus(T + 150_000, { 1: 0, 2: 100 }), 150)).toEqual({ along: 500, waiting: true });
    // A minute late, or on time: on its way.
    expect(along(bus(T + 60_000, { 1: 0, 2: 100 }), 60)?.waiting).toBe(false);
    expect(along(bus(T, { 1: 10, 2: 110 }), 60)?.waiting).toBe(false);
    // Late for a stop further on: not at the terminal.
    expect(along(bus(T + 300_000, { 3: 0, 4: 100 }), 300)?.waiting).toBe(false);
  });

  it("makes a vehicle that moves for the next two minutes, or stands still while waiting", () => {
    const v = timesBusVehicle(bus(T, { 2: 0, 3: 100, 4: 200 }), shape, T + 50_000, "en", undefined);
    expect(v).toMatchObject({ id: "bus:FAD-358", fromTimes: true, live: true, name: "7", headsign: "Stop 4" });
    expect(v?.next).toEqual({ stopId: "tw:HSZ3", name: "Stop 3", at: T / 1000 + 100 });
    expect(v?.track.length).toBeGreaterThan(10);
    const w = timesBusVehicle(bus(T + 300_000, { 1: 0, 2: 100 }), shape, T + 300_000, "en", undefined);
    expect(w).toMatchObject({ waiting: true });
    expect(w?.track).toHaveLength(1);
    expect(w?.next).toEqual({ stopId: "tw:HSZ1", name: "Stop 1" });
  });

  it("leaves out a bus none of whose stops are on the shape", () => {
    expect(placeFromTimes({ ...bus(T, {}), stops: [{ stopUid: "TPE9", at: T }] }, shape, T / 1000)).toBeNull();
  });
});
