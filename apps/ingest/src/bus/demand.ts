import { cityFromUid } from "@twc/fares";

/** The ETA feed a stop's ETAs come from: its city, or InterCity for 公路客運 stops (THB…). */
export function feedOfStop(stopUid: string): string | null {
  const local = stopUid.includes(":") ? stopUid.slice(stopUid.indexOf(":") + 1) : stopUid;
  if (/^THB/i.test(local)) return "InterCity";
  return cityFromUid(local);
}

/**
 * Which bus ETA feeds riders asked about lately. TDX charges per call, so a TDX-backed feed is
 * polled only while someone used it in the last `idleMs`; the first question about a quiet feed
 * wakes its poll. `idleMs` 0 polls always.
 */
export class BusDemand {
  private lastAsked = new Map<string, number>();
  private wake: (feed: string) => void = () => {};

  constructor(
    private readonly idleMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  onWake(cb: (feed: string) => void): void {
    this.wake = cb;
  }

  /** A rider asked about this stop. */
  touch(stopUid: string): void {
    const feed = feedOfStop(stopUid);
    if (feed) this.touchFeed(feed);
  }

  /** A rider wants this feed (a city's buses on the map, or "TRA"). */
  touchFeed(feed: string): void {
    const wasActive = this.isActive(feed);
    this.lastAsked.set(feed, this.now());
    if (!wasActive) this.wake(feed);
  }

  isActive(feed: string): boolean {
    if (this.idleMs === 0) return true;
    const last = this.lastAsked.get(feed);
    return last !== undefined && this.now() - last < this.idleMs;
  }
}
