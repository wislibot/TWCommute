import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type InterestEvent, recordInterest, summarize, taipeiDay } from "./interest";

const base = { source: "settings", locale: "en", platform: "ios" } as const;
const ev = (e: Partial<InterestEvent> & Pick<InterestEvent, "event" | "first">): InterestEvent => ({ ...base, ...e });

describe("Pro interest", () => {
  it("keeps only the Taipei day", () => {
    expect(taipeiDay(new Date("2026-11-19T17:30:00Z"))).toBe("2026-11-20");
  });

  it("appends one JSON line per event, with no id or address", async () => {
    const path = join(await mkdtemp(join(tmpdir(), "interest-")), "i.jsonl");
    await recordInterest(ev({ event: "view", first: true }), path, new Date("2026-11-19T02:00:00Z"));
    const line = JSON.parse((await readFile(path, "utf8")).trim());
    expect(line).toEqual({ day: "2026-11-19", event: "view", first: true, ...base });
  });

  it("counts people at each step and skips bad lines", () => {
    const lines = [
      ev({ event: "view", first: true }),
      ev({ event: "view", first: false }),
      ev({ event: "view", first: true, source: "link", locale: "ja" }),
      ev({ event: "plan", plan: "yearly", first: true }),
      ev({ event: "fair", fair: "45", first: true }),
      ev({ event: "notify", plan: "yearly", first: true }),
    ].map((e) => JSON.stringify({ day: "2026-11-19", ...e }));
    const s = summarize([...lines, "not json", JSON.stringify({ event: "hack" })]);
    expect(s).toMatchObject({
      viewers: 2,
      viewersBySource: { settings: 1, link: 1 },
      choseAPlan: 1,
      notified: 1,
      notifyRate: 0.5,
      planWhenNotified: { yearly: 1 },
      fairPerMonth: { "45": 1 },
      byLocale: { en: 1, ja: 1 },
    });
  });
});
