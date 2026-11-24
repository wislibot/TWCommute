import { strFromU8, strToU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { parseCsv } from "./csv";
import { expandRailFrequencies } from "./frequencies";

describe("expandRailFrequencies", () => {
  const files = () =>
    new Map([
      ["routes.txt", "route_id,route_type\nBrown,1\nBus,3\n"],
      ["trips.txt", "route_id,service_id,trip_id\nBrown,wk,br\nBus,wk,bus\n"],
      [
        "frequencies.txt",
        "trip_id,start_time,end_time,headway_secs,exact_times\nbr,06:00:00,06:25:00,600,\nbus,06:00:00,07:00:00,17,\n",
      ],
    ]);
  const stopTimes = strToU8(
    "trip_id,arrival_time,departure_time,stop_id,stop_sequence\n" +
      "br,06:00:00,06:00:00,A,1\nbr,06:03:00,06:03:30,B,2\nbus,06:00:00,06:00:00,X,1\n",
  );

  it("makes one timetabled trip per metro departure and leaves bus headways alone", () => {
    const f = files();
    const out = expandRailFrequencies(f, stopTimes);
    expect(parseCsv(f.get("trips.txt") ?? "").map((t) => t.trip_id)).toEqual([
      "bus",
      "br_060000",
      "br_061000",
      "br_062000",
    ]);
    expect(parseCsv(f.get("frequencies.txt") ?? "").map((r) => r.trip_id)).toEqual(["bus"]);
    const times = parseCsv(strFromU8(out.stopTimes));
    expect(times.filter((t) => t.trip_id === "br")).toEqual([]);
    expect(
      times.filter((t) => t.trip_id === "br_061000").map((t) => [t.stop_id, t.arrival_time, t.departure_time]),
    ).toEqual([
      ["A", "06:10:00", "06:10:00"],
      ["B", "06:13:00", "06:13:30"],
    ]);
    expect(times.filter((t) => t.trip_id === "bus")).toHaveLength(1);
  });

  it("changes nothing without rail headways", () => {
    const f = files();
    f.set("frequencies.txt", "trip_id,start_time,end_time,headway_secs\nbus,06:00:00,07:00:00,600\n");
    const out = expandRailFrequencies(f, stopTimes);
    expect(out.stopTimes).toBe(stopTimes);
    expect(out.changed).toEqual([]);
  });
});
