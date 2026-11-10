import type { HealthRegistry } from "./health";

export interface Logger {
  info(obj: object, msg?: string): void;
  warn(obj: object, msg?: string): void;
  error(obj: object, msg?: string): void;
}

export interface Job {
  name: string;
  intervalMs: number;
  run: () => Promise<void>;
}

/** First retry after a failed run; doubles per consecutive failure, capped at the job interval. */
export const RETRY_BASE_MS = 60_000;

/**
 * Delay before a job's next run. After a success: the rest of the interval. After failures: a
 * backoff of 60 s, 120 s, 240 s… so a 12-hour route-list job is not left empty for 12 hours by
 * one failed request, but never retried more often than its own interval.
 */
export function nextDelayMs(intervalMs: number, elapsedMs: number, consecutiveFailures: number): number {
  const wait =
    consecutiveFailures > 0
      ? Math.min(intervalMs, RETRY_BASE_MS * 2 ** Math.min(consecutiveFailures - 1, 20))
      : intervalMs;
  return Math.max(0, wait - elapsedMs);
}

/**
 * Runs jobs on fixed intervals. A job never overlaps itself; a slow run delays the next one
 * instead of piling up requests against TDX. Failed runs are retried sooner (`nextDelayMs`).
 */
export class Scheduler {
  /** The pending timer of each job. */
  private timers = new Map<string, NodeJS.Timeout>();
  /** Run a job now (see `trigger`). */
  private runNow = new Map<string, () => void>();
  private stopped = false;

  constructor(
    private readonly health: HealthRegistry,
    private readonly log: Logger,
  ) {}

  add(job: Job, initialDelayMs = 0): void {
    this.health.register(job.name, job.intervalMs);
    let failures = 0;
    let running = false;
    let again = false;
    const tick = async () => {
      if (this.stopped) return;
      if (running) {
        again = true;
        return;
      }
      running = true;
      const started = Date.now();
      try {
        await job.run();
        failures = 0;
        this.health.success(job.name);
      } catch (err) {
        failures++;
        this.health.failure(job.name, err);
        this.log.warn({ job: job.name, failures, err: (err as Error).message }, "job failed");
      }
      running = false;
      if (this.stopped) return;
      const delay = again ? 0 : nextDelayMs(job.intervalMs, Date.now() - started, failures);
      again = false;
      this.timers.set(job.name, setTimeout(tick, delay));
    };
    this.runNow.set(job.name, () => {
      clearTimeout(this.timers.get(job.name));
      void tick();
    });
    this.timers.set(job.name, setTimeout(tick, initialDelayMs));
  }

  /** Run a job now instead of at its next turn; a run in progress is followed by one more. */
  trigger(name: string): void {
    if (!this.stopped) this.runNow.get(name)?.();
  }

  stop(): void {
    this.stopped = true;
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
  }
}
