import { describe, expect, it } from "vitest";
import { parseTripIntent } from "./trip-intent";

// The full check is eval/trip-intent (100 requests in four languages); these keep the basics.
describe("parseTripIntent", () => {
  it("reads a day with a stay, a start and a time in Chinese", () => {
    expect(parseTripIntent("從新竹車站出發 先去城隍廟待兩個小時 然後去南寮漁港")).toMatchObject({
      intent: "trip",
      from: "新竹車站",
      vias: [{ place: "城隍廟", stay: 120 }],
      to: "南寮漁港",
    });
    expect(parseTripIntent("明天晚上六點前到新豐")).toMatchObject({
      to: "新豐",
      time: "18:00",
      tomorrow: true,
      arrive_by: true,
    });
  });

  it("reads English, Japanese and Korean", () => {
    expect(parseTripIntent("leave Zhubei at 7:15 am for the Science Park")).toMatchObject({
      from: "Zhubei",
      to: "Science Park",
      time: "07:15",
    });
    expect(parseTripIntent("城隍廟で1時間過ごしてから動物園へ")).toMatchObject({
      vias: [{ place: "城隍廟", stay: 60 }],
      to: "動物園",
    });
    expect(parseTripIntent("동문성에 30분 들렀다가 빅시티로")).toMatchObject({
      vias: [{ place: "동문성", stay: 30 }],
      to: "빅시티",
    });
  });

  it("reads Indonesian, Vietnamese, Tagalog and Thai around English and Chinese place names", () => {
    const day = {
      intent: "trip",
      from: null,
      vias: [
        { place: "Hsinchu train station", stay: 60 },
        { place: "Big City", stay: 60 },
      ],
      to: "NTHU",
      time: "06:00",
    };
    expect(
      parseTripIntent(
        "Aku ingin pergi ke Hsinchu train station pukul 6 pagi, lalu menetap di sana selama 1 jam. Setelah itu, aku ingin pergi ke Big City, menetap di sana selama 1 jam. Lalu pergi ke NTHU.",
      ),
    ).toMatchObject(day);
    expect(
      parseTripIntent(
        "อยากไป Hsinchu train station ตอน 6 โมงเช้า แล้วอยู่ที่นั่น 1 ชั่วโมง หลังจากนั้นไป Big City อยู่ที่นั่น 1 ชั่วโมง แล้วไป NTHU",
      ),
    ).toMatchObject(day);
    expect(parseTripIntent("Tôi phải đến 高鐵新竹站 trước 9 giờ")).toMatchObject({
      to: "高鐵新竹站",
      time: "09:00",
      arrive_by: true,
    });
    expect(parseTripIntent("Kailan darating ang susunod na bus 182 sa Hsinchu Station?")).toMatchObject({
      intent: "departures",
      stop: "Hsinchu Station",
      route: "182",
    });
  });

  it("tells departures and other questions from trips", () => {
    expect(parseTripIntent("高鐵新竹站的182下一班")).toMatchObject({
      intent: "departures",
      stop: "高鐵新竹站",
      route: "182",
    });
    expect(parseTripIntent("今天天氣怎麼樣").intent).toBe("other");
  });
});
