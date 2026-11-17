import { describe, expect, it } from "vitest";
import { wikidataNames } from "./wikidata";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe("Wikidata names", () => {
  it("asks 50 items at a time and keeps the English label and the English and Chinese names", async () => {
    const urls: string[] = [];
    const ids = Array.from({ length: 51 }, (_, i) => `Q${i + 1}`);
    const fetchFn = (async (url: string) => {
      urls.push(url);
      return json({
        entities: {
          Q1: {
            labels: { en: { value: "National Tsing Hua University" }, "zh-tw": { value: "國立清華大學" } },
            aliases: { en: [{ value: "NTHU" }], "zh-hant": [{ value: "清大" }, { value: "國立清華大學" }] },
          },
          Q2: { labels: {} },
        },
      });
    }) as typeof fetch;
    const names = await wikidataNames([...ids, "Q1", "not-an-id"], fetchFn, async () => {});
    expect(urls).toHaveLength(2);
    expect(urls[0]).toContain(`ids=${ids.slice(0, 50).join("|")}&`);
    expect(names.get("Q1")).toEqual({ en: "National Tsing Hua University", alt: ["NTHU", "國立清華大學", "清大"] });
    expect(names.has("Q2")).toBe(false);
  });

  it("waits and asks again when Wikidata says too many requests", async () => {
    const waits: number[] = [];
    let calls = 0;
    const fetchFn = (async () =>
      ++calls === 1
        ? new Response("You are making too many requests to the API.", { status: 429, headers: { "retry-after": "3" } })
        : json({ entities: { Q7: { labels: { en: { value: "Hsinchu Zoo" } } } } })) as typeof fetch;
    const names = await wikidataNames(["Q7"], fetchFn, async (ms) => {
      waits.push(ms);
    });
    expect(waits).toEqual([3000]);
    expect(names.get("Q7")).toEqual({ en: "Hsinchu Zoo", alt: [] });
  });
});
