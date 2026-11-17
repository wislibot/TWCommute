import { describe, expect, it } from "vitest";
import { coordsFromUrl, nameFromUrl, placeFromShare, readShare, tripFromDirections } from "./shared-place";

const LONG =
  "https://www.google.com/maps/place/%E5%B7%A8%E5%9F%8E%E8%B3%BC%E7%89%A9%E4%B8%AD%E5%BF%83/@24.8099,120.9746,17z/data=!4m6!3m5!1s0x3468:0x1!8m2!3d24.8096!4d120.9753!16s";

describe("shared places", () => {
  it("reads a Google place's own pin before the map's middle, and its name", () => {
    expect(coordsFromUrl(LONG)).toEqual({ lat: 24.8096, lon: 120.9753 });
    expect(nameFromUrl(LONG)).toBe("巨城購物中心");
  });

  it("opens a short link from a Google Maps share to find the place", async () => {
    const opened: string[] = [];
    const place = await placeFromShare("Big City 巨城購物中心\nhttps://maps.app.goo.gl/AbCd123", async (u) => {
      opened.push(u);
      return LONG;
    });
    expect(opened).toEqual(["https://maps.app.goo.gl/AbCd123"]);
    expect(place).toEqual({ name: "巨城購物中心", lat: 24.8096, lon: 120.9753 });
  });

  it("finds a place Google Maps shares without coordinates from its feature id", async () => {
    // As Google Maps 25.36 on Android shared Far Eastern SOGO Hsinchu (next to Big City), 2026-11-16.
    const final =
      "https://www.google.com/maps/place/Far+Eastern+SOGO+Hsinchu+Store,+No.+239%E8%99%9F,+Zhongyang+Rd,+Fuzhong+Village,+East+District,+Hsinchu+City,+Taiwan+300/data=!4m2!3m1!1s0x346835c52bc197b9:0x6d8613f6b5d0bca5?utm_source=mstt_1&entry=gps&g_st=ac";
    const trip = await readShare("https://maps.app.goo.gl/NVjsKmjm7io4NccD6?g_st=ac", async () => final);
    expect(trip?.to.name).toBe("Far Eastern SOGO Hsinchu Store");
    expect(trip?.to.lat).toBeCloseTo(24.80962, 4);
    expect(trip?.to.lon).toBeCloseTo(120.97587, 4);
  });

  it("reads Apple Maps and q=lat,lng links without opening anything", async () => {
    const never = async () => {
      throw new Error("should not open");
    };
    expect(await placeFromShare("https://maps.apple.com/?ll=24.8016,120.9716&q=Hsinchu%20Station", never)).toEqual({
      name: "Hsinchu Station",
      lat: 24.8016,
      lon: 120.9716,
    });
    expect(await placeFromShare("Meet here https://maps.google.com/?q=24.79,120.99", never)).toEqual({
      name: "Meet here",
      lat: 24.79,
      lon: 120.99,
    });
  });

  it("gives up on links with no coordinates and on other sites", async () => {
    expect(
      await placeFromShare("50嵐 https://maps.google.com/?q=50%E5%B5%90&ftid=0x34:0x5", async (u) => u),
    ).toBeNull();
    expect(await placeFromShare("https://example.com/menu", async () => "https://example.com")).toBeNull();
  });
});

it("leaves the name empty for a bare map link", async () => {
  expect(await placeFromShare("https://www.google.com/maps/@24.8099,120.9746,17z", async (u) => u)).toEqual({
    name: null,
    lat: 24.8099,
    lon: 120.9746,
  });
});

it("reads an Apple Maps place link and opens its maps.apple short form", async () => {
  const place =
    "https://maps.apple.com/place?address=Zhongyang+Rd%2C+East+District%2C+Hsinchu&coordinate=24.809608,120.975196&name=Big+City&place-id=I1A2B3";
  expect(await placeFromShare(place, async (u) => u)).toEqual({ name: "Big City", lat: 24.809608, lon: 120.975196 });
  expect(await placeFromShare("https://maps.apple/p/abc123", async () => place)).toEqual({
    name: "Big City",
    lat: 24.809608,
    lon: 120.975196,
  });
});

