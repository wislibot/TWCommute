/** ISO-8601 with +08:00 offset for Asia/Taipei (no DST), as the API expects. */
export function toTaipeiIso(d: Date): string {
  const shifted = new Date(d.getTime() + 8 * 3600_000);
  return `${shifted.toISOString().slice(0, 19)}+08:00`;
}

/** "HH:MM" as the next time it comes: today, or this evening for an hour that could be pm, or tomorrow. */
export function nextTime(hhmm: string, tomorrow: boolean, now = Date.now()): string {
  const day = (n: number) => toTaipeiIso(new Date(now + n * 86_400_000)).slice(0, 10);
  const [h = 0, m = 0] = hhmm.split(":").map(Number);
  const at = (n: number, hour: number) =>
    `${day(n)}T${String(hour).padStart(2, "0")}:${String(m).padStart(2, "0")}:00+08:00`;
  if (tomorrow) return at(1, h);
  return [at(0, h), ...(h < 12 ? [at(0, h + 12)] : []), at(1, h)].find((iso) => Date.parse(iso) > now) ?? at(1, h);
}
