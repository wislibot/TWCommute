import { parseRecord } from "./csv";
import { editRecords, quote } from "./csv-bytes";
import { CsvTable, type Repair } from "./repair";

/** GTFS route_type values for trains, metro and trams (basic and extended types). */
const RAIL_TYPE = /^(0|1|2|12|1\d\d|4\d\d|9\d\d)$/;

const seconds = (t: string): number => {
  const [h = 0, m = 0, s = 0] = t.trim().split(":").map(Number);
  return h * 3600 + m * 60 + s;
};
const hms = (n: number): string =>
  [Math.floor(n / 3600), Math.floor((n % 3600) / 60), n % 60].map((x) => String(x).padStart(2, "0")).join(":");

/**
 * Turn rail trips that run on a headway (frequencies.txt) into one timetabled trip per departure.
 * OTP routes headway trips, but its stop departures list only one of them, so a headway-only line
 * (Taipei Metro's Wenhu line) had no departures and no trains on the map. Bus headways are left
 * alone: the TDX national feed has 17-second ones that would become 189,000 trips.
 * `files` is edited in place (trips.txt, frequencies.txt); returns the new stop_times.txt bytes.
 */
export function expandRailFrequencies(
  files: Map<string, string>,
  stopTimes: Uint8Array,
): { stopTimes: Uint8Array; changed: string[]; repairs: Repair[] } {
  const none = { stopTimes, changed: [], repairs: [] };
  const freqText = files.get("frequencies.txt");
  const routesText = files.get("routes.txt");
  const tripsText = files.get("trips.txt");
  if (!freqText || !routesText || !tripsText) return none;

  const routes = new CsvTable(routesText);
  const [rId, rType] = [routes.col("route_id"), routes.col("route_type")];
  const rail = new Set(
    routes.records
      .map(parseRecord)
      .filter((r) => RAIL_TYPE.test(r[rType] ?? ""))
      .map((r) => r[rId] ?? ""),
  );
  const trips = new CsvTable(tripsText);
  const [tId, tRoute] = [trips.col("trip_id"), trips.col("route_id")];
  const tripRow = new Map<string, string[]>();
  for (const r of trips.records.map(parseRecord)) if (rail.has(r[tRoute] ?? "")) tripRow.set(r[tId] ?? "", r);

  const freq = new CsvTable(freqText);
  const [fTrip, fStart, fEnd, fHead] = ["trip_id", "start_time", "end_time", "headway_secs"].map((c) => freq.col(c));
  const runs = new Map<string, Array<[number, number, number]>>();
  freq.records = freq.records.filter((rec) => {
    const r = parseRecord(rec);
    const trip = r[fTrip as number] ?? "";
    const headway = Number(r[fHead as number]);
    if (!tripRow.has(trip) || !(headway > 0)) return true;
    const list = runs.get(trip) ?? [];
    list.push([seconds(r[fStart as number] ?? ""), seconds(r[fEnd as number] ?? ""), headway]);
    runs.set(trip, list);
    return false;
  });
  if (runs.size === 0) return none;

  // The template trips' stop times, as full records; they are replaced by the copies.
  const header = parseRecord(
    new TextDecoder().decode(stopTimes.subarray(0, stopTimes.indexOf(0x0a))).replace(/\r$/, ""),
  ).map((h) => h.trim());
  const templates = new Map<string, Record<string, string>[]>();
  const { data } = editRecords(stopTimes, header, (v) => {
    const trip = v.trip_id ?? "";
    if (!runs.has(trip)) return undefined;
    templates.set(trip, [...(templates.get(trip) ?? []), v]);
    return "drop";
  });

  const newTrips: string[] = [];
  const newTimes: string[] = [];
  for (const [trip, list] of runs) {
    const rows = (templates.get(trip) ?? []).sort((a, b) => Number(a.stop_sequence) - Number(b.stop_sequence));
    const first = rows[0]?.departure_time || rows[0]?.arrival_time;
    if (!first) continue;
    const base = seconds(first);
    const template = tripRow.get(trip) as string[];
    for (const [start, end, headway] of list) {
      for (let at = start; at < end; at += headway) {
        const id = `${trip}_${hms(at).replaceAll(":", "")}`;
        newTrips.push(
          template
            .map((v, i) => (i === tId ? id : v))
            .map(quote)
            .join(","),
        );
        for (const row of rows) {
          const shift = (t: string | undefined) => (t?.trim() ? hms(seconds(t) - base + at) : "");
          const out: Record<string, string> = {
            ...row,
            trip_id: id,
            arrival_time: shift(row.arrival_time),
            departure_time: shift(row.departure_time),
          };
          newTimes.push(header.map((h) => quote(out[h] ?? "")).join(","));
        }
      }
    }
  }
  trips.records = [...trips.records.filter((rec) => !runs.has(parseRecord(rec)[tId] ?? "")), ...newTrips];
  files.set("trips.txt", trips.toText());
  files.set("frequencies.txt", freq.toText());

  const ends = data.length > 0 && data[data.length - 1] !== 0x0a ? "\n" : "";
  const tail = new TextEncoder().encode(`${ends}${newTimes.join("\n")}\n`);
  const merged = new Uint8Array(data.length + tail.length);
  merged.set(data);
  merged.set(tail, data.length);
  return {
    stopTimes: merged,
    changed: ["trips.txt", "frequencies.txt"],
    repairs: [{ file: "trips.txt", rows: newTrips.length, what: `rail headway trip: ${runs.size} expanded into` }],
  };
}
