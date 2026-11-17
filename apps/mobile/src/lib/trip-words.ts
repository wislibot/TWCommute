/**
 * Requests in Indonesian, Vietnamese, Tagalog and Thai, the languages of most people in Taiwan who
 * don't read Chinese. They name places in English or Chinese, so only the words around the places
 * need reading: each language's words for times, how long, from, to, then and there are rewritten
 * into the plain English the English reader in trip-intent.ts already handles, and the place names
 * pass through untouched. Scored by eval/trip-intent/requests-world.jsonl.
 */

export type WorldLang = "id" | "vi" | "tl" | "th";

// Latin-script words end at any letter, not only ASCII ones (\b misses đ, ư...).
const B = "(?<![\\p{L}\\p{N}])";
const E = "(?![\\p{L}\\p{N}])";
const w = (src: string, flags = "giu") => new RegExp(`${B}(?:${src})${E}`, flags);
// Thai has no spaces between words.
const th = (src: string, flags = "gu") => new RegExp(src, flags);

const pad = (n: number) => String(n).padStart(2, "0");
const dur = (min: number) => ` for ${min} minutes `;
const at = (h: number, m: number, by: boolean) => ` ${by ? "by" : "at"} ${pad(h % 24)}:${pad(m)} `;

type Period = "am" | "noon" | "pm" | "night" | undefined;
function hour(h: number, p: Period): number {
  if (p === "pm") return h < 12 ? h + 12 : h;
  if (p === "noon") return h < 11 ? h + 12 : h;
  if (p === "night") return h === 12 ? 0 : h >= 5 && h < 12 ? h + 12 : h;
  if (p === "am") return h === 12 ? 0 : h;
  return h;
}
const num = (s: string, words: Record<string, number>) =>
  /^\d+$/.test(s) ? Number(s) : (words[s.toLowerCase().replace(/\s+/g, " ")] ?? Number.NaN);

type Rule = [RegExp, string | ((...m: string[]) => string)];
interface Words {
  /** Words that mark the language, for telling Indonesian and Tagalog from English. */
  hits?: RegExp;
  /** Asks when the next bus or train comes. */
  next: RegExp;
  route: RegExp;
  /** Words around the stop name in a departures question. */
  stopGlue: RegExp;
  /** Says the time is when to be there. */
  arrive: RegExp;
  /** In order: how long first ("2 jam" is two hours, "jam 2" two o'clock), then times, then the rest. */
  rules: Rule[];
}

// ---- Indonesian --------------------------------------------------------------------------------

const ID_NUM = { satu: 1, dua: 2, tiga: 3, empat: 4, lima: 5 };
const ID_N = "\\d+|satu|dua|tiga|empat|lima";
const ID_P: Record<string, Period> = { pagi: "am", siang: "noon", sore: "pm", malam: "night" };
const id: Words = {
  hits: w(
    "aku|saya|gue|gw|mau|ingin|pengen|ke|dari|pergi|lalu|terus|jam|pukul|besok|setelah|gimana|bagaimana|berikutnya|kapan|cuaca|harus|sampai|menetap|selama|tolong|antar|mampir|pulang|berangkat|di|sana|hari|ini|cara|kereta",
  ),
  next: w("berikutnya|selanjutnya", "iu"),
  route: w("(?:bus|nomor|no|jalur|rute)\\s*(\\d+)", "iu"),
  stopGlue: w(
    "kapan|bus|kereta|berikutnya|selanjutnya|di|dari|halte|jam berapa|datang|dekat sini|sini|ya|nomor|no|jalur|rute|\\d+",
  ),
  arrive: w("sebelum|harus\\s+(?:sudah\\s+)?(?:tiba|sampai|ada)", "iu"),
  rules: [
    [w("besok"), " tomorrow "],
    [w("hari ini|nanti|sekarang"), " "],
    [w(`(${ID_N})\\s+setengah\\s+jam`), (_, n) => dur(num(n, ID_NUM) * 60 + 30)],
    [w("setengah\\s+jam"), dur(30)],
    [w("sejam"), dur(60)],
    [w(`(${ID_N})\\s+jam(?!\\s*(?:\\d|berapa))`), (_, n) => dur(num(n, ID_NUM) * 60)],
    [w("(\\d+)\\s*menit"), (_, n) => dur(Number(n))],
    [
      w(
        "(?:(pagi|siang|sore|malam)\\s+)?(sebelum\\s+)?(?:pukul|jam)\\s*(\\d{1,2})(?:[:.](\\d{2}))?(?:\\s*(pagi|siang|sore|malam))?",
      ),
      (_, p1, by, h, m, p2) => at(hour(Number(h), ID_P[(p2 ?? p1 ?? "").toLowerCase()]), Number(m ?? 0), !!by),
    ],
    [w("lalu|terus|trus|kemudian|(?:setelah|sesudah|habis|abis)\\s+itu"), " then "],
    [w("di\\s*sana|di\\s*situ"), " , there "],
    [w("(?:aku|saya|gue|gw)\\s+(?:lagi\\s+|sedang\\s+)?di"), " from "],
    [w("dari"), " from "],
    [w("ke|di"), " to "],
    [
      w(
        "aku|saya|gue|gw|kita|ingin|mau|pengen|harus|sudah|udah|dulu|tolong|carikan|cariin|cari|rute|jalan|antar|antarkan|anterin|gimana|bagaimana|cara|berangkat|menetap|tinggal|mampir|main|makan|pulang|pergi|selama|tiba|sampai|ya|dong|sih|nih",
      ),
      " ",
    ],
  ],
};

