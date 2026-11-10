import { describe, expect, it } from "vitest";
import { BusDemand, feedOfStop } from "./demand";

describe("feedOfStop", () => {
  it("names the city, InterCity for 公路客運 stops, null for others", () => {
    expect(feedOfStop("TPE36407")).toBe("Taipei");
    expect(feedOfStop("1:HSZ000101")).toBe("Hsinchu");
    expect(feedOfStop("THB100903")).toBe("InterCity");
    expect(feedOfStop("TRA1000")).toBeNull();
  });
});

describe("BusDemand", () => {
  it("is active for idleMs after a rider asks, waking the feed once", () => {
    let now = 0;
    const woken: string[] = [];
    const demand = new BusDemand(60_000, () => now);
    demand.onWake((feed) => woken.push(feed));
    expect(demand.isActive("Taipei")).toBe(false);
    demand.touch("TPE1");
    demand.touch("TPE2");
    expect(demand.isActive("Taipei")).toBe(true);
    now = 60_000;
    expect(demand.isActive("Taipei")).toBe(false);
    demand.touch("TPE1");
    expect(woken).toEqual(["Taipei", "Taipei"]);
  });

  it("is always active with idleMs 0", () => {
    expect(new BusDemand(0).isActive("Taipei")).toBe(true);
  });
});
