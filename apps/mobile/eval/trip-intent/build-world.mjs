// Writes requests-world.jsonl: 80 requests in Indonesian, Vietnamese, Tagalog and Thai, with the
// place names said in English or Chinese, the way riders who don't speak Chinese name places.
// Written before the parser that reads them; frozen in requests-world.sha256. Odd ids are dev, even
// ids the held-out test half, and each language uses the same 20 situations in the same order, so a
// test situation is unseen in every language.
//   REQUESTS=requests-world.jsonl node score.mjs <preds> test
import { writeFileSync } from "node:fs";

const T = (to, o = {}) => ({ intent: "trip", to: [to], ...o, from: o.from ? [o.from] : null });
const D = (stop, route = null) => ({ intent: "departures", stop: stop ? [stop] : null, route });
const O = { intent: "other" };
const via = (place, stay = null) => ({ place: [place], stay });
const day = { vias: [via("Hsinchu train station", 60), via("Big City", 60)], time: "06:00" };

const rows = [
  // Indonesian
  [
    "id",
    "Aku ingin pergi ke Hsinchu train station pukul 6 pagi, lalu menetap di sana selama 1 jam. Setelah itu, aku ingin pergi ke Big City, menetap di sana selama 1 jam. Lalu pergi ke NTHU.",
    T("NTHU", day),
  ],
  ["id", "Saya mau ke Big City", T("Big City")],
  ["id", "Gimana cara ke NTHU dari Hsinchu train station?", T("NTHU", { from: "Hsinchu train station" })],
  [
    "id",
    "Dari Zhubei ke Science Park besok jam 8 pagi",
    T("Science Park", { from: "Zhubei", time: "08:00", tomorrow: true }),
  ],
  ["id", "Aku harus sampai di 高鐵新竹站 sebelum jam 9", T("高鐵新竹站", { time: "09:00", arrive_by: true })],
  ["id", "Antar aku ke City God Temple jam 3 sore", T("City God Temple", { time: "15:00" })],
  ["id", "Ke 城隍廟 dulu selama dua jam, terus ke 巨城", T("巨城", { vias: [via("城隍廟", 120)] })],
  ["id", "Besok aku mau ke Neiwan", T("Neiwan", { tomorrow: true })],
  ["id", "Kapan bus 182 berikutnya di Hsinchu Station?", D("Hsinchu Station", "182")],
  ["id", "Kereta berikutnya dari Hsinchu Station jam berapa?", D("Hsinchu Station")],
  ["id", "Cuaca hari ini gimana?", O],
  ["id", "Aku di Hsinchu Zoo, mau ke Nanliao Fishing Port", T("Nanliao Fishing Port", { from: "Hsinchu Zoo" })],
  ["id", "Jam 7 malam aku mau pulang ke Zhubei", T("Zhubei", { time: "19:00" })],
  ["id", "Mampir ke Costco setengah jam, abis itu ke Big City", T("Big City", { vias: [via("Costco", 30)] })],
  ["id", "Dari 新竹火車站 ke 清大, berangkat jam 10.30", T("清大", { from: "新竹火車站", time: "10:30" })],
  [
    "id",
    "Aku mau main ke Hsinchu Zoo selama satu setengah jam lalu makan di Big City",
    T("Big City", { vias: [via("Hsinchu Zoo", 90)] }),
  ],
  ["id", "Tolong carikan rute ke Glass Museum", T("Glass Museum")],
  ["id", "Bus berikutnya di dekat sini kapan?", D(null)],
  [
    "id",
    "Berangkat dari NYCU jam 5 sore, ke Science Park, di sana 2 jam, terus pulang ke Zhubei",
    T("Zhubei", { from: "NYCU", time: "17:00", vias: [via("Science Park", 120)] }),
  ],
  [
    "id",
    "Besok pagi jam 9 harus sudah tiba di Hsinchu City Hall",
    T("Hsinchu City Hall", { time: "09:00", tomorrow: true, arrive_by: true }),
  ],

  // Vietnamese
  [
    "vi",
    "Tôi muốn đi Hsinchu train station lúc 6 giờ sáng, ở đó 1 tiếng, sau đó đi Big City, ở đó 1 tiếng, rồi đi NTHU.",
    T("NTHU", day),
  ],
  ["vi", "Tôi muốn đi Big City", T("Big City")],
  ["vi", "Làm sao để đi từ Hsinchu train station đến NTHU?", T("NTHU", { from: "Hsinchu train station" })],
  [
    "vi",
    "Ngày mai 8 giờ sáng đi từ Zhubei đến Science Park",
    T("Science Park", { from: "Zhubei", time: "08:00", tomorrow: true }),
  ],
  ["vi", "Tôi phải đến 高鐵新竹站 trước 9 giờ", T("高鐵新竹站", { time: "09:00", arrive_by: true })],
  ["vi", "Đưa tôi đến City God Temple lúc 3 giờ chiều", T("City God Temple", { time: "15:00" })],
  ["vi", "Đến 城隍廟 ở đó 2 tiếng, sau đó đi 巨城", T("巨城", { vias: [via("城隍廟", 120)] })],
  ["vi", "Ngày mai tôi muốn đi Neiwan", T("Neiwan", { tomorrow: true })],
  ["vi", "Xe buýt 182 tiếp theo ở Hsinchu Station khi nào đến?", D("Hsinchu Station", "182")],
  ["vi", "Chuyến tàu tiếp theo ở Hsinchu Station là mấy giờ?", D("Hsinchu Station")],
  ["vi", "Hôm nay thời tiết thế nào?", O],
  ["vi", "Tôi đang ở Hsinchu Zoo, muốn đi Nanliao Fishing Port", T("Nanliao Fishing Port", { from: "Hsinchu Zoo" })],
  ["vi", "7 giờ tối tôi muốn về Zhubei", T("Zhubei", { time: "19:00" })],
  ["vi", "Ghé Costco nửa tiếng rồi đi Big City", T("Big City", { vias: [via("Costco", 30)] })],
  ["vi", "Từ 新竹火車站 đến 清大, xuất phát lúc 10 giờ 30", T("清大", { from: "新竹火車站", time: "10:30" })],
  ["vi", "Đi chơi Hsinchu Zoo một tiếng rưỡi rồi đi ăn ở Big City", T("Big City", { vias: [via("Hsinchu Zoo", 90)] })],
  ["vi", "Chỉ đường đến Glass Museum", T("Glass Museum")],
  ["vi", "Xe buýt tiếp theo gần đây khi nào đến?", D(null)],
  [
    "vi",
    "Xuất phát từ NYCU lúc 5 giờ chiều, đến Science Park ở 2 tiếng, sau đó về Zhubei",
    T("Zhubei", { from: "NYCU", time: "17:00", vias: [via("Science Park", 120)] }),
  ],
  [
    "vi",
    "Sáng mai 9 giờ phải có mặt ở Hsinchu City Hall",
    T("Hsinchu City Hall", { time: "09:00", tomorrow: true, arrive_by: true }),
  ],

  // Tagalog
  [
    "tl",
    "Gusto kong pumunta sa Hsinchu train station ng alas-6 ng umaga, tapos mag-stay doon ng isang oras. Pagkatapos, pupunta ako sa Big City at mag-stay doon ng isang oras. Tapos pumunta sa NTHU.",
    T("NTHU", day),
  ],
  ["tl", "Gusto kong pumunta sa Big City", T("Big City")],
  ["tl", "Paano pumunta sa NTHU mula sa Hsinchu train station?", T("NTHU", { from: "Hsinchu train station" })],
  [
    "tl",
    "Bukas ng alas-8 ng umaga, mula Zhubei papuntang Science Park",
    T("Science Park", { from: "Zhubei", time: "08:00", tomorrow: true }),
  ],
  [
    "tl",
    "Kailangan kong makarating sa 高鐵新竹站 bago mag-alas 9",
    T("高鐵新竹站", { time: "09:00", arrive_by: true }),
  ],
  ["tl", "Dalhin mo ako sa City God Temple ng alas-3 ng hapon", T("City God Temple", { time: "15:00" })],
  ["tl", "Mag-stay sa 城隍廟 ng dalawang oras, tapos pumunta sa 巨城", T("巨城", { vias: [via("城隍廟", 120)] })],
  ["tl", "Bukas pupunta ako sa Neiwan", T("Neiwan", { tomorrow: true })],
  ["tl", "Kailan darating ang susunod na bus 182 sa Hsinchu Station?", D("Hsinchu Station", "182")],
  ["tl", "Anong oras ang susunod na tren sa Hsinchu Station?", D("Hsinchu Station")],
  ["tl", "Kumusta ang panahon ngayon?", O],
  [
    "tl",
    "Nandito ako sa Hsinchu Zoo, papunta sa Nanliao Fishing Port",
    T("Nanliao Fishing Port", { from: "Hsinchu Zoo" }),
  ],
  ["tl", "Uuwi ako sa Zhubei ng alas-7 ng gabi", T("Zhubei", { time: "19:00" })],
  ["tl", "Dadaan muna sa Costco ng kalahating oras, tapos sa Big City", T("Big City", { vias: [via("Costco", 30)] })],
  ["tl", "Mula sa 新竹火車站 papuntang 清大, aalis ng 10:30", T("清大", { from: "新竹火車站", time: "10:30" })],
  [
    "tl",
    "Mamasyal sa Hsinchu Zoo ng isang oras at kalahati, saka kumain sa Big City",
    T("Big City", { vias: [via("Hsinchu Zoo", 90)] }),
  ],
  ["tl", "Paano pumunta sa Glass Museum?", T("Glass Museum")],
  ["tl", "Kailan ang susunod na bus dito?", D(null)],
  [
    "tl",
    "Aalis ako mula sa NYCU ng alas-5 ng hapon, pupunta sa Science Park ng 2 oras, tapos uuwi sa Zhubei",
    T("Zhubei", { from: "NYCU", time: "17:00", vias: [via("Science Park", 120)] }),
  ],
  [
    "tl",
    "Bukas ng umaga, kailangan nasa Hsinchu City Hall na ako bago mag-alas 9",
    T("Hsinchu City Hall", { time: "09:00", tomorrow: true, arrive_by: true }),
  ],

  // Thai
  [
    "th",
    "อยากไป Hsinchu train station ตอน 6 โมงเช้า แล้วอยู่ที่นั่น 1 ชั่วโมง หลังจากนั้นไป Big City อยู่ที่นั่น 1 ชั่วโมง แล้วไป NTHU",
    T("NTHU", day),
  ],
  ["th", "อยากไป Big City", T("Big City")],
  ["th", "ไป NTHU จาก Hsinchu train station ยังไง", T("NTHU", { from: "Hsinchu train station" })],
  [
    "th",
    "พรุ่งนี้ 8 โมงเช้า จาก Zhubei ไป Science Park",
    T("Science Park", { from: "Zhubei", time: "08:00", tomorrow: true }),
  ],
  ["th", "ต้องถึง 高鐵新竹站 ก่อน 9 โมง", T("高鐵新竹站", { time: "09:00", arrive_by: true })],
  ["th", "พาไป City God Temple ตอนบ่าย 3 โมง", T("City God Temple", { time: "15:00" })],
  ["th", "ไป 城隍廟 อยู่ 2 ชั่วโมง แล้วไป 巨城", T("巨城", { vias: [via("城隍廟", 120)] })],
  ["th", "พรุ่งนี้อยากไป Neiwan", T("Neiwan", { tomorrow: true })],
  ["th", "รถเมล์สาย 182 คันต่อไปที่ Hsinchu Station มากี่โมง", D("Hsinchu Station", "182")],
  ["th", "รถไฟขบวนต่อไปที่ Hsinchu Station กี่โมง", D("Hsinchu Station")],
  ["th", "วันนี้อากาศเป็นยังไง", O],
  ["th", "ตอนนี้อยู่ที่ Hsinchu Zoo อยากไป Nanliao Fishing Port", T("Nanliao Fishing Port", { from: "Hsinchu Zoo" })],
  ["th", "1 ทุ่ม กลับ Zhubei", T("Zhubei", { time: "19:00" })],
  ["th", "แวะ Costco ครึ่งชั่วโมง แล้วไป Big City", T("Big City", { vias: [via("Costco", 30)] })],
  ["th", "จาก 新竹火車站 ไป 清大 ออกตอน 10:30", T("清大", { from: "新竹火車站", time: "10:30" })],
  ["th", "ไปเที่ยว Hsinchu Zoo ชั่วโมงครึ่ง แล้วไปกินข้าวที่ Big City", T("Big City", { vias: [via("Hsinchu Zoo", 90)] })],
  ["th", "บอกทางไป Glass Museum หน่อย", T("Glass Museum")],
  ["th", "รถเมล์คันต่อไปแถวนี้มากี่โมง", D(null)],
  [
    "th",
    "ออกจาก NYCU ตอน 5 โมงเย็น ไป Science Park อยู่ 2 ชั่วโมง แล้วกลับ Zhubei",
    T("Zhubei", { from: "NYCU", time: "17:00", vias: [via("Science Park", 120)] }),
  ],
  [
    "th",
    "พรุ่งนี้เช้าต้องถึง Hsinchu City Hall ก่อน 9 โมง",
    T("Hsinchu City Hall", { time: "09:00", tomorrow: true, arrive_by: true }),
  ],
];

const lines = rows.map(([lang, text, e], i) => {
  const id = 101 + i;
  const expect = {
    intent: e.intent,
    from: e.from ?? null,
    to: e.to ?? null,
    vias: e.vias ?? [],
    time: e.time ?? null,
    tomorrow: e.tomorrow ?? false,
    arrive_by: e.arrive_by ?? false,
    stop: e.stop ?? null,
    route: e.route ?? null,
  };
  return JSON.stringify({ id, lang, split: id % 2 === 0 ? "test" : "dev", text, expect });
});
writeFileSync(new URL("./requests-world.jsonl", import.meta.url), `${lines.join("\n")}\n`);
console.log(lines.length, "requests");
