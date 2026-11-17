/**
 * English and Chinese names from Wikidata for OSM places tagged with a Wikidata item (free, no key):
 * "Hsinchu City God Temple" for 新竹都城隍廟, "NTHU" for 國立清華大學. Wikidata limits clients that
 * ask too fast, so this asks for 50 items at a time, one request a second, and waits when told to
 * (no maxlag: that is for bots that edit, and it refuses reads while the query servers lag).
 */
import type { WikidataNames } from "./places";

const API = "https://www.wikidata.org/w/api.php";
const BATCH = 50;
const ZH = ["zh-tw", "zh-hant"];

interface Entity {
  labels?: Record<string, { value: string }>;
  aliases?: Record<string, Array<{ value: string }>>;
}

export async function wikidataNames(
  ids: Iterable<string>,
  fetchFn: typeof fetch = fetch,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<Map<string, WikidataNames>> {
  const all = [...new Set([...ids].filter((id) => /^Q\d+$/.test(id)))];
  const out = new Map<string, WikidataNames>();
  for (let i = 0; i < all.length; i += BATCH) {
    if (i > 0) await wait(1000);
    const batch = all.slice(i, i + BATCH);
    const url = `${API}?action=wbgetentities&ids=${batch.join("|")}&props=labels|aliases&languages=en|${ZH.join("|")}&format=json`;
    let entities: Record<string, Entity> | undefined;
    for (let attempt = 0; !entities; attempt++) {
      const res = await fetchFn(url, { headers: { "User-Agent": "TWCommute-places/1.0 (transit app place search)" } });
      const body = await res.text();
      // Too many requests, or the servers are lagging: wait and ask again.
      const parsed = res.ok && body.startsWith("{") ? (JSON.parse(body) as { entities?: Record<string, Entity> }) : {};
      if (parsed.entities) entities = parsed.entities;
      else if (attempt === 5) throw new Error(`Wikidata keeps refusing (${res.status}): ${body.slice(0, 120)}`);
      else await wait(Number(res.headers.get("retry-after") ?? 0) * 1000 || 5000 * 2 ** attempt);
    }
    for (const [id, e] of Object.entries(entities)) {
      const en = e.labels?.en?.value ?? null;
      const alt = [
        ...(e.aliases?.en ?? []),
        ...ZH.flatMap((l) => [...(e.labels?.[l] ? [e.labels[l]] : []), ...(e.aliases?.[l] ?? [])]),
      ].map((a) => a.value);
      if (en || alt.length) out.set(id, { en, alt: [...new Set(alt)] });
    }
  }
  return out;
}
