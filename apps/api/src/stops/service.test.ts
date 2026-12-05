import { describe, expect, it, vi } from "vitest";
import type { EtaQuery, EtaResult } from "../lib/ingest-client";
import type { OtpStopDeparturesData, OtpStoptime } from "../otp/types";
import { lineAround, nearbyStops, stationName, stopDepartures, stopsInBox } from "./service";

// 2026-10-12 00:00 +08:00, the service day OTP reports for Taipei.
const SERVICE_DAY = Date.parse("2026-10-12T00:00:00+08:00") / 1000;
const at = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 3600 + (m ?? 0) * 60;
};

function stoptime(route: string, dep: string, extra: Partial<OtpStoptime> = {}): OtpStoptime {
  return {
    scheduledDeparture: at(dep),
    realtimeDeparture: null,
    realtime: false,
    realtimeState: "SCHEDULED",
    serviceDay: SERVICE_DAY,
    headsign: null,
    trip: {
      gtfsId: `tw:${route}-${dep}`,
      directionId: null,
      route: { gtfsId: `tw:${route}`, shortName: route, mode: "BUS" },
    },
    ...extra,
  };
}

type Pattern = NonNullable<NonNullable<NonNullable<OtpStopDeparturesData["stop"]>["patterns"]>[number]>;

function board(stoptimes: OtpStoptime[], patterns: Pattern[] = []): OtpStopDeparturesData {
  return {
    stop: {
      gtfsId: "tw:TPE15209",
      name: "臺北車站(忠孝)",
      nameEn: "Taipei Main Station (Zhongxiao)",
      code: null,
      lat: 25.046,
      lon: 121.517,
      vehicleMode: "BUS",
      patterns,
      stoptimesWithoutPatterns: stoptimes,
    },
  };
}

const eta = (etaSeconds: number | null): EtaResult => ({
  stopUid: "TPE15209",
  routeUid: "TPE10307",
  direction: 0,
  etaSeconds,
  stopStatus: etaSeconds === null ? 1 : 0,
  isLastBus: false,
  asOf: "2026-10-12T09:00:00+08:00",
});

function deps(
  stoptimes: OtpStoptime[],
  busEta: (q: EtaQuery[]) => Promise<(EtaResult | null)[]>,
  patterns: Pattern[] = [],
) {
  return {
    otp: { query: vi.fn().mockResolvedValue(board(stoptimes, patterns)) },
    ingest: { busEta: vi.fn(busEta) },
    now: () => new Date("2026-10-12T09:00:00+08:00"),
  };
}

