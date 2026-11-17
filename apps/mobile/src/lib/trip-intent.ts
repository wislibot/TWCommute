/**
 * What a spoken request asks for, read on the phone with no model and no network: a trip (where
 * from, where to, stops with how long at each, a time) or the next departures (at which stop, on
 * which route). Place names come back as said; the app's search turns them into places.
 * Scored by eval/trip-intent (node eval/trip-intent/score.mjs).
 */

export interface TripIntent {
  intent: "trip" | "departures" | "other";
  from: string | null;
  to: string | null;
  vias: { place: string; stay: number | null }[];
  /** "HH:MM", 24-hour, Taiwan time; null for now. */
  time: string | null;
  tomorrow: boolean;
  arrive_by: boolean;
  stop: string | null;
  route: string | null;
}

import { readWorld, type WorldLang, worldLang } from "./trip-words";

type Lang = "zh" | "en" | "ja" | "ko" | WorldLang;

const blank = (): TripIntent => ({
  intent: "other",
  from: null,
  to: null,
  vias: [],
  time: null,
  tomorrow: false,
  arrive_by: false,
  stop: null,
  route: null,
});

export function detectLang(text: string): Lang {
  // Before the Chinese check: these riders name places in Chinese too ("Aku mau ke 巨城").
  const world = worldLang(text);
  if (world) return world;
  if (/[가-힯]/.test(text)) return "ko";
  if (/[぀-ヿ]/.test(text)) return "ja";
  if (/[一-鿿]/.test(text)) return "zh";
  return "en";
}

const CN: Record<string, number> = { 零: 0, 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
/** 8, 八, 十二, 二十, 四十 */
function num(s: string): number {
  if (/^\d+$/.test(s)) return Number(s);
  const [tens, ones] = s.split("十");
  if (ones === undefined) return CN[s] ?? Number.NaN;
  return (tens ? (CN[tens] ?? 0) : 1) * 10 + (ones ? (CN[ones] ?? 0) : 0);
}
const KO: Record<string, number> = { 한: 1, 두: 2, 세: 3, 네: 4, 다섯: 5 };
const EN: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5 };

