/**
 * Places people travel to, from OpenStreetMap, for the app's search: shops, schools, hospitals,
 * parks, temples, offices, named buildings and areas, and streets. Read from `osmium export`'s
 * GeoJSON features (one per OSM object with a name); each becomes one point.
 */

/** `[id, name, English name, lat, lon, other names]`: compact, as the API loads tens of thousands. */
export type Place = [id: string, name: string, en: string | null, lat: number, lon: number, alt: string | null];

type Position = number[];
export interface OsmFeature {
  geometry: { type: string; coordinates: unknown } | null;
  properties: Record<string, string | number | undefined>;
}

/** Tags that make a named object somewhere to go. */
const KINDS = [
  "amenity",
  "shop",
  "tourism",
  "leisure",
  "historic",
  "office",
  "healthcare",
  "craft",
  "building",
  "place",
  "natural",
  "landuse",
  "man_made",
  "aeroway",
];
/** Named things nobody searches for as a destination, or that the app has from elsewhere. */
const SKIP = new Set([
  "amenity=parking",
  "amenity=parking_entrance",
  "amenity=parking_space",
  "amenity=bicycle_parking",
  "amenity=motorcycle_parking",
  "amenity=bicycle_rental", // YouBike docks come from TDX.
  "amenity=bench",
  "amenity=toilets",
  "amenity=waste_basket",
  "amenity=vending_machine",
  "amenity=atm",
  "amenity=post_box",
  "amenity=charging_station",
  "natural=tree",
  "natural=tree_row",
  "natural=coastline",
  "man_made=pipeline",
  "man_made=tower",
]);
/** Streets worth searching by name (not motorways, ramps or driveways). */
const STREETS = new Set([
  "trunk",
  "primary",
  "secondary",
  "tertiary",
  "unclassified",
  "residential",
  "living_street",
  "pedestrian",
]);

/** More names to find a place by: short ("清大", "NTHU"), common, official and former, in Chinese and English. */
const OTHER_NAMES = [
  ...["short_name", "alt_name", "official_name", "old_name"].flatMap((k) => [k, `${k}:en`]),
  "name:zh",
  "name:zh-Hant",
];

/** What Wikidata calls a place: its English label, and other English and Chinese names. */
export interface WikidataNames {
  en: string | null;
  alt: string[];
}

const str = (v: string | number | undefined) => (v === undefined ? "" : String(v).trim());

/** A point for a geometry: the point itself, a polygon's mean vertex, a line's middle vertex. */
function pointOf(geometry: OsmFeature["geometry"]): [number, number] | null {
  if (!geometry) return null;
  const c = geometry.coordinates;
  let ring: Position[] | undefined;
  if (geometry.type === "Point") ring = [c as Position];
  else if (geometry.type === "Polygon") ring = (c as Position[][])[0]?.slice(0, -1);
  else if (geometry.type === "MultiPolygon") ring = (c as Position[][][])[0]?.[0]?.slice(0, -1);
  else if (geometry.type === "LineString") {
    const line = c as Position[];
    ring = line.length ? [line[Math.floor(line.length / 2)] as Position] : [];
  }
  if (!ring?.length) return null;
  let lon = 0;
  let lat = 0;
  for (const [x = 0, y = 0] of ring) {
    lon += x;
    lat += y;
  }
  return [lat / ring.length, lon / ring.length];
}

const round = (n: number) => Math.round(n * 1e5) / 1e5;

/**
 * Places from named OSM features. A branch ("新竹光復門市") joins the name, so a chain's shops can
 * be told apart. A street mapped in many pieces becomes one place per ~5 km stretch, at the piece
 * nearest the stretch's middle, so 中正路 in each town stays separate.
 */
export function placesFromFeatures(
  features: Iterable<OsmFeature>,
  wikidata: ReadonlyMap<string, WikidataNames> = new Map(),
): Place[] {
  const out: Place[] = [];
  const streets = new Map<
    string,
    { en: string | null; alt: string | null; pieces: { id: string; at: [number, number] }[] }
  >();
  for (const f of features) {
    const t = f.properties;
    const name = str(t.name);
    if (!name) continue;
    const id = `osm:${str(t["@type"]).charAt(0)}${str(t["@id"])}`;
    const highway = str(t.highway);
    const isStreet = STREETS.has(highway) && f.geometry?.type === "LineString";
    const kind = KINDS.find((k) => str(t[k]));
    if (!isStreet && (!kind || SKIP.has(`${kind}=${str(t[kind])}`))) continue;
    const at = pointOf(f.geometry);
    if (!at) continue;
    const branch = str(t.branch);
    const full = branch && !name.includes(branch) ? `${name} ${branch}` : name;
    const enName = str(t["name:en"]);
    const enBranch = str(t["branch:en"]);
    const osmEn = enName ? (enBranch && !enName.includes(enBranch) ? `${enName} ${enBranch}` : enName) : null;
    // Wikidata's label is shown when there is one: OSM's English names are sparser and sometimes
    // wrong (新竹都城隍廟 is tagged "Hsinchu Earth God Temple"). A branch keeps OSM's name.
    const wd = branch ? undefined : wikidata.get(str(t.wikidata).split(";")[0] ?? "");
    const en = wd?.en ?? osmEn;
    const others = [...OTHER_NAMES.flatMap((k) => str(t[k]).split(";")), osmEn ?? "", ...(wd?.alt ?? [])]
      .map((s) => s.trim())
      .filter((s) => s && s !== name && s !== en);
    const alt = others.length ? [...new Set(others)].join(";") : null;
    if (isStreet) {
      const key = `${full}|${Math.round(at[0] * 20)}|${Math.round(at[1] * 20)}`;
      const s = streets.get(key) ?? { en, alt, pieces: [] };
      s.pieces.push({ id, at });
      streets.set(key, s);
      continue;
    }
    out.push([id, full, en, round(at[0]), round(at[1]), alt]);
  }
  for (const [key, s] of streets) {
    const lat = s.pieces.reduce((a, p) => a + p.at[0], 0) / s.pieces.length;
    const lon = s.pieces.reduce((a, p) => a + p.at[1], 0) / s.pieces.length;
    const off = (p: { at: [number, number] }) => (p.at[0] - lat) ** 2 + (p.at[1] - lon) ** 2;
    const mid = s.pieces.reduce((best, p) => (off(p) < off(best) ? p : best));
    out.push([mid.id, key.split("|")[0] as string, s.en, round(mid.at[0]), round(mid.at[1]), s.alt]);
  }
  return out;
}
