import { describe, expect, it } from "vitest";
import { lineCode, lineColor, routeLabel, routeNameEn, stationEn, traTrain } from "./ids";

describe("TRA trains", () => {
  it("reads the train number and class from TDX route ids", () => {
    expect(traTrain("tw:TRA_2551_1_1131")).toEqual({ trainNo: "2551", type: "1131", trainClass: "local" });
    expect(traTrain("tw:TRA_172_0_1107")).toEqual({ trainNo: "172", type: "1107", trainClass: "puyuma" });
    expect(traTrain("tw:TRA_9_0_1199")).toEqual({ trainNo: "9", type: "1199" });
    expect(traTrain("tw:TPE104710_0")).toBeUndefined();
  });

  it("labels a train by number and class, heading for the far end", () => {
    expect(routeLabel("tw:TRA_2551_1_1131", "新竹-彰化", null)).toEqual({
      shortName: "2551",
      trainClass: "local",
      headsign: "彰化",
      headsignEn: "Changhua",
    });
    expect(routeLabel("tw:TRA_1_0_1107", "台東-台北", null)).toMatchObject({ headsign: "台北", headsignEn: "Taipei" });
    expect(routeLabel("tw:TRA_2551_1_1131", "新竹-彰化", "彰化站")).toEqual({
      shortName: "2551",
      trainClass: "local",
      headsign: "彰化站",
    });
  });

  it("names the Airport MRT as its signs do, not after its ends", () => {
    expect(routeLabel("tw:TYMC_A_A-2_0", "台北車站 - 機場第二航廈站", "機場第二航廈站")).toEqual({
      shortName: "機場捷運",
      shortNameEn: "Airport MRT",
      headsign: "機場第二航廈站",
    });
  });

  it("leaves other routes as they are", () => {
    expect(routeLabel("tw:TPE104710_0", "307", "板橋")).toEqual({ shortName: "307", headsign: "板橋" });
    expect(routeLabel("tw:TPE1", null, null)).toEqual({});
  });
});

describe("TRA station names", () => {
  it("gives the English name the GTFS lacks", () => {
    expect(stationEn("tw:TRA_1210")).toBe("Hsinchu");
    expect(stationEn("tw:TRA_0900")).toBe("Keelung");
    expect(stationEn("tw:TRA_9999")).toBeUndefined();
    expect(stationEn("tw:HSZ291311")).toBeUndefined();
    expect(stationEn(undefined)).toBeUndefined();
    // Taipei Metro's GTFS has no English station names: its platforms and stations both get one.
    expect(stationEn("trtc:BR13_DN")).toBe("Songshan Airport");
    expect(stationEn("trtc:007")).toBe("Songshan Airport");
    expect(stationEn("trtc:R10_UP")).toBe("Taipei Main Station");
    expect(stationEn("trtc:BR01_UP")).toBe("Taipei Zoo");
    expect(routeLabel("trtc:Brown", "文湖線", "動物園站")).toMatchObject({
      shortNameEn: "Wenhu Line",
      headsignEn: "Taipei Zoo",
    });
    expect(routeLabel("trtc:Red", "淡水信義線", "台北101/世貿站").headsignEn).toBe("Taipei 101/World Trade Center");
  });
});

describe("route names in English", () => {
  const en = (shortName: string) => routeNameEn({ shortName });
  it("translates the words Hsinchu's routes are made of", () => {
    expect(en("藍15區")).toBe("Blue 15S");
    expect(en("藍線")).toBe("Blue Line");
    expect(en("藍線1區A")).toBe("Blue Line 1SA");
    expect(en("快捷1號")).toBe("Express 1");
    expect(en("快捷8號支")).toBe("Express 8 Branch");
    expect(en("61支線A")).toBe("61 Branch A");
    expect(en("68路B")).toBe("68B");
    expect(en("世博5號")).toBe("Expo 5");
    expect(en("先導公車A")).toBe("Pilot Bus A");
    expect(en("105副")).toBe("105V");
  });

  it("leaves names with places in them, and names with no Chinese, alone", () => {
    expect(en("湖口幸福1號線")).toBeUndefined();
    expect(en("紅毛港大港巡禮")).toBeUndefined();
    expect(en("182")).toBeUndefined();
  });

  it("prefers TDX's translation, and never names a TRA train", () => {
    expect(routeNameEn({ shortName: "南港-左營", longName: "南港-左營", longNameEn: "Nangang-Zuoying" })).toBe(
      "Nangang-Zuoying",
    );
    expect(routeNameEn({ shortName: "藍15區", longName: "藍15區", longNameEn: "藍15區" })).toBe("Blue 15S");
    expect(routeLabel("tw:TRA_2551_1_1131", "藍1", null).shortNameEn).toBeUndefined();
  });
});

describe("lineColor", () => {
  it("keeps a route's own colour and fills in the metro lines the GTFS leaves grey", () => {
    expect(lineColor("tw:TPE1", "0F7B3F")).toBe("#0F7B3F");
    expect(lineColor("trtc:Blue", null)).toBe("#0070BD");
    expect(lineColor("trtc:Red", "")).toBe("#E3002C");
    expect(lineColor("tw:TYMC_A_A-1_0", null)).toBe("#8246AF");
    expect(lineColor("tw:NTMC_Y_Y-1_0", null)).toBe("#FFDB00");
    expect(lineCode("tw:NTMC_Y_Y-1_0")).toBe("Y");
    expect(lineColor("tw:NTDLRT_V_V-1_0", null)).toBe("#E34234");
    expect(lineColor("tw:X", null, "環狀線")).toBe("#FFDB00");
    expect(lineColor("tw:TPE2", null)).toBeUndefined();
  });
});
