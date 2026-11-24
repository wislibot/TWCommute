import { describe, expect, it } from "vitest";
import { busProgress, busTrack, DEFAULT_PACE } from "./bus";
import { Line, type LngLat, meters } from "./line";
import { boardRange, parseDay, type RailTrip, railProgress, timetableProgress } from "./rail";
import { busVehicle, railVehicle } from "./service";
import type { Shape } from "./shapes";

// An L: 1 km east along latitude 24.8, then 1 km north.
const east = 1000 / (111_320 * Math.cos((24.8 * Math.PI) / 180));
const north = 1000 / 110_574;
const L: LngLat[] = [
  [121, 24.8],
  [121 + east, 24.8],
  [121 + east, 24.8 + north],
];
const line = new Line(L);
/** The value, or a failed test. */
function must<T>(x: T | null | undefined): T {
  if (x == null) throw new Error("missing");
  return x;
}
const point = (k: readonly number[] | undefined): LngLat => [must(k?.[0]), must(k?.[1])];
const [A, B, C] = [must(L[0]), must(L[1]), must(L[2])];
const at = (along: number) => line.at(along);
const fix = (along: number, s: number, speed?: number) => {
  const [lon, lat] = at(along);
  return { lon, lat, time: Date.UTC(2026, 10, 14, 10, 0, s), ...(speed !== undefined ? { speed } : {}) };
};

describe("Line", () => {
  it("measures, places and projects along the line", () => {
    expect(line.length).toBeGreaterThan(1990);
    expect(line.length).toBeLessThan(2010);
    expect(meters(at(1500), [121 + east, 24.8 + north / 2])).toBeLessThan(5);
    const p = line.project([121 + east / 2, 24.8001]);
    expect(p.along).toBeCloseTo(500, -1);
    expect(p.off).toBeCloseTo(11, 0);
    expect(line.bearingAt(500)).toBeCloseTo(90, 0);
    expect(line.bearingAt(1500)).toBeCloseTo(0, 0);
  });

  it("times each corner on a track, so it follows the street", () => {
    const track = line.track([
      [0, 900],
      [20, 1100],
    ]);
    expect(track).toHaveLength(3);
    expect(track[1]?.[2]).toBeCloseTo((10 * (must(line.cum[1]) - 900)) / 100, 1);
    expect(meters(point(track[1]), B)).toBeLessThan(1);
  });

  it("places a loop's stops in order, not on the way home past them", () => {
    // Out 1 km east and back on the same street, as Hsinchu's Blue Line 1 does from the station.
    const loop = new Line([
      [121, 24.8],
      [121 + east / 2, 24.8],
      [121, 24.80001],
    ]);
    // The outbound stops stand nearer the home-bound lane, the trap for nearest-from-last-stop.
    const stops: LngLat[] = [
      [121, 24.8],
      [121 + east / 10, 24.800008],
      [121 + east / 4, 24.800008],
      [121 + east / 2, 24.8],
      [121 + east / 4, 24.80001],
      [121, 24.80001],
    ];
    const along = loop.placeStops(stops);
    expect(along.map((a) => Math.round(a / 50) * 50)).toEqual([0, 100, 250, 500, 750, 1000]);
  });
});

describe("bus positions", () => {
  it("moves a bus on along its route at the blend of its GPS speed and its pace", () => {
    const fixes = [fix(100, 0), fix(400, 30, 12)];
    const p = busProgress(line, fixes, DEFAULT_PACE);
    expect(p?.along).toBeCloseTo(400, -1);
    // Pace 10 m/s over 30 s, GPS 12 m/s.
    expect(p?.pace).toBeCloseTo(11, 0);
    const track = busTrack(line, must(p), DEFAULT_PACE);
    // 60 s ahead at 11 m/s, round the corner.
    expect(track.length).toBe(3);
    expect(track.at(-1)?.[2]).toBeCloseTo(must(p).time + 60, 0);
    expect(meters(point(track.at(-1)), at(400 + 660))).toBeLessThan(15);
  });

  it("does not put a bus on a route it is far from, nor show one going back to the depot", () => {
    const shape: Shape = { routeId: "tw:HSZ016002_1", mode: "BUS", shortName: "16", line, stops: [] };
    const away = { lat: 24.8 + 0.01, lon: 121.002, time: Date.UTC(2026, 10, 14, 10), speed: 5 };
    expect(busProgress(line, [away], DEFAULT_PACE)).toBeNull();
    expect(busVehicle({ plate: "X", subRouteUid: "HSZ016002", direction: 1, fixes: [away] }, [shape], "en")).toBeNull();
    // Near its route but off it (a detour): shown where it is, standing.
    const near = { lat: 24.8 + 0.001, lon: 121.002, time: Date.UTC(2026, 10, 14, 10), speed: 5 };
    const v = busVehicle({ plate: "X", subRouteUid: "HSZ016002", direction: 1, fixes: [near] }, [shape], "en");
    expect(v?.track).toEqual([[near.lon, near.lat, Date.UTC(2026, 10, 14, 10) / 1000]]);
  });

  it("tries the way back for a bus that reports the wrong direction", () => {
    const wrong: Shape = {
      routeId: "tw:R_0",
      mode: "BUS",
      line: new Line([
        [122, 25],
        [122.01, 25],
      ]),
      stops: [],
    };
    const right: Shape = { routeId: "tw:R_1", mode: "BUS", shortName: "16", line, stops: [] };
    const v = busVehicle({ plate: "X", subRouteUid: "R", direction: 0, fixes: [fix(300, 0, 8)] }, [wrong, right], "en");
    expect(v?.routeId).toBe("tw:R_1");
    expect(v?.name).toBe("16");
  });
});

