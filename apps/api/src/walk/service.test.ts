import { describe, expect, it } from "vitest";
import { walkRoute } from "./service";

const otpLeg = {
  distance: 460,
  duration: 379,
  legGeometry: { points: "abc" },
  steps: [
    { distance: 19, lat: 24.8, lon: 120.9, relativeDirection: "DEPART", streetName: "中正路67巷", bogusName: false },
    { distance: 212, lat: 24.81, lon: 120.91, relativeDirection: "LEFT", streetName: "Datong Road", bogusName: false },
    { distance: 10, lat: 24.82, lon: 120.92, relativeDirection: "RIGHT", streetName: "service road", bogusName: true },
    { distance: 5, lat: 24.83, lon: 120.93, relativeDirection: "SOMETHING_NEW", streetName: null, bogusName: null },
  ],
};

describe("walk route", () => {
  it("asks OTP for a walk only, in the rider's language, and keeps each turn", async () => {
    let sent: Record<string, unknown> = {};
    const otp = {
      query: async <T>(query: string, vars: Record<string, unknown>) => {
        expect(query).toContain("directOnly: true, direct: [WALK]");
        sent = vars;
        return { planConnection: { edges: [{ node: { legs: [otpLeg] } }] } } as T;
      },
    };
    const route = await walkRoute({ lat: 24.8, lon: 120.9 }, { lat: 24.83, lon: 120.93 }, "zh-TW", { otp });
    expect(sent.locale).toBe("zh_TW");
    expect(route).toMatchObject({ distance: 460, duration: 379, points: "abc" });
    expect(route?.steps.map((s) => [s.turn, s.street])).toEqual([
      ["DEPART", "中正路67巷"],
      ["LEFT", "Datong Road"],
      // A made-up name ("service road") is dropped; a turn OTP adds later reads as "continue".
      ["RIGHT", undefined],
      ["CONTINUE", undefined],
    ]);
  });

  it("is null when OTP finds no walk", async () => {
    const otp = { query: async <T>() => ({ planConnection: { edges: [] } }) as T };
    expect(await walkRoute({ lat: 24.8, lon: 120.9 }, { lat: 24.8, lon: 120.9 }, "en", { otp })).toBeNull();
  });
});