describe("stopDepartures", () => {
  it("gives a metro platform its station's exits, and a bus stop none", async () => {
    const d = deps([], async () => []);
    const bus = await stopDepartures("tw:TPE15209", d);
    expect(bus?.exits).toBeUndefined();
    // Buses at this pole drive off east; its twin across Zhongxiao Road would say 270.
    expect(bus?.stop.bearing).toBe(90);
    const metro = board([]);
    if (metro.stop)
      Object.assign(metro.stop, { gtfsId: "trtc:R02_UP", name: "象山-上行月臺(淡水信義線)", vehicleMode: "SUBWAY" });
    d.otp.query.mockResolvedValue(metro);
    const exits = (await stopDepartures("trtc:R02_UP", d))?.exits ?? [];
    expect(exits.map((e) => e.ref)).toEqual(["1", "2", "3"]);
    // TDX puts Xiangshan's exit 2 three kilometres away; the file has it where it is.
    for (const e of exits) expect(Math.hypot(e.lat - 25.033, e.lon - 121.57)).toBeLessThan(0.005);
  });

  it("asks once per route and direction, with the trip-leg key, and marks only the first departure live", async () => {
    const d = deps(
      [stoptime("TPE103070_0", "09:20"), stoptime("TPE103070_0", "09:05"), stoptime("TPE104710_1", "09:10")],
      async (qs) => qs.map((q) => (q.subRouteUid === "TPE103070" ? eta(240) : null)),
    );
    const out = await stopDepartures("tw:TPE15209", d);
    expect(d.ingest.busEta).toHaveBeenCalledTimes(1);
    expect(d.ingest.busEta.mock.calls[0]?.[0]).toEqual([
      { stopUid: "TPE15209", subRouteUid: "TPE103070", direction: 0 },
      { stopUid: "TPE15209", subRouteUid: "TPE104710", direction: 1 },
    ]);
    expect(out?.departures.map((x) => [x.routeId, x.realtime, x.live?.etaSeconds])).toEqual([
      ["tw:TPE103070_0", "live", 240],
      ["tw:TPE104710_1", "scheduled", undefined],
      ["tw:TPE103070_0", "scheduled", undefined],
    ]);
  });

  it("names a trip with no headsign after its last stop", async () => {
    const st = stoptime("5801", "09:10");
    const trip = st.trip as NonNullable<OtpStoptime["trip"]>;
    trip.stoptimes = [
      { scheduledDeparture: at("09:10"), stop: { gtfsId: "tw:TPE15209", name: "臺北車站(忠孝)", nameEn: null } },
      { scheduledDeparture: at("09:30"), stop: { gtfsId: "tw:TPE9", name: "圓山", nameEn: "Yuanshan" } },
    ];
    const res = await stopDepartures(
      "tw:TPE15209",
      deps([st], async (q) => q.map(() => null)),
    );
    expect(res?.departures[0]).toMatchObject({ headsign: "圓山", headsignEn: "Yuanshan" });
  });

  it("leaves out trains that end here: they arrive, nobody can board them", async () => {
    const ends = stoptime("TYMC_A_A-1_1", "09:10");
    (ends.trip as NonNullable<OtpStoptime["trip"]>).stoptimes = [
      { scheduledDeparture: at("08:50"), stop: { gtfsId: "tw:TYMC_A3", name: "新北產業園區站", nameEn: null } },
      { scheduledDeparture: at("09:10"), stop: { gtfsId: "tw:TPE15209", name: "台北車站", nameEn: null } },
    ];
    // A loop starts and ends at one stop: its start is still a departure.
    const loop = stoptime("TPE_LOOP", "09:15");
    (loop.trip as NonNullable<OtpStoptime["trip"]>).stoptimes = [
      { scheduledDeparture: at("09:15"), stop: { gtfsId: "tw:TPE15209", name: "台北車站", nameEn: null } },
      { scheduledDeparture: at("09:45"), stop: { gtfsId: "tw:TPE15209", name: "台北車站", nameEn: null } },
    ];
    const res = await stopDepartures(
      "tw:TPE15209",
      deps([ends, loop], async (q) => q.map(() => null)),
    );
    expect(res?.departures.map((x) => x.routeId)).toEqual(["tw:TPE_LOOP"]);
  });

  it("skips departures that already have realtime data and non-bus routes", async () => {
    const d = deps(
      [
        stoptime("TPE103070_0", "09:05", { realtime: true, realtimeDeparture: at("09:07") }),
        stoptime("TRA_123_0_1", "09:06", {
          trip: {
            gtfsId: "tw:t",
            directionId: "0",
            route: { gtfsId: "tw:TRA_123_0_1", shortName: null, mode: "RAIL" },
          },
        }),
      ],
      async (qs) => qs.map(() => eta(60)),
    );
    const out = await stopDepartures("tw:TPE15209", d);
    expect(d.ingest.busEta.mock.calls[0]?.[0] ?? []).toEqual([]);
    expect(out?.departures[0]).toMatchObject({ realtime: "scheduled", routeId: "tw:TRA_123_0_1" });
    expect(out?.departures[1]).toMatchObject({ realtime: "live", estimated: "2026-10-12T01:07:00.000Z" });
    expect(out?.departures[1]?.live).toBeUndefined();
  });

  it("splits large boards into batches of 50 and shows the timetable when ingest fails", async () => {
    const many = Array.from({ length: 60 }, (_, i) => stoptime(`TPE1${String(i).padStart(4, "0")}0_0`, "09:30"));
    const ok = deps(many, async (qs) => qs.map(() => eta(120)));
    const out = await stopDepartures("tw:TPE15209", ok);
    expect(ok.ingest.busEta.mock.calls.map((c) => c[0].length)).toEqual([50, 10]);
    expect(out?.departures.every((x) => x.live?.etaSeconds === 120)).toBe(true);

    const down = deps(many.slice(0, 2), async () => {
      throw new Error("ingest down");
    });
    const fallback = await stopDepartures("tw:TPE15209", down);
    expect(fallback?.departures.map((x) => x.realtime)).toEqual(["scheduled", "scheduled"]);
  });
});

