/**
 * A YouBike ride in fare blocks (docs/design/feedback, idea 3). YouBike bills by the 30 minutes, a
 * started block counting as a whole one, so the ride's ring shows how far into its block it is, and
 * the rider gets a nudge 5 minutes before the next block starts.
 */
export const BLOCK_MS = 30 * 60_000;
export const NUDGE_MS = 25 * 60_000;

/** How many blocks the ride costs so far (at least one), and how far into the current one, 0–1. */
export function fareBlocks(elapsedMs: number): { blocks: number; share: number } {
  const t = Math.max(0, elapsedMs);
  return { blocks: Math.max(1, Math.ceil(t / BLOCK_MS)), share: (t % BLOCK_MS) / BLOCK_MS };
}

/**
 * Whether to nudge now: 25 minutes into a block that has not been nudged. `nudged` is how many
 * blocks have had theirs; returns the new count, or null when nothing is due.
 */
export function nudgeDue(elapsedMs: number, nudged: number): number | null {
  if (elapsedMs < 0) return null;
  const block = Math.floor(elapsedMs / BLOCK_MS);
  const into = elapsedMs - block * BLOCK_MS;
  return into >= NUDGE_MS && nudged <= block ? block + 1 : null;
}

/** "m:ss" under an hour, "h:mm:ss" after. */
export function rideClock(elapsedMs: number): string {
  const s = Math.max(0, Math.floor(elapsedMs / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}
