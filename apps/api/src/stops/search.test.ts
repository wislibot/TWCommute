import { describe, expect, it, vi } from "vitest";
import { normalizeName, StopIndex, searchStops } from "./search";

const stop = (gtfsId: string, zh: string, vehicleMode: string, en = zh, parent?: string) => ({
  gtfsId,
  zh,
  en,
  lat: 25.04,
  lon: 121.51,
  vehicleMode,
  parentStation: parent ? { gtfsId: parent } : null,
});

function index(data: object) {
  const query = vi.fn().mockResolvedValue(data);
  return { query, index: new StopIndex({ query }) };
}

describe("searchStops", () => {
  it("ranks stations first, drops child platforms and collapses same-name stops", async () => {
    const { index: idx } = index({
      stations: [stop("trtc:BL12", "台北車站", "SUBWAY", "Taipei Main Station")],
      stops: [
        stop("trtc:BL12-1", "台北車站", "SUBWAY", "Taipei Main Station", "trtc:BL12"),
        stop("tw:TPE1", "台北車站(忠孝)", "BUS"),
        stop("tw:TPE2", "台北車站(忠孝)", "BUS"),
        stop("tw:TPE3", "捷運台北車站", "BUS"),
      ],
    });
    const results = await searchStops("臺北車站", "zh-TW", { index: idx });
    expect(results.map((r) => [r.id, r.kind])).toEqual([
      ["trtc:BL12", "station"],
      ["tw:TPE1", "stop"],
      ["tw:TPE3", "stop"],
    ]);
  });

  it("keeps a train station apart from the bus stop of the same name, and puts it first", async () => {
    const { index: idx } = index({
      stations: [],
      stops: [stop("tw:THB126822", "內灣", "BUS", "Neiwan"), stop("tw:TRA_1208", "內灣", "RAIL", "Neiwan")],
    });
    expect((await searchStops("Neiwan", "en", { index: idx })).map((r) => r.id)).toEqual([
      "tw:TRA_1208",
      "tw:THB126822",
    ]);
  });

  it("finds a rail station by its bare name when the query ends in Station or 車站, above stops named with it", async () => {
    const { index: idx } = index({
      stations: [],
      stops: [
        stop("tw:HSQ311412", "新竹站", "BUS", "Hsinchu Station"),
        stop("tw:HSQ294955", "新竹高鐵站", "BUS", "THSR Hsinchu Station"),
        stop("tw:HSZ298898", "新竹車站", "BUS", "Train Station"),
        // TRA and HSR name their stations bare, in Chinese alike: 新竹 is both, a town apart.
        { ...stop("tw:THSR_1030", "新竹", "RAIL"), lat: 24.8084, lon: 121.0403 },
        { ...stop("tw:TRA_1210", "新竹", "RAIL"), lat: 24.8016, lon: 120.9716 },
      ],
    });
    const zhubei = { lat: 24.8392, lon: 121.0095 };
    const ids = async (q: string, locale: "en" | "zh-TW") =>
      (await searchStops(q, locale, { index: idx }, zhubei)).map((r) => r.id);
    expect(await ids("Hsinchu Station", "en")).toEqual(["tw:TRA_1210", "tw:HSQ311412", "tw:HSQ294955"]);
    expect(await ids("Hsinchu HSR Station", "en")).toEqual(["tw:THSR_1030"]);
    // 車站 is the train station, even from Zhubei, where the HSR is nearer.
    expect(await ids("新竹車站", "zh-TW")).toEqual(["tw:TRA_1210", "tw:HSZ298898"]);
    // Both 新竹 are listed: same name, but they do not collapse into one.
    expect(await ids("新竹", "zh-TW")).toEqual([
      "tw:THSR_1030",
      "tw:TRA_1210",
      "tw:HSQ311412",
      "tw:HSZ298898",
      "tw:HSQ294955",
    ]);
    // "Station" alone names no station: only the stops with the word.
    expect(await ids("Station", "en")).toEqual(["tw:HSZ298898", "tw:HSQ311412", "tw:HSQ294955"]);
  });

  it("finds Chinese and English names in any language, ignoring spaces and hyphens", async () => {
    const { query, index: idx } = index({
      stations: [],
      stops: [stop("tw:HSZ291242", "清華大學", "BUS", "National Tsing-Hua University")],
    });
    expect((await searchStops("Tsing Hua", "en", { index: idx })).map((r) => r.name)).toEqual([
      "National Tsing-Hua University",
    ]);
    expect((await searchStops("清華", "en", { index: idx })).map((r) => r.name)).toEqual([
      "National Tsing-Hua University",
    ]);
    expect((await searchStops("tsinghua", "ja", { index: idx })).map((r) => r.name)).toEqual(["清華大學"]);
    // The index is loaded once.
    expect(query).toHaveBeenCalledTimes(1);
  });

  it("matches Latin text from the start of a word, and collapses names that differ in spacing", async () => {
    const { index: idx } = index({
      stations: [],
      stops: [
        stop("tw:HSZ1", "清大南大校區", "BUS", "NTHU Nanda Campus"),
        stop("tw:HSZ2", "明新科大", "BUS", "Min Th University"),
        stop("tw:HSZ3", "清華大學", "BUS", "National Tsing Hua University"),
        stop("tw:HSZ4", "清華大學", "BUS", "National Tsing Hua  University"),
      ],
    });
    expect((await searchStops("NTHU", "en", { index: idx })).map((r) => r.id)).toEqual(["tw:HSZ1"]);
    expect((await searchStops("hua univ", "en", { index: idx })).map((r) => r.id)).toEqual(["tw:HSZ3"]);
    // Chinese has no word breaks: anywhere in the name.
    expect((await searchStops("南大", "en", { index: idx })).map((r) => r.id)).toEqual(["tw:HSZ1"]);
  });

  it("retries a failed index load", async () => {
    const query = vi.fn().mockRejectedValueOnce(new Error("down")).mockResolvedValue({ stations: [], stops: [] });
    const idx = new StopIndex({ query });
    await expect(searchStops("新竹", "zh-TW", { index: idx })).rejects.toThrow("down");
    expect(await searchStops("新竹", "zh-TW", { index: idx })).toEqual([]);
  });

  it("normalizes names", () => {
    expect(normalizeName("Ｔsing-Hua Univ.")).toBe("tsinghuauniv");
    expect(normalizeName("臺北 車站")).toBe("台北車站");
  });
});

