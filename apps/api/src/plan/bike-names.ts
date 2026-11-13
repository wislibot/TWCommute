import type { DockInfo, Itinerary, LegPlace, Locale } from "@twc/contracts";
import type { IngestClient } from "../lib/ingest-client";

/** How far a station may be from where OTP puts it and still be the same station. */
const SAME_STATION_METERS = 40;

/** OTP scopes GBFS ids by network (`youbike2:TPE500101001`); ingest uses the TDX StationUID alone. */
const bare = (id: string) => id.slice(id.indexOf(":") + 1);

/**
 * YouBike station names in the rider's language. OTP reads one GBFS language (Chinese), so for
 * other locales each station on the trip is looked up in ingest, which has TDX's English names.
 * Japanese and Korean get English: TDX has no names in those. Names stay Chinese if ingest is down.
 */
export async function localizeBikeNames(
  itineraries: Itinerary[],
  locale: Locale | undefined,
  ingest: Pick<IngestClient, "bikesNearby">,
): Promise<Itinerary[]> {
  if (!locale || locale === "zh-TW") return itineraries;
  const docks = new Map<string, DockInfo>();
  for (const it of itineraries)
    for (const leg of it.legs)
      for (const d of [leg.from.bikeStation, leg.to.bikeStation, leg.dockRisk?.backup])
        if (d) docks.set(d.stationId, d);
  if (docks.size === 0) return itineraries;

  const names = new Map<string, string>();
  await Promise.all(
    [...docks.values()].map(async (d) => {
      try {
        const near = await ingest.bikesNearby(d.lat, d.lon, SAME_STATION_METERS, 5);
        const s = near.find((n) => n.id === bare(d.stationId)) ?? near[0];
        const name = s?.name[locale] ?? s?.name.en;
        if (name) names.set(d.stationId, name);
      } catch {
        // Keep the Chinese name.
      }
    }),
  );
  if (names.size === 0) return itineraries;

  const dock = <T extends DockInfo | undefined>(d: T): T =>
    d && names.has(d.stationId) ? { ...d, name: names.get(d.stationId) as string } : d;
  const place = (p: LegPlace): LegPlace => {
    const name = p.bikeStation && names.get(p.bikeStation.stationId);
    return name ? { ...p, name, bikeStation: dock(p.bikeStation) } : p;
  };
  return itineraries.map((it) => ({
    ...it,
    legs: it.legs.map((leg) => ({
      ...leg,
      from: place(leg.from),
      to: place(leg.to),
      ...(leg.dockRisk ? { dockRisk: { ...leg.dockRisk, backup: dock(leg.dockRisk.backup) } } : {}),
    })),
  }));
}
