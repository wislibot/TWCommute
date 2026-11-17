/**
 * TDX data calls actually made since start, per endpoint. Feed health cannot tell this: a bus or
 * map feed nobody is using runs, succeeds and skips the call. TDX bills per call, so this is the bill.
 */
export class TdxUsage {
  private readonly byPath = new Map<string, number>();
  private readonly since: number;

  constructor(private readonly now: () => number = Date.now) {
    this.since = now();
  }

  record(url: string): void {
    const path = new URL(url).pathname.replace(/^\/api\/basic/, "");
    this.byPath.set(path, (this.byPath.get(path) ?? 0) + 1);
  }

  snapshot(): { since: string; calls: number; perMinute: number; byPath: Record<string, number> } {
    const calls = [...this.byPath.values()].reduce((a, b) => a + b, 0);
    const minutes = Math.max((this.now() - this.since) / 60_000, 1 / 60);
    return {
      since: new Date(this.since).toISOString(),
      calls,
      perMinute: Math.round((calls / minutes) * 10) / 10,
      byPath: Object.fromEntries([...this.byPath].sort(([a], [b]) => a.localeCompare(b))),
    };
  }
}