const trip: RailTrip = {
  tripId: "tw:TRA_139_1_110G_20261114_162500",
  routeId: "tw:TRA_139_1_110G",
  pattern: "p",
  serviceDay: 0,
  stopIds: ["tw:TRA_1000", "tw:TRA_1210", "tw:TRA_3300"],
  stops: [A, B, C],
  // Leaves stop 0 at 100 s, at stop 1 from 200 to 260 s, at stop 2 at 360 s.
  arr: [100, 200, 360],
  dep: [100, 260, 360],
};

describe("train positions", () => {
  it("runs the timetable, moved by the delay", () => {
    expect(timetableProgress(trip, 50)).toBe(0);
    expect(timetableProgress(trip, 150)).toBeCloseTo(0.5);
    expect(timetableProgress(trip, 230)).toBe(1);
    expect(timetableProgress(trip, 310)).toBeCloseTo(1.5);
    expect(timetableProgress(trip, 999)).toBe(2);
    expect(timetableProgress(trip, 250, 100)).toBeCloseTo(0.5);
  });

  it("holds a train where the live board last saw it", () => {
    const row = { TrainNo: "139", StationID: "1210", TrainStationStatus: 1, DelayTime: 0 };
    // At stop 1 by the board, though the timetable has it gone.
    expect(railProgress(trip, 310, 0, boardRange(trip, row, 30))).toBe(1);
    // A stale board no longer holds it back.
    expect(railProgress(trip, 310, 0, boardRange(trip, row, 300))).toBeCloseTo(1.5);
    // Not behind where it was seen: the board says it left stop 1.
    expect(railProgress(trip, 150, 0, boardRange(trip, { ...row, TrainStationStatus: 2 }, 30))).toBe(1);
    expect(boardRange(trip, { ...row, StationID: "9999" }, 30)).toBeNull();
  });

  it("dates a day's trips from Taipei midnight", () => {
    const trips = parseDay(
      {
        routes: [
          {
            gtfsId: "tw:TRA_139_1_110G",
            shortName: "七堵-潮州",
            longName: null,
            color: null,
            textColor: null,
            patterns: [
              {
                code: "p",
                headsign: null,
                stops: [
                  { gtfsId: "a", lat: 25, lon: 121 },
                  { gtfsId: "b", lat: 25.1, lon: 121 },
                ],
                tripsForDate: [
                  {
                    gtfsId: "t",
                    tripHeadsign: null,
                    stoptimes: [
                      { scheduledArrival: 60, scheduledDeparture: 60 },
                      { scheduledArrival: 600, scheduledDeparture: 600 },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
      "2026-11-14",
    );
    expect(trips[0]?.serviceDay).toBe(Date.parse("2026-11-13T16:00:00Z") / 1000);
  });

  it("labels a live train with its number, class, delay and next stop", () => {
    const shape: Shape = {
      routeId: trip.routeId,
      mode: "RAIL",
      line,
      stops: trip.stopIds.map((stopId, i) => ({
        stopId,
        name: must(["臺北", "新竹", "潮州"][i]),
        lat: 0,
        lon: 0,
        along: i * 1000,
      })),
    };
    const row = { TrainNo: "139", StationID: "1000", TrainStationStatus: 2, DelayTime: 2 };
    const v = railVehicle({ ...trip, shortName: "七堵-潮州" }, shape, 250, { row, ageS: 20 }, "en");
    expect(v).toMatchObject({
      name: "139",
      trainClass: "tc3000",
      live: true,
      delaySeconds: 120,
      next: { stopId: "tw:TRA_1210", name: "Hsinchu", at: 320 },
    });
    // 2 min late: 30% of the way to stop 1 at 250 s (timetable 130 s), there at 320 s.
    expect(meters(point(v?.track[0]), at(300))).toBeLessThan(5);
  });

  it("runs a metro train on its timetable, as the metro, labelled with its line's code and colour", () => {
    const metro: RailTrip = { ...trip, routeId: "trtc:Red", mode: "SUBWAY", shortName: "淡水信義線", color: "#E3002C" };
    const shape: Shape = {
      routeId: metro.routeId,
      mode: "SUBWAY",
      line,
      stops: metro.stopIds.map((stopId, i) => ({
        stopId,
        name: must(["淡水", "士林", "象山"][i]),
        lat: 0,
        lon: 0,
        along: i * 1000,
      })),
    };
    const v = railVehicle(metro, shape, 250, { ageS: Number.POSITIVE_INFINITY }, "zh-TW");
    expect(v).toMatchObject({ mode: "SUBWAY", name: "R", color: "#E3002C", live: false });
  });
});
