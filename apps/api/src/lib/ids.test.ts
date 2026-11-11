import { describe, expect, it } from "vitest";
import { routeLabel, traTrain } from "./ids";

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
    });
    expect(routeLabel("tw:TRA_2551_1_1131", "新竹-彰化", "彰化站")).toMatchObject({ headsign: "彰化站" });
  });

  it("leaves other routes as they are", () => {
    expect(routeLabel("tw:TPE104710_0", "307", "板橋")).toEqual({ shortName: "307", headsign: "板橋" });
    expect(routeLabel("tw:TPE1", null, null)).toEqual({});
  });
});
