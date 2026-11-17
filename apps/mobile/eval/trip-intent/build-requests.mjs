// Writes requests.jsonl: 100 spoken-style requests with the fields a planner needs.
// Places and times are lists of acceptable answers. Even ids are the held-out test half.
import { writeFileSync } from "node:fs";

const T = (to, o = {}) => ({ intent: "trip", to, ...o });
const D = (o = {}) => ({ intent: "departures", ...o });
const O = { intent: "other" };
const via = (place, stay = null) => ({ place, stay });

const zoo = ["新竹動物園", "動物園"];
const bigCity = ["巨城", "巨城購物中心"];
const station = ["新竹火車站", "新竹車站", "新竹站"];
const hsr = ["高鐵新竹站", "新竹高鐵站", "高鐵站"];
const temple = ["城隍廟", "新竹城隍廟"];
const park = ["科學園區", "新竹科學園區", "園區", "竹科"];

const rows = [
  // zh-TW
  ["zh-TW", "我要去新竹動物園", T(zoo)],
  ["zh-TW", "帶我去巨城", T(bigCity)],
  ["zh-TW", "怎麼去清大", T(["清大", "清華大學", "國立清華大學"])],
  ["zh-TW", "從新竹火車站到交大", T(["交大", "陽明交大"], { from: station })],
  ["zh-TW", "我想從竹北去城隍廟", T(temple, { from: ["竹北"] })],
  ["zh-TW", "明天早上八點從高鐵新竹站去科學園區", T(park, { from: hsr, time: "08:00", tomorrow: true })],
  ["zh-TW", "九點前要到新竹市政府", T(["新竹市政府", "市政府"], { time: "09:00", arrive_by: true })],
  ["zh-TW", "下午三點出發去十八尖山", T(["十八尖山"], { time: "15:00" })],
  ["zh-TW", "先去城隍廟待一個小時再去動物園", T(zoo, { vias: [via(temple, 60)] })],
  ["zh-TW", "我想先到東門城逛30分鐘然後去巨城吃飯", T(bigCity, { vias: [via(["東門城"], 30)] })],
  [
    "zh-TW",
    "從新竹車站出發 先去城隍廟待兩個小時 然後去南寮漁港",
    T(["南寮漁港", "南寮"], { from: station, vias: [via(temple, 120)] }),
  ],
  ["zh-TW", "去竹北火車站", T(["竹北火車站", "竹北站"])],
  ["zh-TW", "嗯那個我要去馬偕醫院", T(["馬偕醫院", "新竹馬偕醫院"])],
  ["zh-TW", "1路公車下一班幾點", D({ route: "1" })],
  ["zh-TW", "附近的公車什麼時候來", D()],
  ["zh-TW", "清大的2路公車還要多久", D({ stop: ["清大"], route: "2" })],
  ["zh-TW", "新竹火車站下一班火車幾點", D({ stop: station })],
  ["zh-TW", "晚上七點半要到遠百", T(["遠百", "新竹遠百"], { time: "19:30", arrive_by: true })],
  ["zh-TW", "不是巨城 是去新竹SOGO", T(["新竹SOGO", "SOGO"])],
  ["zh-TW", "從這裡去新竹之心", T(["新竹之心"])],
  ["zh-TW", "我在交大 要去高鐵站", T(hsr, { from: ["交大"] })],
  ["zh-TW", "明天下午兩點去內灣", T(["內灣"], { time: "14:00", tomorrow: true })],
  ["zh-TW", "去竹東 在竹東待三小時再去北埔", T(["北埔"], { vias: [via(["竹東"], 180)] })],
  ["zh-TW", "早上8點15分從竹北出發到新竹科學園區", T(park, { from: ["竹北"], time: "08:15" })],
  ["zh-TW", "先去玻璃工藝博物館 再去新竹公園", T(["新竹公園"], { vias: [via(["玻璃工藝博物館"])] })],
  ["zh-TW", "今天天氣怎麼樣", O],
  ["zh-TW", "到護城河怎麼走", T(["護城河"])],
  ["zh-TW", "去關新路", T(["關新路"])],
  ["zh-TW", "幫我規劃從湖口到香山的路線", T(["香山"], { from: ["湖口"] })],
  ["zh-TW", "十點以前到台大醫院新竹分院", T(["台大醫院新竹分院", "台大新竹分院"], { time: "10:00", arrive_by: true })],
  ["zh-TW", "先去金山街吃早餐四十分鐘 再去園區上班", T(park, { vias: [via(["金山街"], 40)] })],
  ["zh-TW", "我想坐公車去北大路", T(["北大路"])],
  ["zh-TW", "高鐵新竹站的182下一班", D({ stop: hsr, route: "182" })],
  ["zh-TW", "等一下要去新竹縣政府", T(["新竹縣政府", "縣政府"])],
  ["zh-TW", "從巨城到城隍廟 中間在東門城停半小時", T(temple, { from: bigCity, vias: [via(["東門城"], 30)] })],
  ["zh-TW", "明天晚上六點前到新豐", T(["新豐"], { time: "18:00", tomorrow: true, arrive_by: true })],
  ["zh-TW", "有沒有比較便宜的方法去竹北", T(["竹北"])],
  ["zh-TW", "去十八尖山然後去清大再去巨城", T(bigCity, { vias: [via(["十八尖山"]), via(["清大"])] })],
  ["zh-TW", "推薦我好吃的餐廳", O],
  ["zh-TW", "中午12點從清大出發去南寮漁港", T(["南寮漁港", "南寮"], { from: ["清大"], time: "12:00" })],
  // en
  ["en", "take me to Hsinchu Zoo", T(["Hsinchu Zoo"])],
  ["en", "how do I get to Tsing Hua University", T(["Tsing Hua University", "National Tsing Hua University"])],
  ["en", "from Hsinchu Station to Big City mall", T(["Big City mall", "Big City"], { from: ["Hsinchu Station"] })],
  [
    "en",
    "I need to be at the science park by 9 am",
    T(["science park", "Hsinchu Science Park"], { time: "09:00", arrive_by: true }),
  ],
  ["en", "leave at 3 pm for the City God Temple", T(["City God Temple"], { time: "15:00" })],
  [
    "en",
    "tomorrow at 8:30 from Zhubei to the high speed rail station",
    T(["high speed rail station", "HSR station"], { from: ["Zhubei"], time: ["08:30", "20:30"], tomorrow: true }),
  ],
  [
    "en",
    "go to the City God Temple for an hour then Hsinchu Zoo",
    T(["Hsinchu Zoo"], { vias: [via(["City God Temple"], 60)] }),
  ],
  ["en", "when's the next bus", D()],
  ["en", "when does the next number 1 bus come", D({ route: "1" })],
  ["en", "next train at Hsinchu Station", D({ stop: ["Hsinchu Station"] })],
  ["en", "um I want to go to Nanliao Harbor", T(["Nanliao Harbor", "Nanliao Fishing Harbor"])],
  [
    "en",
    "get me to Mackay hospital by 7:30 pm",
    T(["Mackay hospital", "MacKay Memorial Hospital"], { time: "19:30", arrive_by: true }),
  ],
  ["en", "directions to Eighteen Peaks Mountain", T(["Eighteen Peaks Mountain", "Eighteen Peaks"])],
  ["en", "from NYCU to Hsinchu Station", T(["Hsinchu Station"], { from: ["NYCU"] })],
  [
    "en",
    "stop at East Gate for 30 minutes on the way to Big City",
    T(["Big City"], { vias: [via(["East Gate"], 30)] }),
  ],
  ["en", "I'm at Tsing Hua going to Zhubei Station", T(["Zhubei Station"], { from: ["Tsing Hua"] })],
  ["en", "what's the weather like", O],
  ["en", "Neiwan tomorrow at 10", T(["Neiwan"], { time: ["10:00", "22:00"], tomorrow: true })],
  [
    "en",
    "I want to visit the Glass Museum then the City God Temple then go to Hsinchu Station",
    T(["Hsinchu Station"], { vias: [via(["Glass Museum"]), via(["City God Temple"])] }),
  ],
  [
    "en",
    "how long until bus 182 at the HSR station",
    D({ stop: ["HSR station", "high speed rail station"], route: "182" }),
  ],
  ["en", "route from Hukou to Xiangshan", T(["Xiangshan"], { from: ["Hukou"] })],
  ["en", "go to the Hsinchu City Government", T(["Hsinchu City Government", "City Government"])],
  [
    "en",
    "I have to arrive at Zhudong by 6 tomorrow evening",
    T(["Zhudong"], { time: "18:00", tomorrow: true, arrive_by: true }),
  ],
  ["en", "head to SOGO", T(["SOGO", "Hsinchu SOGO"])],
  [
    "en",
    "actually not Big City take me to the Far Eastern department store",
    T(["Far Eastern department store", "Far Eastern"]),
  ],
  ["en", "from here to the moat", T(["moat"])],
  ["en", "Hsinchu Park please", T(["Hsinchu Park"])],
  [
    "en",
    "leave Zhubei at 7:15 am for the Science Park",
    T(["Science Park", "Hsinchu Science Park"], { from: ["Zhubei"], time: "07:15" }),
  ],
  ["en", "find me a good place for dinner", O],
  ["en", "go to Beipu staying two hours in Zhudong first", T(["Beipu"], { vias: [via(["Zhudong"], 120)] })],
  // ja
  ["ja", "新竹動物園に行きたい", T(zoo)],
  ["ja", "新竹駅から清華大学まで", T(["清華大学", "清華大學"], { from: ["新竹駅"] })],
  ["ja", "城隍廟への行き方を教えて", T(temple)],
  [
    "ja",
    "明日の朝9時に高鉄新竹駅から竹北へ",
    T(["竹北"], { from: ["高鉄新竹駅", "高鐵新竹駅", "新竹高鉄駅"], time: "09:00", tomorrow: true }),
  ],
  ["ja", "午後3時までに巨城に着きたい", T(bigCity, { time: "15:00", arrive_by: true })],
  ["ja", "城隍廟で1時間過ごしてから動物園へ", T(zoo, { vias: [via(temple, 60)] })],
  ["ja", "次のバスはいつ", D()],
  ["ja", "新竹駅の次の電車は何時", D({ stop: ["新竹駅"] })],
  ["ja", "南寮漁港に行って", T(["南寮漁港"])],
  ["ja", "十八尖山へ行きたいです", T(["十八尖山"])],
  ["ja", "今日の天気は", O],
  ["ja", "夜7時に交通大学から新竹駅へ", T(["新竹駅"], { from: ["交通大学", "陽明交通大学"], time: "19:00" })],
  ["ja", "東門城に30分寄ってから巨城へ", T(bigCity, { vias: [via(["東門城"], 30)] })],
  ["ja", "内湾へ行く方法", T(["内湾", "內灣"])],
  ["ja", "1番のバスは次いつ来ますか", D({ route: "1" })],
  // ko
  ["ko", "신주 동물원에 가고 싶어", T(["신주 동물원", "신주동물원"])],
  ["ko", "신주역에서 칭화대학교까지", T(["칭화대학교", "칭화대"], { from: ["신주역"] })],
  ["ko", "성황묘 가는 방법 알려줘", T(["성황묘"])],
  [
    "ko",
    "내일 아침 8시에 주베이에서 과학단지로",
    T(["과학단지", "신주 과학단지"], { from: ["주베이"], time: "08:00", tomorrow: true }),
  ],
  ["ko", "오후 3시까지 빅시티에 도착해야 해", T(["빅시티"], { time: "15:00", arrive_by: true })],
  ["ko", "성황묘에서 한 시간 있다가 동물원으로", T(["동물원"], { vias: [via(["성황묘"], 60)] })],
  ["ko", "다음 버스 언제 와", D()],
  ["ko", "신주역 다음 기차 몇 시야", D({ stop: ["신주역"] })],
  ["ko", "난랴오 항구로 가줘", T(["난랴오 항구", "난랴오항"])],
  ["ko", "오늘 날씨 어때", O],
  [
    "ko",
    "저녁 7시에 신주역에서 고속철도역으로",
    T(["고속철도역", "고속철도 신주역"], { from: ["신주역"], time: "19:00" }),
  ],
  ["ko", "동문성에 30분 들렀다가 빅시티로", T(["빅시티"], { vias: [via(["동문성"], 30)] })],
  ["ko", "1번 버스 다음 차 언제야", D({ route: "1" })],
  ["ko", "십팔첨산에 가고 싶어요", T(["십팔첨산"])],
  ["ko", "주베이역까지 어떻게 가", T(["주베이역", "주베이"])],
];

const lines = rows.map(([lang, text, e], i) => {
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
  return JSON.stringify({ id: i + 1, lang, split: (i + 1) % 2 === 0 ? "test" : "dev", text, expect });
});
writeFileSync(new URL("./requests.jsonl", import.meta.url), `${lines.join("\n")}\n`);
console.log(lines.length, "requests");