describe("stopDepartures for routes that run on headways", () => {
  it("shows the live ETA of a bus route OTP lists no stop times for", async () => {
    const pattern = (gtfsId: string, shortName: string, directionId: number): Pattern => ({
      directionId,
      headsign: "板橋前站",
      route: { gtfsId, shortName, mode: "BUS" },
    });
    const d = deps(
      [stoptime("TPE103070_0", "09:05")],
      async (qs) =>
        qs.map((q) => (q.subRouteUid === "TPE157462" ? { ...eta(336), asOf: "2026-10-12T09:00:00+08:00" } : null)),
      // 307莒光 runs only on headways (frequencies.txt); 307 also has timetabled trips listed above.
      [
        pattern("tw:TPE103070_0", "307", 0),
        {
          ...pattern("tw:TPE157462_1", "307莒光往板橋前站", 1),
          stops: [
            { gtfsId: "tw:TPE1", name: "西門", nameEn: "Ximen" },
            { gtfsId: "tw:TPE15209", name: "臺北車站(忠孝)", nameEn: null },
            { gtfsId: "tw:TPE2", name: "板橋前站", nameEn: "Banqiao" },
          ],
        },
        pattern("tw:TPE99_0", "x", 0),
      ],
    );
    const out = await stopDepartures("tw:TPE15209", d);
    expect(d.ingest.busEta.mock.calls[0]?.[0]).toEqual([
      { stopUid: "TPE15209", subRouteUid: "TPE103070", direction: 0 },
      { stopUid: "TPE15209", subRouteUid: "TPE157462", direction: 1 },
      { stopUid: "TPE15209", subRouteUid: "TPE99", direction: 0 },
    ]);
    // The headway route appears with its live ETA; the route with timetabled trips keeps its row.
    expect(out?.departures.map((x) => [x.routeId, x.realtime, x.estimated ?? x.scheduled])).toEqual([
      ["tw:TPE103070_0", "scheduled", "2026-10-12T01:05:00.000Z"],
      ["tw:TPE157462_1", "live", "2026-10-12T01:05:36.000Z"],
    ]);
    expect(out?.departures[1]).toMatchObject({ routeShortName: "307莒光往板橋前站", headsign: "板橋前站" });
    // Its line comes from the route's stop order, spaced as a typical city bus.
    expect(out?.departures[1]?.line).toEqual({
      stops: [
        { name: "西門", nameEn: "Ximen", offsetSeconds: -90 },
        { name: "臺北車站(忠孝)", offsetSeconds: 0 },
        { name: "板橋前站", nameEn: "Banqiao", offsetSeconds: 90 },
      ],
      boardIndex: 1,
    });
  });
});

describe("stopDepartures with live predictions only", () => {
  const pattern = (gtfsId: string): Pattern => ({
    directionId: 0,
    headsign: null,
    route: { gtfsId, shortName: "x", mode: "BUS" },
  });

  it("shows a live prediction for a route whose next timetabled trip is outside the board", async () => {
    // Route 253 at Taipei Main Station: timetable 21:18, TDX bus in 5 minutes (real data).
    const d = deps([], async (qs) => qs.map(() => ({ ...eta(300), asOf: "2026-10-12T09:00:00+08:00" })), [
      pattern("tw:TPE10735_0"),
    ]);
    const out = await stopDepartures("tw:TPE15209", d);
    expect(out?.departures.map((x) => [x.routeId, x.realtime, x.estimated])).toEqual([
      ["tw:TPE10735_0", "live", "2026-10-12T01:05:00.000Z"],
    ]);
  });

  it("drops a headway route's ETA more than an hour away", async () => {
    const d = deps([], async (qs) => qs.map(() => ({ ...eta(4000), asOf: "2026-10-12T09:00:00+08:00" })), [
      pattern("tw:TPE20000_0"),
    ]);
    const out = await stopDepartures("tw:TPE15209", d);
    expect(d.ingest.busEta).toHaveBeenCalledTimes(1);
    expect(out?.departures).toEqual([]);
  });
});

