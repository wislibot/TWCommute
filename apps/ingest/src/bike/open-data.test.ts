import { describe, expect, it } from "vitest";
import { parseOpenBikeFeed, taiwanTime } from "./open-data";

// One real-shaped row per city, trimmed to the fields we read.
const taipei = JSON.stringify([
  {
    sno: "500101001",
    sna: "YouBike2.0_捷運科技大樓站",
    snaen: "YouBike2.0_MRT Technology Bldg. Sta.",
    act: "1",
    srcUpdateTime: "2026-11-10 23:27:52",
    Quantity: 28,
    available_rent_bikes: 17,
    latitude: 25.02605,
    longitude: 121.5436,
    available_return_bikes: 11,
  },
]);
const newTaipei =
  "﻿scity,sna,sno,tot_quantity,sbi_quantity,mday,lat,lng,bemp,act,yb2_quantity,eyb_quantity\n" +
  '新北市,"YouBike2.0_下庄市場",500201001,20,9,20261110T231903,25.14678,121.3999,11,1,6,3\n';
const taoyuan = JSON.stringify({
  retVal: [
    {
      sno: "500301001",
      sna: "YouBike2.0_君臨公園",
      tot: "44",
      sbi: "20",
      mday: "20261110231903",
      lat: "24.964524",
      lng: "121.305469",
      bemp: "20",
      act: 1,
      sbi_detail: { yb2: "8", eyb: "12" },
    },
  ],
});
const taichung = JSON.stringify([
  {
    sno: "500601001",
    sna: "YouBike2.0_綠川東中山路口",
    tot: "16",
    sbi: "15",
    mday: "20261110231903",
    lat: "24.13785",
    lng: "120.68337",
    bemp: "1",
    act: "1",
    sbi_detail: "14,1",
  },
]);
const kaohsiung = JSON.stringify({
  data: {
    retVal: [
      {
        sno: "501201001",
        sna: "YouBike2.0_捷運美麗島站",
        tot: "23",
        sbi: "0",
        mday: "20261110231903",
        lat: "22.63213",
        lng: "120.30212",
        bemp: "0",
        act: "0",
      },
    ],
  },
});

describe("parseOpenBikeFeed", () => {
  it("reads every city's variant into TDX-shaped rows", () => {
    const pick = (code: string, body: string) => {
      const { stations, availability } = parseOpenBikeFeed(code, body);
      const [s, a] = [stations[0], availability[0]];
      return [
        s?.StationUID,
        s?.BikesCapacity,
        a?.AvailableRentBikes,
        a?.AvailableReturnBikes,
        a?.AvailableRentBikesDetail?.ElectricBikes,
        a?.ServiceStatus,
      ];
    };
    expect(pick("TPE", taipei)).toEqual(["TPE500101001", 28, 17, 11, undefined, 1]);
    expect(pick("NWT", newTaipei)).toEqual(["NWT500201001", 20, 9, 11, 3, 1]);
    expect(pick("TAO", taoyuan)).toEqual(["TAO500301001", 44, 20, 20, 12, 1]);
    expect(pick("TXG", taichung)).toEqual(["TXG500601001", 16, 15, 1, 1, 1]);
    expect(pick("KHH", kaohsiung)).toEqual(["KHH501201001", 23, 0, 0, undefined, 2]);
  });

  it("keeps names, position and update time", () => {
    const [s] = parseOpenBikeFeed("TPE", taipei).stations;
    expect(s).toMatchObject({
      StationName: { Zh_tw: "YouBike2.0_捷運科技大樓站", En: "YouBike2.0_MRT Technology Bldg. Sta." },
      StationPosition: { PositionLat: 25.02605, PositionLon: 121.5436 },
      ServiceType: 2,
      SrcUpdateTime: "2026-11-10T23:27:52+08:00",
    });
  });

  it("rejects a feed without stations", () => {
    expect(() => parseOpenBikeFeed("TPE", "[]")).toThrow(/no stations/);
    expect(() => parseOpenBikeFeed("TPE", '{"message":"rate limit"}')).toThrow(/no station rows/);
  });
});

describe("taiwanTime", () => {
  it("reads the three timestamp styles", () => {
    for (const v of ["2026-11-10 23:19:03", "20261110231903", "20261110T231903"])
      expect(taiwanTime(v)).toBe("2026-11-10T23:19:03+08:00");
    expect(taiwanTime("soon")).toBeUndefined();
  });
});