// ---- Vietnamese --------------------------------------------------------------------------------

const VI_NUM = { một: 1, hai: 2, ba: 3, bốn: 4, năm: 5 };
const VI_N = "\\d+|một|hai|ba|bốn|năm";
const VI_P: Record<string, Period> = { sáng: "am", trưa: "noon", chiều: "pm", tối: "night", đêm: "night" };
const vi: Words = {
  next: w("(?:xe\\s+buýt|xe\\s+bus|tàu|chuyến)[^,]*?(?:tiếp\\s+theo|kế\\s+tiếp|khi\\s+nào|mấy\\s+giờ)", "iu"),
  route: w("(?:xe\\s+buýt|xe\\s+bus|số|tuyến)\\s*(\\d+)", "iu"),
  stopGlue: w(
    "xe\\s+buýt|xe\\s+bus|chuyến|tàu|tiếp\\s+theo|kế\\s+tiếp|ở|tại|khi\\s+nào|đến|tới|là|mấy\\s+giờ|gần\\s+đây|số|tuyến|sẽ|\\d+",
  ),
  arrive: w("trước|phải\\s+(?:đến|tới|có\\s+mặt)", "iu"),
  rules: [
    [w("(sáng|trưa|chiều|tối)\\s+mai"), (_, p) => ` tomorrow ${p} `],
    [w("ngày\\s+mai|mai"), " tomorrow "],
    [w("hôm\\s+nay|bây\\s+giờ"), " "],
    [w("nửa\\s+tiếng"), dur(30)],
    [w(`(${VI_N})\\s*tiếng\\s*rưỡi`), (_, n) => dur(num(n, VI_NUM) * 60 + 30)],
    [w(`(${VI_N})\\s*tiếng(?:\\s*đồng\\s*hồ)?`), (_, n) => dur(num(n, VI_NUM) * 60)],
    [w("(?<!giờ\\s*)(\\d+)\\s*phút"), (_, n) => dur(Number(n))],
    [
      w(
        "(?:(sáng|trưa|chiều|tối|đêm)\\s+)?(trước\\s+)?(?:lúc\\s+)?(\\d{1,2})\\s*giờ(?:\\s*(rưỡi)|\\s*(\\d{1,2})(?:\\s*phút)?)?(?:\\s+(sáng|trưa|chiều|tối|đêm))?",
      ),
      (_, p1, by, h, half, m, p2) =>
        at(hour(Number(h), VI_P[(p2 ?? p1 ?? "").toLowerCase()]), half ? 30 : Number(m ?? 0), !!by),
    ],
    [w("sau\\s+đó|rồi|tiếp\\s+theo|kế\\s+tiếp|xong"), " then "],
    [w("ở\\s+đó|ở\\s+đấy|tại\\s+đó"), " , there "],
    [w("(?:tôi\\s+|mình\\s+)?đang\\s+ở"), " from "],
    [w("xuất\\s+phát\\s+từ|đi\\s+từ|từ"), " from "],
    [w("đi\\s+đến|đi\\s+tới|có\\s+mặt\\s+ở|có\\s+mặt\\s+tại|đến|tới|đi|về|ghé|ở|tại"), " to "],
    [
      w(
        "tôi|mình|muốn|phải|làm\\s+sao\\s+để|làm\\s+thế\\s+nào\\s+để|làm\\s+sao|chỉ\\s+đường|chỉ|đường|đưa|chơi|ăn|xuất\\s+phát|lúc|cho|nhé|ạ|nha|với",
      ),
      " ",
    ],
  ],
};

