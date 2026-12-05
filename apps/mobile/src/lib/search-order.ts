/**
 * A place and a bus stop named after it ("National Palace Museum"): the place is where the rider is
 * going, the stop is one way to get there. So the place moves up to stand before its stop. Everything
 * else keeps the order the server gave. A station is itself the place, and stays where it is.
 */
export function placesFirst<T extends { kind: string; name: string }>(results: readonly T[]): T[] {
  const out = [...results];
  for (const place of results) {
    if (place.kind !== "place") continue;
    const stop = out.findIndex((r) => r.kind === "stop" && r.name === place.name);
    const at = out.indexOf(place);
    if (stop >= 0 && stop < at) out.splice(stop, 0, ...out.splice(at, 1));
  }
  return out;
}