describe("stop names", () => {
  it("adds the English name, unless OTP only repeats the Chinese one", async () => {
    const stop = (name: string, nameEn: string | null) => ({
      distance: 10,
      stop: { gtfsId: `tw:${name}`, name, nameEn, code: null, lat: 25, lon: 121.5, vehicleMode: "BUS" },
    });
    const otp = {
      query: vi.fn().mockResolvedValue({
        stopsByRadius: {
          edges: [
            { node: stop("市政府", "Taipei City Hall") },
            { node: stop("新站", "新站") },
            { node: { ...stop("新竹", "新竹"), stop: { ...stop("新竹", "新竹").stop, gtfsId: "tw:TRA_1210" } } },
          ],
        },
      }),
    };
    const out = await nearbyStops(25, 121.5, 500, { otp });
    expect(out.map((s) => [s.name, s.nameEn])).toEqual([
      ["市政府", "Taipei City Hall"],
      ["新站", undefined],
      // TRA stations have no English in the GTFS: it comes from TDX's station list.
      ["新竹", "Hsinchu"],
    ]);
    const board = await stopDepartures(
      "tw:TPE15209",
      deps([], async () => []),
    );
    expect(board?.stop.nameEn).toBe("Taipei Main Station (Zhongxiao)");
  });
});

describe("nearbyStops at a hub", () => {
  it("keeps a few stops per name and drops stops no route serves, so the metro behind a busy pole shows", async () => {
    const node = (id: string, name: string, distance: number, vehicleMode: string | null) => ({
      node: { distance, stop: { gtfsId: id, name, nameEn: null, code: null, lat: 25, lon: 121.5, vehicleMode } },
    });
    // Taipei Main Station from the TRA concourse: the national feed's empty metro platform, 26 bus
    // stops (one per route) at the same pole, then Taipei Metro's own platforms.
    // OTP's order is not by distance: the metro and the station come in out of order.
    const edges = [
      node("trtc:R10_UP", "台北車站-上行月臺(淡水信義線)", 190, "SUBWAY"),
      node("tw:573992", "第三月台", 25, null),
      ...Array.from({ length: 26 }, (_, i) => node(`tw:TPE${i}`, "臺北車站(忠孝)", 111, "BUS")),
      node("trtc:BL12_UP", "台北車站-上行月臺(板南線)", 190, "SUBWAY"),
      node("tw:TRA_1000", "臺北", 20, "RAIL"),
    ];
    const otp = { query: vi.fn().mockResolvedValue({ stopsByRadius: { edges } }) };
    const out = await nearbyStops(25.0478, 121.517, 400, { otp });
    expect(out.map((s) => s.id)).toEqual([
      "tw:TRA_1000",
      ...Array.from({ length: 6 }, (_, i) => `tw:TPE${i}`),
      "trtc:R10_UP",
      "trtc:BL12_UP",
    ]);
    expect(otp.query.mock.calls[0]?.[1]).toMatchObject({ first: 200 });
    // Taipei Metro's platforms come out as their station, so they group as one place in the app.
    expect(out.at(-1)?.name).toBe("台北車站");
    expect(stationName("士林-下行月臺(淡水信義線)")).toBe("士林");
    expect(stationName("臺北車站(忠孝)")).toBe("臺北車站(忠孝)");
  });
});

