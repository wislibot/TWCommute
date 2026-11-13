import type { Itinerary, Leg } from "@twc/contracts";
import { describe, expect, it } from "vitest";
import { daySteps, snakeRows } from "./day";

const t = (hhmm: string) => ({ scheduled: `2026-11-12T${hhmm}:00+08:00` });
const leg = (
  mode: Leg["mode"],
  from: string,
  to: string,
  start: string,
  end: string,
  extra: Partial<Leg> = {},
): Leg => ({
  mode,
  from: { name: from, lat: 0, lon: 0 },
  to: { name: to, lat: 0, lon: 0 },
  start: t(start),
  end: t(end),
  durationSeconds: (Date.parse(t(end).scheduled) - Date.parse(t(start).scheduled)) / 1000,
  distanceMeters: 100,
  realtime: "scheduled",
  rentedBike: false,
  ...extra,
});

describe("daySteps", () => {
  it("draws a start, a stay at each stop, a change between rides, and the end", () => {
    const it: Itinerary = {
      id: "x",
      start: t("13:42").scheduled,
      end: t("16:00").scheduled,
      durationSeconds: 8280,
      transfers: 1,
      walkDistanceMeters: 300,
      legs: [
        leg("RAIL", "新竹", "臺北", "13:42", "14:51"),
        leg("BICYCLE", "臺北", "迪化街口", "14:55", "15:03", { to: { name: "迪化街口", lat: 0, lon: 0, viaIndex: 0 } }),
        leg("WALK", "迪化街口", "大稻埕碼頭", "16:33", "16:39"),
        leg("WALK", "x", "y", "16:39", "16:39"),
      ],
    };
    expect(daySteps(it, ["Dihua Street"]).map((s) => (s.kind === "leg" ? s.leg.mode : `${s.kind}:${s.name}`))).toEqual([
      "place:新竹",
      "RAIL",
      "place:臺北",
      "BICYCLE",
      "stay:Dihua Street",
      "WALK",
      "place:大稻埕碼頭",
    ]);
    const stay = daySteps(it, ["Dihua Street"]).find((s) => s.kind === "stay");
    expect(stay).toMatchObject({ minutes: 90 });
  });
});

describe("snakeRows", () => {
  it("gives each ride a row and turns the walks between rows into bends", () => {
    const it: Itinerary = {
      id: "z",
      start: t("22:03").scheduled,
      end: t("23:55").scheduled,
      durationSeconds: 6720,
      transfers: 1,
      walkDistanceMeters: 900,
      legs: [
        leg("RAIL", "新竹", "竹北", "22:03", "22:11"),
        leg("WALK", "竹北", "Zhubei", "22:11", "22:21", { to: { name: "Zhubei", lat: 0, lon: 0, viaIndex: 0 } }),
        leg("WALK", "Zhubei", "圖書館", "23:21", "23:26"),
        leg("BICYCLE", "圖書館", "SOGO", "23:27", "23:54"),
        leg("WALK", "SOGO", "Big City Mall", "23:54", "23:55"),
      ],
    };
    const rows = snakeRows(daySteps(it, ["Zhubei"]));
    expect(
      rows.map((r) => [r.start.name, r.shared, r.leg?.mode ?? "-", r.end?.name ?? "-", r.turn?.mode ?? "-"]),
    ).toEqual([
      ["新竹", false, "RAIL", "竹北", "WALK"],
      ["Zhubei", false, "WALK", "圖書館", "-"],
      ["圖書館", true, "BICYCLE", "SOGO", "WALK"],
      ["Big City Mall", false, "-", "-", "-"],
    ]);
  });
});