describe("places from OpenStreetMap", () => {
  const stops = {
    stations: [],
    stops: [{ ...stop("tw:HSZ291686", "巨城購物", "BUS"), lat: 24.8092, lon: 120.9757 }],
  };
  const places = vi.fn().mockResolvedValue([
    ["osm:w1", "巨城購物中心", "Big City", 24.8096, 120.9753, null],
    ["osm:n2", "星巴克 竹北門市", null, 24.8296, 121.0123, null],
    ["osm:n3", "星巴克 新竹巨城門市", null, 24.8097, 120.9754, null],
    ["osm:w4", "國立清華大學", "National Tsing Hua University", 24.7917, 120.9924, "清大;國立清華大學"],
    ["osm:n5", "國立清華大學", "National Tsing Hua University", 24.7918, 120.9925, null],
    ["osm:w6", "新竹市政府", "Hsinchu City Government", 24.8065, 120.9693, null],
    // One school listed twice with points that round apart (the app keys its list by id).
    ["osm:w7", "西門國小", "Ximen Elementary School", 24.99535, 121.30504, null],
    ["osm:w7", "西門國小", "Ximen Elementary School", 24.9951, 121.30436, null],
  ]);
  const idx = new StopIndex({ query: vi.fn().mockResolvedValue(stops) }, Date.now, places);
  const bigCity = { lat: 24.8094, lon: 120.9755 };

  it("finds places beside stops, by name, English name and other names", async () => {
    expect((await searchStops("巨城", "zh-TW", { index: idx })).map((r) => [r.id, r.kind])).toEqual([
      ["tw:HSZ291686", "stop"],
      ["osm:w1", "place"],
      ["osm:n3", "place"], // 星巴克 新竹巨城門市
    ]);
    expect((await searchStops("big city", "en", { index: idx })).map((r) => r.name)).toEqual(["Big City"]);
    // The point and the campus outline of one university are one result.
    expect((await searchStops("清大", "zh-TW", { index: idx })).map((r) => r.id)).toEqual(["osm:w4"]);
    expect(places).toHaveBeenCalledTimes(1);
  });

  it("returns an OSM object listed twice only once", async () => {
    expect((await searchStops("Ximen Elementary", "en", { index: idx })).map((r) => r.id)).toEqual(["osm:w7"]);
  });

  it("finds a city government by its city hall", async () => {
    expect((await searchStops("Hsinchu City Hall", "en", { index: idx })).map((r) => r.id)).toEqual(["osm:w6"]);
  });

  it("puts the nearest of a chain's shops first", async () => {
    expect((await searchStops("星巴克", "zh-TW", { index: idx }, bigCity)).map((r) => r.id)).toEqual([
      "osm:n3",
      "osm:n2",
    ]);
  });

  it("still finds stops when the places cannot be read", async () => {
    const broken = new StopIndex({ query: vi.fn().mockResolvedValue(stops) }, Date.now, () =>
      Promise.reject(new Error("no file")),
    );
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect((await searchStops("巨城", "zh-TW", { index: broken })).map((r) => r.id)).toEqual(["tw:HSZ291686"]);
  });
});
