import { appendFile } from "node:fs/promises";
import { Locale } from "@twc/contracts";
import { z } from "zod";

/**
 * One action on the Pro test sheet. Pro cannot be bought yet: the sheet only measures interest.
 * It records what was seen or chosen, never who: no IP, no device id, and only the day.
 */
export const InterestEvent = z.object({
  event: z.enum(["view", "plan", "fair", "notify"]),
  plan: z.enum(["yearly", "monthly", "trip"]).optional(),
  /** "What's fair per month?", in NT$; "90" means 90 or more. */
  fair: z.enum(["0", "30", "45", "60", "90"]).optional(),
  /** Settings, a stop or saved place past the free ones, or a link sent to testers. */
  source: z.enum(["settings", "stops", "places", "link"]),
  locale: Locale,
  platform: z.enum(["ios", "android"]),
  /** The first time this install did this, so people can be counted without an id. */
  first: z.boolean(),
});
export type InterestEvent = z.infer<typeof InterestEvent>;
type Row = InterestEvent & { day: string };

/** The calendar day in Taipei: the only time kept. */
export function taipeiDay(now: Date): string {
  return new Date(now.getTime() + 8 * 3_600_000).toISOString().slice(0, 10);
}

/** Append one event as a JSON line. */
export async function recordInterest(event: InterestEvent, path: string, now: Date): Promise<void> {
  await appendFile(path, `${JSON.stringify({ day: taipeiDay(now), ...event })}\n`);
}

const tally = (rows: Row[], key: (r: Row) => string | undefined) => {
  const out: Record<string, number> = {};
  for (const r of rows) {
    const k = key(r);
    if (k) out[k] = (out[k] ?? 0) + 1;
  }
  return out;
};

/** People (first-time events) at each step, what they chose, and the share who asked to be told. */
export function summarize(lines: string[]) {
  const rows = lines.flatMap((line) => {
    try {
      const row = JSON.parse(line) as Row;
      return InterestEvent.safeParse(row).success ? [row] : [];
    } catch {
      return [];
    }
  });
  const first = (event: InterestEvent["event"]) => rows.filter((r) => r.event === event && r.first);
  const viewers = first("view").length;
  const notified = first("notify");
  return {
    viewers,
    viewersBySource: tally(first("view"), (r) => r.source),
    choseAPlan: first("plan").length,
    notified: notified.length,
    notifyRate: viewers ? notified.length / viewers : 0,
    planWhenNotified: tally(notified, (r) => r.plan ?? "none"),
    fairPerMonth: tally(first("fair"), (r) => r.fair),
    byLocale: tally(first("view"), (r) => r.locale),
    byPlatform: tally(first("view"), (r) => r.platform),
  };
}