describe("shared directions", () => {
  // Real links (two places with an hl= suffix; one from "your location" to an address).
  const twoPlaces =
    "https://www.google.com/maps/dir/%E4%B8%83%E5%A4%A9%E9%85%92%E5%BA%97/%E5%A4%A7%E5%AD%A6%E5%9F%8E%E5%8D%97/@23.0715992,113.325116,13z/am=t/data=!4m14!4m13!1m5!1m1!1s0x3402ff64fca50aff:0x4565fe4c47133a2d!2m2!1d113.3213702!2d23.0995606!1m5!1m1!1s0x3403aadca1aebf87:0x81777d6212316865!2m2!1d113.400431!2d23.04342!3e3?hl=en";
  const fromHere =
    "https://www.google.com/maps/dir//10455+NE+8th+St,+Bellevue,+WA+98004/@47.6171882,-122.2051553,16z/data=!3m1!4b1!4m8!4m7!1m0!1m5!1m1!1s0x54906c8f4a44de47:0xdd2b035314e5c9b0!2m2!1d-122.2007779!2d47.6171883";
  const day =
    "https://www.google.com/maps/dir/My+Location/%E8%BF%AA%E5%8C%96%E8%A1%97/%E5%A4%A7%E7%A8%BB%E5%9F%95%E7%A2%BC%E9%A0%AD,+%E8%87%BA%E5%8C%97/%E8%87%BA%E5%8C%97%E8%BB%8A%E7%AB%99/@25.05,121.51,14z/data=!4m20!4m19!1m0!1m5!1m1!1s0x1:0x1!2m2!1d121.5099!2d25.0558!1m5!1m1!1s0x1:0x2!2m2!1d121.508!2d25.0569!1m5!1m1!1s0x1:0x3!2m2!1d121.5170!2d25.0478!3e0";

  it("reads every waypoint, in order, from a directions link", () => {
    expect(tripFromDirections(twoPlaces)).toEqual({
      from: { name: "七天酒店", lat: 23.0995606, lon: 113.3213702 },
      vias: [],
      to: { name: "大学城南", lat: 23.04342, lon: 113.400431 },
    });
    expect(tripFromDirections(fromHere)).toEqual({
      from: null,
      vias: [],
      to: { name: "10455 NE 8th St", lat: 47.6171883, lon: -122.2007779 },
    });
  });

  it("turns a route with stops into a day from where the rider is", async () => {
    const trip = await readShare("https://maps.app.goo.gl/Day123", async () => day);
    expect(trip?.from).toBeNull();
    expect(trip?.vias.map((v) => v.name)).toEqual(["迪化街", "大稻埕碼頭"]);
    expect(trip?.to).toEqual({ name: "臺北車站", lat: 25.0478, lon: 121.517 });
  });

  it("reads the URL API form when it has coordinates, and gives up when it has only names", () => {
    expect(
      tripFromDirections(
        "https://www.google.com/maps/dir/?api=1&origin=24.8016,120.9716&waypoints=24.81,120.97|24.82,120.98&destination=24.83,120.99",
      ),
    ).toEqual({
      from: { name: "24.8016,120.9716", lat: 24.8016, lon: 120.9716 },
      vias: [
        { name: "24.81,120.97", lat: 24.81, lon: 120.97 },
        { name: "24.82,120.98", lat: 24.82, lon: 120.98 },
      ],
      to: { name: "24.83,120.99", lat: 24.83, lon: 120.99 },
    });
    expect(tripFromDirections("https://www.google.com/maps/dir/?api=1&destination=Big+City")).toBeNull();
  });

  it("still treats a single place as the destination", async () => {
    expect(
      await readShare("巨城\nhttps://maps.app.goo.gl/A", async () => "https://maps.google.com/?q=24.8,120.97"),
    ).toEqual({
      from: null,
      vias: [],
      to: { name: "巨城", lat: 24.8, lon: 120.97 },
    });
  });
});
