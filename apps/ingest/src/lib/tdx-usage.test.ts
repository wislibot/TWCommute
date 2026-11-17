import { describe, expect, it } from "vitest";
import { TdxUsage } from "./tdx-usage";

describe("TdxUsage", () => {
  it("counts calls per endpoint and per minute since start", () => {
    let now = 0;
    const usage = new TdxUsage(() => now);
    usage.record("https://tdx.transportdata.tw/api/basic/v2/Bus/EstimatedTimeOfArrival/City/Hsinchu?$format=JSON");
    usage.record("https://tdx.transportdata.tw/api/basic/v2/Bus/EstimatedTimeOfArrival/City/Hsinchu?$format=JSON");
    usage.record("https://tdx.transportdata.tw/api/basic/v3/Rail/TRA/TrainLiveBoard");
    now = 2 * 60_000;
    expect(usage.snapshot()).toEqual({
      since: new Date(0).toISOString(),
      calls: 3,
      perMinute: 1.5,
      byPath: { "/v2/Bus/EstimatedTimeOfArrival/City/Hsinchu": 2, "/v3/Rail/TRA/TrainLiveBoard": 1 },
    });
  });
});
