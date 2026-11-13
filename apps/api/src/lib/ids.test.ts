import { describe, expect, it } from "vitest";
import { routeLabel, routeNameEn, traStationEn, traTrain } from "./ids";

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

  it("leaves other routes as they are", () => {
    expect(routeLabel("tw:TPE104710_0", "307", "板橋")).toEqual({ shortName: "307", headsign: "板橋" });
    expect(routeLabel("tw:TPE1", null, null)).toEqual({});
  });
});

describe("TRA station names", () => {
  it("gives the English name the GTFS lacks", () => {
    expect(traStationEn("tw:TRA_1210")).toBe("Hsinchu");
    expect(traStationEn("tw:TRA_0900")).toBe("Keelung");
    expect(traStationEn("tw:TRA_9999")).toBeUndefined();
    expect(traStationEn("tw:HSZ291311")).toBeUndefined();
    expect(traStationEn(undefined)).toBeUndefined();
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
