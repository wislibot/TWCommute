/**
 * Turn named OSM objects into the API's place list:
 *   osmium tags-filter region.osm.pbf nwr/name -o named.osm.pbf
 *   osmium export named.osm.pbf -a type,id -f geojsonseq | pnpm --filter @twc/ingest osm-places > places.json
 * Reads GeoJSON features, one per line (osmium's record separators are skipped), from stdin, and
 * asks Wikidata for the names of places that have a Wikidata item (a few minutes for Taiwan).
 */
import { createInterface } from "node:readline";
import { type OsmFeature, placesFromFeatures } from "./places";
import { wikidataNames } from "./wikidata";

async function* features(): AsyncGenerator<OsmFeature> {
  for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    const text = line.replaceAll(String.fromCharCode(0x1e), "").trim(); // osmium's record separator
    if (text) yield JSON.parse(text) as OsmFeature;
  }
}

async function main() {
  const all: OsmFeature[] = [];
  for await (const f of features()) all.push(f);
  // Names from Wikidata; without them (offline, or Wikidata down) the places keep OSM's names.
  const ids = all.map((f) => String(f.properties.wikidata ?? "").split(";")[0] ?? "");
  const names = await wikidataNames(ids).catch((err: Error) => {
    console.error(`No Wikidata names: ${err.message}`);
    return new Map();
  });
  console.error(`Wikidata names for ${names.size} places`);
  const places = placesFromFeatures(all, names);
  process.stdout.write(`[\n${places.map((p) => JSON.stringify(p)).join(",\n")}\n]\n`);
  console.error(`${places.length} places from ${all.length} named OSM objects`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