// ---- Tagalog -----------------------------------------------------------------------------------

const TL_NUM = {
  isa: 1,
  isang: 1,
  dalawa: 2,
  dalawang: 2,
  tatlo: 3,
  tatlong: 3,
  apat: 4,
  "apat na": 4,
  lima: 5,
  limang: 5,
};
const TL_N = "\\d+|isang|isa|dalawang|dalawa|tatlong|tatlo|apat\\s+na|apat|limang|lima";
// "alas-sais": clock hours are said in Spanish.
const TL_CLOCK = {
  una: 1,
  dos: 2,
  tres: 3,
  kwatro: 4,
  kuwatro: 4,
  singko: 5,
  sais: 6,
  siyete: 7,
  otso: 8,
  nuwebe: 9,
  diyes: 10,
  onse: 11,
  dose: 12,
};
const TL_P: Record<string, Period> = { umaga: "am", tanghali: "noon", hapon: "pm", gabi: "night" };
const tl: Words = {
  hits: w(
    "sa|ng|ako|gusto|kong|pumunta|pupunta|papunta|papuntang|tapos|pagkatapos|doon|oras|bukas|mula|paano|kailan|susunod|alas|ang|na|saka|po|kumusta|ngayon|nandito|kailangan|dalhin|mo",
  ),
  next: w("susunod|kailan\\s+(?:darating\\s+)?ang\\s+(?:bus|tren)", "iu"),
  route: w("(?:bus|numero|ruta)\\s*(\\d+)", "iu"),
  stopGlue: w(
    "kailan|darating|dumating|ang|susunod\\s+na|susunod|bus|tren|jeep|sa|anong\\s+oras|dito|numero|ruta|po|ba|\\d+",
  ),
  arrive: w("bago|kailangan\\s+(?:kong\\s+)?(?:makarating|nasa)", "iu"),
  rules: [
    [w("bukas"), " tomorrow "],
    [w("ngayon"), " "],
    [w("isa't\\s+kalahating\\s+oras"), dur(90)],
    [w("kalahating\\s+oras"), dur(30)],
    [w(`(${TL_N})\\s*oras\\s+at\\s+kalahati`), (_, n) => dur(num(n, TL_NUM) * 60 + 30)],
    [w(`(${TL_N})\\s*oras`), (_, n) => dur(num(n, TL_NUM) * 60)],
    [w("(\\d+)\\s*minuto"), (_, n) => dur(Number(n))],
    [
      w(
        `(bago\\s+(?:mag-?)?)?alas[-\\s]?(\\d{1,2}|${Object.keys(TL_CLOCK).join("|")})(?::(\\d{2}))?(?:\\s+(?:ng\\s+|sa\\s+)?(umaga|tanghali|hapon|gabi))?`,
      ),
      (_, by, h, m, p) => at(hour(num(h, TL_CLOCK), TL_P[(p ?? "").toLowerCase()]), Number(m ?? 0), !!by),
    ],
    [w("pagkatapos(?:\\s+nito)?|tapos|saka"), " then "],
    [w("at(?!\\s*\\d)"), " , "], // "at" is "and"
    [w("doon|dun|roon"), " , there "],
    [w("(?:nandito|narito|nandiyan)\\s+ako(?:\\s+sa)?"), " from "],
    [w("mula\\s+sa|mula|galing\\s+sa|galing"), " from "],
    [w("papuntang|papunta\\s+sa|papunta|nasa|sa"), " to "],
    [
      w(
        "gusto|kong|ko|ako|tayo|kami|mo|dalhin|paano|kailangan|makarating|na|ang|ng|muna|mag-stay|magstay|manatili|tumambay|mamasyal|kumain|aalis|umalis|uuwi|umuwi|dadaan|dumaan|pumunta|pupunta|punta|po|lang|umaga|tanghali|hapon|gabi",
      ),
      " ",
    ],
  ],
};

// ---- Thai --------------------------------------------------------------------------------------

