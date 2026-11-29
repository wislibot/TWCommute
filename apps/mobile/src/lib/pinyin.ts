import { customPinyin, pinyin } from "pinyin-pro";
import { SIMPLIFIED, TRADITIONAL } from "./t2s";

/** A piece of a string: one Han character with its reading, or a run of anything else. */
export interface RubySegment {
  text: string;
  reading?: string;
}

/** CJK ideographs (unified, extension A, compatibility, and the supplementary planes). */
const HAN = /[㐀-鿿豈-﫿]|[\ud840-\ud87f][\udc00-\udfff]/;

const toSimplified = new Map<string, string>();
{
  const t = Array.from(TRADITIONAL);
  const s = Array.from(SIMPLIFIED);
  t.forEach((c, i) => {
    toSimplified.set(c, s[i] ?? c);
  });
}

// Taiwan (MOE dictionary) readings where pinyin-pro follows the mainland standard. Keys are
// Simplified because that is what pinyin-pro reads.
customPinyin({ 星期: "xīng qí", 日期: "rì qí", 期间: "qí jiān", 还车: "huán chē", 可还: "kě huán", 借还: "jiè huán" });

export function hasHan(text: string): boolean {
  return HAN.test(text);
}

// ponytail: unbounded until it hits the cap, then cleared; names and labels repeat, so it stays small.
const cache = new Map<string, RubySegment[]>();

/**
 * Split text into Han characters with their pinyin (tone marks, no tone sandhi, as dictionaries and
 * station signs print it) and runs of other text. Traditional text is read through its Simplified
 * form, so pinyin-pro's word dictionary picks the right reading (火車 huǒchē, not huǒjū).
 */
export function rubySegments(text: string): RubySegment[] {
  const hit = cache.get(text);
  if (hit) return hit;
  const chars = Array.from(text);
  const readings = pinyin(chars.map((c) => toSimplified.get(c) ?? c).join(""), {
    type: "array",
    toneSandhi: false,
  });
  const segments: RubySegment[] = [];
  chars.forEach((c, i) => {
    if (HAN.test(c)) {
      segments.push({ text: c, reading: readings[i] });
      return;
    }
    const last = segments.at(-1);
    if (last && last.reading === undefined) last.text += c;
    else segments.push({ text: c });
  });
  if (cache.size > 2000) cache.clear();
  cache.set(text, segments);
  return segments;
}

/**
 * Whether a one-line ruby box got a new width and must find its cut again. The cut itself narrows a
 * box that is only as wide as its text, which is no new width (taken for one, it undid the cut and
 * made it again without end), so only two layouts of the same cells are compared.
 */
export function rubyWidthChanged(last: { shown: number; width: number }, shown: number, width: number): boolean {
  return last.shown === shown && Math.round(last.width) !== Math.round(width);
}