const PM = /下午|晚上|午後|夜|夕方|오후|저녁|밤|pm|p\.m\.|evening|afternoon|tonight|night/i;
function clock(hour: number, minute: number, marker: string | undefined): string {
  let h = hour;
  if (marker && PM.test(marker) && h < 12) h += 12;
  return `${String(h).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/** Pulls the first match out of the text: [match or null, text without it]. */
function take(text: string, re: RegExp): [RegExpMatchArray | null, string] {
  const m = text.match(re);
  return m ? [m, `${text.slice(0, m.index)} ${text.slice((m.index ?? 0) + m[0].length)}`] : [null, text];
}

const clean = (s: string) => s.replace(/\s+/g, " ").trim();

/** Places in order; repeats of the same place merge (去竹東 在竹東待三小時). Last one is the destination. */
function finish(r: TripIntent, places: { place: string; stay: number | null; via?: boolean }[]): TripIntent {
  const list: { place: string; stay: number | null; via?: boolean }[] = [];
  for (const p of places) {
    if (!p.place) continue;
    const prev = list[list.length - 1];
    if (prev && prev.place === p.place) prev.stay = prev.stay ?? p.stay;
    else list.push({ ...p });
  }
  // An explicit stop on the way (中間在X停, on the way to) goes before the destination.
  const explicit = list.filter((p) => p.via);
  const rest = list.filter((p) => !p.via);
  const to = rest.pop() ?? explicit.pop();
  if (!to) return { ...r, intent: "other" };
  return {
    ...r,
    intent: "trip",
    to: to.place,
    vias: [...rest, ...explicit].map(({ place, stay }) => ({ place, stay })),
  };
}

// ---- Chinese -----------------------------------------------------------------------------------

const ZH_N = "(?:\\d{1,3}|[一二兩三四五六七八九十]{1,3})";
const ZH_DURATION = new RegExp(`(${ZH_N})\\s*個?\\s*(?:小時|鐘頭)(半)?|(半)\\s*個?\\s*小時|(${ZH_N})\\s*分鐘`);
function zhStay(m: RegExpMatchArray): number {
  if (m[3]) return 30;
  if (m[4]) return num(m[4]);
  return num(m[1] as string) * 60 + (m[2] ? 30 : 0);
}

function zh(input: string): TripIntent {
  const r = blank();
  let t = input;
  r.tomorrow = /明天/.test(t);
  t = t.replace(/明天|今天|等一下|待會/g, " ");
  const [tm, t2] = take(
    t,
    new RegExp(`(早上|上午|中午|下午|晚上)?\\s*(${ZH_N})\\s*點\\s*(?:(半)|(${ZH_N})\\s*分)?\\s*(以前|之前|前)?`),
  );
  if (tm) {
    r.time = clock(num(tm[2] as string), tm[3] ? 30 : tm[4] ? num(tm[4]) : 0, tm[1]);
    r.arrive_by = !!tm[5] || /^\s*要?到/.test(t.slice((tm.index ?? 0) + tm[0].length));
    t = t2;
  }

  if (/下一班|什麼時候來|還要多久|多久來|幾點來/.test(t)) {
    r.intent = "departures";
    const [rm, t3] = take(t, /(\d+)\s*路|的\s*(\d+)|(\d+)\s*號/);
    if (rm) r.route = rm[1] ?? rm[2] ?? rm[3] ?? null;
    const stop = clean(t3.split(/的|下一班|還要|什麼時候/)[0] as string).replace(/(公車|火車|客運)$/, "");
    r.stop = stop && !/^(附近|這裡|這邊)$/.test(stop) ? stop : null;
    return r;
  }
  if (!/去|到|往|從|前往|我在/.test(t)) return r;

  t = t
    .replace(/^.*不是[^是]*是/, "")
    .replace(
      /嗯|那個|呃|欸|我要|我想|帶我|幫我規劃|幫我|請|有沒有比較便宜的方法|坐公車|搭公車|怎麼走|怎麼|的路線|路線/g,
      " ",
    );
  const [fm, t4] = take(t, /(?:從|我在)\s*(.+?)(?=出發|到|去|要|\s|$)/);
  if (fm) {
    const from = clean(fm[1] as string);
    r.from = /^(這裡|這邊|家裡)$/.test(from) ? null : from;
    t = t4.replace(/^\s*出發/, " ");
  }
  const places = t.split(/然後|接著|之後|再|，|,|\s+|出發/).map((seg) => {
    const via = /^中間/.test(seg);
    let s = seg.replace(/^中間/, "");
    let stay: number | null = null;
    const [dm, rest] = take(s, ZH_DURATION);
    if (dm) {
      stay = zhStay(dm);
      s = rest;
    }
    s = clean(s)
      .replace(/^(先|就|要)?\s*(去|到|往|在|前往)\s*/, "")
      .replace(/(待|逛|停|玩|吃早餐|吃午餐|吃晚餐|吃飯|上班|上課|看看|走走)+\s*$/, "")
      .replace(/\s+/g, "");
    return { place: s, stay, via };
  });
  return finish(r, places);
}

// ---- English -----------------------------------------------------------------------------------

const EN_DURATION =
  /\b(?:for\s+)?(?:(half)\s+an?\s+hour|(\d+|an?|one|two|three|four|five)\s+(hours?|minutes?|mins?))\b/i;
function enStay(m: RegExpMatchArray): number {
  if (m[1]) return 30;
  const n = Number(m[2]) || EN[(m[2] as string).toLowerCase()] || 0;
  return /^h/i.test(m[3] as string) ? n * 60 : n;
}
const enPlace = (s: string) =>
  clean(s)
    .replace(/^(the|um|uh)\s+/i, "")
    .replace(/\s+(please|first)$/i, "")
    .trim();

function en(input: string): TripIntent {
  const r = blank();
  let t = ` ${input.replace(/[?.!]/g, " ")} `;
  r.tomorrow = /\btomorrow\b/i.test(t);
  // The first number that is a time ("at 9", "9:30", "9 pm"), not a count ("for 30 minutes").
  const tm = [
    ...t.matchAll(
      /\b(at|by|before)?\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?(?:\s+tomorrow)?(?:\s+(morning|evening|afternoon|tonight|night))?(?=\s)/gi,
    ),
  ].find((m) => m[1] || m[3] || m[4]);
  if (tm) {
    r.time = clock(Number(tm[2]), Number(tm[3] ?? 0), tm[4] ?? tm[5]);
    r.arrive_by = /by|before/i.test(tm[1] ?? "");
    t = `${t.slice(0, tm.index)} ${t.slice((tm.index ?? 0) + tm[0].length)}`;
  }
  t = t.replace(/\btomorrow\b/gi, " ");

  if (/\bnext\s+(bus|train)\b|\bhow long until\b|\bwhen('s| does| is)\b.*\b(bus|train)\b/i.test(t)) {
    r.intent = "departures";
    const [rm, t3] = take(t, /\b(?:number|bus|route|no\.?)\s*(\d+)\b/i);
    if (rm) r.route = rm[1] ?? null;
    const at = t3.match(/\bat\s+(.+?)\s*$/i);
    r.stop = at ? enPlace(at[1] as string) : null;
    return r;
  }
  if (!/\b(to|from|go|head|get|visit|directions|take|leave|arrive|please)\b/i.test(t)) return r;

  t = t
    .replace(/^.*\bnot\b.*?(?=\b(take me to|go to|head to)\b)/i, " ")
    .replace(/\b(um|uh|so|okay|actually)\b/gi, " ")
    .replace(/\b(i('m| am)\s+at)\s+(.+?)\s+going to\b/i, " from $3 to ")
    .replace(/\bleave\s+for\b/i, " to ")
    .replace(/\bleave\s+(?!for\b)(.+?)\s+for\b/i, " from $1 to ");
  const [fm, t4] = take(t, /\bfrom\s+(.+?)(?=\s+to\b|,|$)/i);
  if (fm) {
    const from = enPlace(fm[1] as string);
    r.from = /^(here|home)$/i.test(from) ? null : from;
    t = t4;
  }
  const places: { place: string; stay: number | null; via?: boolean }[] = [];
  // "go to Beipu staying two hours in Zhudong first"
  const first = t.match(/\bstaying\s+(.+?)\s+in\s+(.+?)\s+first\b/i);
  if (first) {
    const dm = ` for ${first[1]} `.match(EN_DURATION);
    places.push({ place: enPlace(first[2] as string), stay: dm ? enStay(dm) : null, via: true });
    t = t.replace(first[0], " ");
  }
  t = t.replace(/\bon the way to\b/i, " then ");
  for (const seg of t.split(/\bthen\b|,/i)) {
    let s = seg;
    let stay: number | null = null;
    const [dm, rest] = take(s, EN_DURATION);
    if (dm) {
      stay = enStay(dm);
      s = rest;
    }
    s = s.replace(
      /\b(take me to|how do i get to|directions to|route|i want to go to|i want to visit|i need to be at|i have to arrive at|get me to|go to|head to|stop at|stay at|staying|stay|visit|go|to)\b/gi,
      " ",
    );
    const place = enPlace(s);
    if (!place) continue;
    // "then stay there for an hour": the stay belongs to the place before.
    if (/^there$/i.test(place)) {
      const prev = places[places.length - 1];
      if (prev) prev.stay = prev.stay ?? stay;
      continue;
    }
    places.push({ place, stay });
  }
  return finish(r, places);
}

// ---- Japanese ----------------------------------------------------------------------------------

function ja(input: string): TripIntent {
  const r = blank();
  let t = input;
  r.tomorrow = /明日/.test(t);
  t = t.replace(/(明日|今日)の?/g, " ");
  const [tm, t2] = take(
    t,
    /(朝|午前|午後|夜|夕方)?\s*(\d{1,2})\s*時(?!間)\s*(?:(半)|(\d{1,2})\s*分)?\s*(までに|まで|前に)?\s*に?/,
  );
  if (tm) {
    r.time = clock(Number(tm[2]), tm[3] ? 30 : Number(tm[4] ?? 0), tm[1]);
    r.arrive_by = !!tm[5] || /着きたい|到着/.test(t);
    t = t2;
  }
  if (/次の(バス|電車)|次いつ|何時に来/.test(t)) {
    r.intent = "departures";
    const [rm, t3] = take(t, /(\d+)\s*番/);
    if (rm) r.route = rm[1] ?? null;
    const stop = clean(t3.split(/の次|は次|次の/)[0] as string).replace(/の?(バス|電車)$/, "");
    r.stop = stop || null;
    return r;
  }
  if (!/へ|まで|から|行|寄っ|着/.test(t)) return r;
  const [fm, t4] = take(t, /^\s*(.+?)(?<!て)から/);
  if (fm) {
    r.from = clean(fm[1] as string);
    t = t4;
  }
  const places = t.split(/てから|それから|その後/).map((seg) => {
    let s = seg;
    let stay: number | null = null;
    const [dm, rest] = take(s, /(\d+)\s*時間(半)?|(\d+)\s*分/);
    if (dm) {
      stay = dm[3] ? Number(dm[3]) : Number(dm[1]) * 60 + (dm[2] ? 30 : 0);
      s = rest;
    }
    s = clean(s)
      .replace(/(過ごし|寄っ)\s*$/, "")
      .replace(
        /(に行きたい(です)?|へ行きたい(です)?|に行って|への行き方を教えて|への行き方|へ行く方法|に着きたい|へ|まで|に|で)\s*$/,
        "",
      )
      .replace(/\s+/g, "");
    return { place: s, stay };
  });
  return finish(r, places);
}

// ---- Korean ------------------------------------------------------------------------------------

function ko(input: string): TripIntent {
  const r = blank();
  let t = input;
  r.tomorrow = /내일/.test(t);
  t = t.replace(/내일|오늘/g, " ");
  const [tm, t2] = take(t, /(아침|오전|오후|저녁|밤)?\s*(\d{1,2})\s*시(?!간)\s*(?:(반)|(\d{1,2})\s*분)?\s*(까지|에)?/);
  if (tm) {
    r.time = clock(Number(tm[2]), tm[3] ? 30 : Number(tm[4] ?? 0), tm[1]);
    r.arrive_by = tm[5] === "까지" || /도착/.test(t);
    t = t2;
  }
  if (/다음\s*(버스|기차|차)|언제\s*와|언제야|몇\s*시야/.test(t)) {
    r.intent = "departures";
    const [rm, t3] = take(t, /(\d+)\s*번/);
    if (rm) r.route = rm[1] ?? null;
    const stop = clean(t3.split(/다음/)[0] as string)
      .replace(/(버스|기차)$/, "")
      .trim();
    r.stop = stop || null;
    return r;
  }
  if (!/에서|까지|로|가고|가는|가줘|가$|도착/.test(t)) return r;
  const places: { place: string; stay: number | null }[] = [];
  const segs = t.split(/다가|고 나서|그 다음/);
  segs.forEach((seg, i) => {
    let s = seg;
    let stay: number | null = null;
    const [dm, rest] = take(s, /(\d+|한|두|세|네|다섯)\s*시간(\s*반)?|(\d+)\s*분/);
    if (dm) {
      stay = dm[3] ? Number(dm[3]) : (Number(dm[1]) || KO[dm[1] as string] || 0) * 60 + (dm[2] ? 30 : 0);
      s = rest;
    }
    if (i === segs.length - 1) {
      const fm = s.match(/^\s*(.+?)에서\s+(.+)$/);
      if (fm) {
        r.from = clean(fm[1] as string);
        s = fm[2] as string;
      }
    }
    s = clean(s)
      .replace(/(있|들렀|머물)\s*$/, "")
      .replace(
        /(에 가고 싶어(요)?|가는 방법 알려줘|까지 어떻게 가|에 도착해야 해|으로 가줘|로 가줘|으로|로|까지|에서|에)\s*$/,
        "",
      )
      .trim();
    places.push({ place: s, stay });
  });
  return finish(r, places);
}

export function parseTripIntent(text: string): TripIntent {
  // NFKC turns full-width ？！ into ?!; speech recognition adds them, and they are never part of a name.
  const t = text
    .normalize("NFKC")
    .replace(/[?!。;]/g, " ")
    .trim();
  const lang = detectLang(t);
  if (lang === "id" || lang === "vi" || lang === "tl" || lang === "th") {
    const read = readWorld(lang, t);
    if ("departures" in read) return { ...blank(), intent: "departures", ...read.departures };
    const r = en(read.english);
    return { ...r, arrive_by: r.arrive_by || (r.time != null && read.arriveBy) };
  }
  return lang === "zh" ? zh(t) : lang === "en" ? en(t) : lang === "ja" ? ja(t) : ko(t);
}