const TH_NUM = { หนึ่ง: 1, สอง: 2, สาม: 3 };
const thai: Words = {
  next: th("ต่อไป", "u"),
  route: th("สาย\\s*(\\d+)", "u"),
  stopGlue: th("รถเมล์|รถบัส|รถไฟ|สาย|คันต่อไป|ขบวนต่อไป|ต่อไป|ที่|มา|กี่โมง|แถวนี้|เมื่อไหร่|จะ|\\d+"),
  arrive: th("ก่อน|ต้องถึง", "u"),
  rules: [
    [th("ตอนนี้อยู่ที่"), " from "],
    [th("พรุ่งนี้"), " tomorrow "],
    [th("วันนี้|ตอนนี้"), " "],
    [th("ครึ่งชั่วโมง"), dur(30)],
    [th("(\\d+)\\s*ชั่วโมงครึ่ง"), (_, n) => dur(Number(n) * 60 + 30)],
    [th("ชั่วโมงครึ่ง"), dur(90)],
    [th("(\\d+|หนึ่ง|สอง|สาม)\\s*ชั่วโมง"), (_, n) => dur(num(n, TH_NUM) * 60)],
    [th("(\\d+)\\s*นาที"), (_, n) => dur(Number(n))],
    // บ่าย 3 โมง 15:00, 8 โมงเช้า 08:00 (2 โมงเช้า is 08:00 too), 5 โมงเย็น 17:00, 1 ทุ่ม 19:00, ตี 2 02:00
    [
      th(
        "(ก่อน\\s*)?(?:ตอน\\s*)?(?:บ่าย\\s*(\\d{1,2})\\s*(?:โมง)?|(\\d{1,2})\\s*โมงเช้า|(\\d{1,2})\\s*โมงเย็น|(\\d{1,2})\\s*ทุ่ม|ตี\\s*(\\d{1,2})|(\\d{1,2})\\s*โมง)",
      ),
      (_, by, bai, morning, evening, thum, tee, plain) => {
        const n = Number(bai ?? morning ?? evening ?? thum ?? tee ?? plain);
        const h = bai
          ? hour(n, "pm")
          : morning
            ? n < 6
              ? n + 6
              : n
            : evening
              ? hour(n, "pm")
              : thum
                ? n + 18
                : tee
                  ? n
                  : n < 6
                    ? n + 12
                    : n;
        return at(h, 0, !!by);
      },
    ],
    [th("ตอน\\s*(?=\\d)"), " at "],
    [th("หลังจากนั้น|จากนั้น|แล้วก็|แล้ว"), " then "],
    [th("อยู่ที่นั่น|ที่นั่น"), " , there "],
    [th("ออกจาก|อยู่ที่|จาก"), " from "],
    [th("ไปกินข้าวที่|ไปเที่ยว|บอกทางไป|พาไป|อยากไป|ไป|ถึง|กลับ|แวะ|ที่"), " to "],
    [th("อยาก|ต้อง|หน่อย|ยังไง|อย่างไร|อยู่|ตอน|ครับ|ค่ะ|คะ|นะ|ขอ|ฉัน|ผม|เช้า|เย็น|ออก|บอกทาง"), " "],
  ],
};

const WORDS: Record<WorldLang, Words> = { id, vi, tl, th: thai };

/** Thai and Vietnamese show in their letters; Indonesian and Tagalog by two or more of their words. */
export function worldLang(text: string): WorldLang | null {
  if (/[฀-๿]/.test(text)) return "th";
  if (/[Ạ-ỹđĐơưƠƯ]/.test(text)) return "vi";
  const idHits = text.match(id.hits as RegExp)?.length ?? 0;
  const tlHits = text.match(tl.hits as RegExp)?.length ?? 0;
  if (Math.max(idHits, tlHits) < 2) return null;
  return idHits >= tlHits ? "id" : "tl";
}

export type WorldReading =
  | { departures: { stop: string | null; route: string | null } }
  | { english: string; arriveBy: boolean };

export function readWorld(lang: WorldLang, text: string): WorldReading {
  const words = WORDS[lang];
  // 10.30 is a time; a full stop ends a part of the trip like a comma.
  const t = text.replace(/(\d{1,2})\.(\d{2})(?!\d)/g, "$1:$2").replace(/\.(?!\d)/g, ",");
  if (words.next.test(t)) {
    const route = t.match(words.route)?.[1] ?? null;
    const stop = t.replace(words.stopGlue, " ").replace(/[,?]/g, " ").replace(/\s+/g, " ").trim();
    return { departures: { stop: stop || null, route } };
  }
  let english = ` ${t} `;
  for (const [re, to] of words.rules)
    english = typeof to === "string" ? english.replace(re, to) : english.replace(re, to);
  return { english, arriveBy: words.arrive.test(t) };
}
