import { describe, expect, it } from "vitest";
import { rideKind, vehicleKind } from "./modes";

describe("rideKind", () => {
  it("tells HSR from TRA by id, and puts metro and light rail together", () => {
    expect(rideKind("RAIL", "tw:THSR_0842_1")).toBe("hsr");
    expect(rideKind("RAIL", "tw:THSR_1000")).toBe("hsr");
    expect(rideKind("RAIL", "tw:TRA_139_1_110G")).toBe("tra");
    expect(rideKind("SUBWAY", "trtc:Red")).toBe("mrt");
    expect(rideKind("TRAM", "tw:NTDLRT_V_V-1_0")).toBe("mrt");
    expect(rideKind("COACH")).toBe("bus");
    expect(rideKind("WALK")).toBeNull();
  });
});

describe("vehicleKind", () => {
  it("gives metro, TRA and HSR each their own picture", () => {
    expect(vehicleKind("SUBWAY", "trtc:Brown")).toBe("metro");
    expect(vehicleKind("TRAM", "tw:NTMC_Y_Y-1_0")).toBe("metro");
    expect(vehicleKind("RAIL", "tw:TRA_1210")).toBe("train");
    expect(vehicleKind("RAIL", "tw:THSR_0148_1")).toBe("hsr");
    expect(vehicleKind("BUS")).toBe("bus");
    expect(vehicleKind("FERRY")).toBe("train");
  });
});