describe("stopsInBox", () => {
  const stop = (id: string, name: string, lat: number, lon: number, vehicleMode: string | null = "BUS") => ({
    gtfsId: id,
    name,
    nameEn: null,
    code: null,
    lat,
    lon,
    vehicleMode,
  });

  it("answers every pole in the box, nearest the middle first, a few records each", async () => {
    // Zhongxiao West Road by Taipei Main: one pole with a stop per route, the pole across the street
    // (same name), a pole a block away, a metro platform, and a platform no route serves.
    const otp = {
      query: vi.fn().mockResolvedValue({
        stopsByBbox: [
          stop("tw:FAR", "中山堂", 25.0432, 121.5101),
          ...Array.from({ length: 9 }, (_, i) => stop(`tw:N${i}`, "臺北車站(忠孝)", 25.04654, 121.51672)),
          null,
          stop("tw:573992", "第三月台", 25.0477, 121.517, null),
          ...Array.from({ length: 2 }, (_, i) => stop(`tw:S${i}`, "臺北車站(忠孝)", 25.04621, 121.51688)),
          stop("trtc:BL12_UP", "台北車站-上行月臺(板南線)", 25.04631, 121.517415, "SUBWAY"),
        ],
      }),
    };
    const box = { minLat: 25.04, minLon: 121.505, maxLat: 25.05, maxLon: 121.52 };
    const out = await stopsInBox(box, { lat: 25.0465, lon: 121.5168 }, { otp });
    expect(otp.query.mock.calls[0]?.[1]).toEqual(box);
    expect(out.map((s) => s.id)).toEqual([
      "tw:N0",
      "tw:N1",
      "tw:N2",
      "tw:N3",
      // The pole across the street has the same name; it keeps its own records.
      "tw:S0",
      "tw:S1",
      "trtc:BL12_UP",
      "tw:FAR",
    ]);
    expect(out.find((s) => s.id === "trtc:BL12_UP")).toMatchObject({ name: "台北車站", modes: ["SUBWAY"] });
    // The middle of a map is not where the rider stands: no distance to show.
    expect(out.every((s) => s.distanceMeters === undefined)).toBe(true);
  });

  it("gives a pole the same records whatever order OTP lists them in", async () => {
    const pole = ["tw:C", "tw:A", "tw:E", "tw:B", "tw:D"].map((id) => stop(id, "博愛路", 25.0401, 121.5112));
    const box = { minLat: 25.04, minLon: 121.505, maxLat: 25.05, maxLon: 121.52 };
    for (const answer of [pole, pole.toReversed()]) {
      const out = await stopsInBox(
        box,
        { lat: 25.045, lon: 121.51 },
        { otp: { query: async () => ({ stopsByBbox: answer }) as never } },
      );
      expect(out.map((s) => s.id)).toEqual(["tw:A", "tw:B", "tw:C", "tw:D"]);
    }
  });

  it("limits poles, not records: a busy pole near the middle never pushes out a pole at the edge", async () => {
    // 1,001 poles of three records each, going north from the middle.
    const many = Array.from({ length: 3003 }, (_, i) => {
      const pole = Math.floor(i / 3);
      return stop(`tw:${String(i).padStart(4, "0")}`, `站${pole}`, 25 + pole * 0.00002, 121.5);
    });
    const otp = { query: vi.fn().mockResolvedValue({ stopsByBbox: many.toReversed() }) };
    const out = await stopsInBox(
      { minLat: 25, minLon: 121.4, maxLat: 25.1, maxLon: 121.6 },
      { lat: 25, lon: 121.5 },
      { otp },
    );
    expect(new Set(out.map((s) => s.name)).size).toBe(1000);
    expect(out).toHaveLength(3000);
    expect(out.some((s) => s.name === "站1000")).toBe(false);
  });

  it("answers no more than a map can use, keeping the stops nearest the middle", async () => {
    const many = Array.from({ length: 2000 }, (_, i) => stop(`tw:${i}`, `站${i}`, 25 + i * 0.00001, 121.5));
    const otp = { query: vi.fn().mockResolvedValue({ stopsByBbox: many.toReversed() }) };
    const out = await stopsInBox(
      { minLat: 25, minLon: 121.4, maxLat: 25.1, maxLon: 121.6 },
      { lat: 25, lon: 121.5 },
      { otp },
    );
    expect(out).toHaveLength(1000);
    expect(out[0]?.id).toBe("tw:0");
    expect(out.at(-1)?.id).toBe("tw:999");
  });
});

describe("lineAround", () => {
  const st = (id: string, name: string, at: number) => ({
    scheduledDeparture: at,
    stop: { gtfsId: id, name, nameEn: null },
  });
  const trip = [st("a", "A", 100), st("b", "B", 160), st("c", "C", 220), st("d", "D", 300), st("b", "B", 400)];

  it("keeps the stops before the boarding stop and fills the rest after it, with offsets from it", () => {
    expect(lineAround(trip, "c", 220)).toEqual({
      stops: [
        { name: "A", offsetSeconds: -120 },
        { name: "B", offsetSeconds: -60 },
        { name: "C", offsetSeconds: 0 },
        { name: "D", offsetSeconds: 80 },
        { name: "B", offsetSeconds: 180 },
      ],
      boardIndex: 2,
    });
    expect(lineAround(trip, "a", 100)?.stops.map((s) => s.name)).toEqual(["A", "B", "C", "D", "B"]);
  });

  it("picks the visit at this departure's time on a loop, and nothing when the stop is not on the trip", () => {
    expect(lineAround(trip, "b", 400)?.boardIndex).toBe(4);
    expect(lineAround(trip, "z", 220)).toBeUndefined();
  });
});
