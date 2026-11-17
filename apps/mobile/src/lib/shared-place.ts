/**
 * A place shared into the app from Google Maps, Apple Maps or LINE: what the share text says, and
 * where the place is. Only the shared link and text are read; no maps page or places API is used.
 */
export interface SharedPlace {
  /** null when neither the share text nor the link names it (a bare web map link). */
  name: string | null;
  lat: number;
  lon: number;
}

/** A trip shared from Google Maps directions: where it starts (null = where the rider is), its stops in order, where it ends. */
export interface SharedTrip {
  from: SharedPlace | null;
  vias: SharedPlace[];
  to: SharedPlace;
}

/** Short links the app may open to see where they lead; nothing else is fetched. */
const SHORT_HOSTS = new Set(["maps.app.goo.gl", "goo.gl", "g.co", "maps.apple"]);

const num = "(-?\\d{1,3}\\.\\d+)";
/** Where coordinates sit in map links, the most precise first. */
const PATTERNS = [
  // Google: the place's own pin, inside `data=`.
  new RegExp(`!3d${num}!4d${num}`),
  // Google `q=`, `query=`, `destination=`, `daddr=`; Apple `ll=`, `coordinate=`, `q=`.
  new RegExp(`[?&](?:q|query|destination|daddr|ll|sll|coordinate|center)=${num},\\s*${num}`),
  // Google: the middle of the map that was showing.
  new RegExp(`@${num},${num}`),
  // geo: URIs.
  new RegExp(`^geo:${num},${num}`),
];

/** The first web link in a share's text, if any. */
export function firstUrl(text: string): string | null {
  return /(https?:\/\/[^\s<>"]+|geo:[^\s]+)/i.exec(text)?.[1] ?? null;
}

/**
 * Coordinates in a map link: written out, or else read from a Google place's feature id. Null when
 * it has neither.
 */
export function coordsFromUrl(url: string): { lat: number; lon: number } | null {
  let text = url;
  try {
    text = decodeURIComponent(url);
  } catch {}
  for (const re of PATTERNS) {
    const m = re.exec(text);
    if (!m) continue;
    const lat = Number(m[1]);
    const lon = Number(m[2]);
    if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && (lat !== 0 || lon !== 0)) return { lat, lon };
  }
  return coordsFromFeatureId(text);
}

/** S2 Hilbert-curve tables (s2geometry.io): child (i, j) bits by orientation and position, and the turn each position makes. */
const POS_TO_IJ = [
  [0, 1, 3, 2],
  [0, 2, 3, 1],
  [3, 2, 0, 1],
  [3, 1, 0, 2],
];
const POS_TO_ORIENTATION = [1, 0, 0, 3];

/**
 * Where a Google place is from its feature id (`!1s0x<cell>:0x<id>` or `ftid=`): the first half is
 * the S2 cell of its pin. Google Maps on Android shares place links with nothing else (2026-11), so
 * this is the only location they carry. Checked on five Hsinchu places against OpenStreetMap: the
 * City God Temple within 41 m, the others inside their grounds. Null outside Taiwan, which also
 * catches ids that are not cells.
 */
export function coordsFromFeatureId(url: string): { lat: number; lon: number } | null {
  const hex = /(?:!1s|ftid=)0x([0-9a-f]{1,16}):0x[0-9a-f]+/i.exec(url)?.[1];
  if (!hex) return null;
  const bits = [...hex.padStart(16, "0")].map((h) => parseInt(h, 16).toString(2).padStart(4, "0")).join("");
  const face = parseInt(bits.slice(0, 3), 2);
  let i = 0;
  let j = 0;
  let orientation = face & 1;
  for (let k = 0; k < 30; k++) {
    const pos = parseInt(bits.slice(3 + 2 * k, 5 + 2 * k), 2);
    const ij = POS_TO_IJ[orientation]?.[pos] ?? 0;
    i = i * 2 + (ij >> 1);
    j = j * 2 + (ij & 1);
    orientation ^= POS_TO_ORIENTATION[pos] ?? 0;
  }
  // Cell center in face coordinates, through S2's quadratic projection, onto the cube face.
  const uv = (n: number) => {
    const s = (n + 0.5) / 2 ** 30;
    return s >= 0.5 ? (4 * s * s - 1) / 3 : (1 - 4 * (1 - s) * (1 - s)) / 3;
  };
  const u = uv(i);
  const v = uv(j);
  const [x, y, z] = [
    [1, u, v],
    [-u, 1, v],
    [-u, -v, 1],
    [-1, -v, -u],
    [v, -1, -u],
    [v, u, -1],
  ][face] ?? [0, 0, 0];
  const lat = (Math.atan2(z, Math.hypot(x, y)) * 180) / Math.PI;
  const lon = (Math.atan2(y, x) * 180) / Math.PI;
  return lat >= 21 && lat <= 27 && lon >= 118 && lon <= 123 ? { lat, lon } : null;
}

/**
 * A place name in the link itself: Google `/maps/place/<name>/` (without the address Google may
 * add after a comma), or a text `q=` / `name=`.
 */
export function nameFromUrl(url: string): string | null {
  const plus = (s: string) => {
    try {
      return decodeURIComponent(s.replace(/\+/g, " ")).trim();
    } catch {
      return s.trim();
    }
  };
  const place = /\/maps\/place\/([^/@?]+)/.exec(url)?.[1];
  if (place) return plus(place).split(/[,，]/)[0]?.trim() || null;
  for (const key of ["name", "q", "query"]) {
    const v = new RegExp(`[?&]${key}=([^&#]+)`).exec(url)?.[1];
    if (v && !/^-?\d+\.\d+,/.test(plus(v))) return plus(v).split(",")[0] ?? null;
  }
  return null;
}

/**
 * The place's name from the share text: Google Maps shares "<name>\n<address>\n<link>" (or the name
 * and link on one line), LINE and Apple Maps similar. The first line that is not the link wins.
 */
export function nameFromText(text: string, url: string | null): string | null {
  const lines = text
    .split(/\r?\n/)
    .map((l) => (url ? l.replace(url, "") : l).trim())
    .filter((l) => l && !/^https?:\/\//i.test(l));
  return lines[0] ?? null;
}

/** Whether a link is a map short link worth opening to find where it leads. */
export function isShortLink(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && SHORT_HOSTS.has(u.hostname);
  } catch {
    return false;
  }
}

/**
 * Where a shared map link points. Short links (maps.app.goo.gl) are opened to read the address they
 * lead to; the page itself is not used. Returns null when no coordinates can be found.
 */
export async function placeFromShare(
  text: string,
  open: (url: string) => Promise<string> = followRedirects,
): Promise<SharedPlace | null> {
  const url = firstUrl(text);
  if (!url) return null;
  const final = isShortLink(url) ? await open(url).catch(() => url) : url;
  const at = coordsFromUrl(final) ?? coordsFromUrl(url);
  if (!at) return null;
  const name = nameFromUrl(final) ?? nameFromText(text, url);
  return { name, ...at };
}

/** The address a short link leads to, after its redirects (fetch follows them; the body is unused). */
async function followRedirects(url: string): Promise<string> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 8000);
  try {
    const res = await fetch(url, { signal: abort.signal, headers: { accept: "text/html" } });
    return res.url || url;
  } finally {
    clearTimeout(timer);
  }
}

/** What Google writes for "your location" as a directions waypoint, besides leaving it empty. */
const HERE = /^(my location|your location|current location|我的位置|你的位置|目前位置|現在地|現在位置|내 위치)$/i;

const decode = (s: string) => {
  try {
    return decodeURIComponent(s.replace(/\+/g, " ")).trim();
  } catch {
    return s.trim();
  }
};

/** A waypoint's name as Google writes it ("Big City, 229 Zhongyang Rd, …"): the part before the first comma. */
const waypointName = (s: string) => decode(s).split(/[,，]/)[0]?.trim() ?? "";

/**
 * The coordinates of each waypoint in a directions link's `data=`: one `!1m<k>` block per waypoint
 * inside the directions block (`!4m<n>!4m<m>`), with `!1d<lng>!2d<lat>` when it is a place and
 * nothing (`!1m0`) when it is the rider's location.
 */
export function waypointCoords(url: string): ({ lat: number; lon: number } | null)[] {
  const data = /\/data=([^?#/]+)/.exec(url)?.[1];
  if (!data) return [];
  const t = data.split("!").filter(Boolean);
  const i = t.findIndex((x, j) => /^4m\d+$/.test(x) && /^4m\d+$/.test(t[j + 1] ?? ""));
  if (i < 0) return [];
  const end = i + 2 + Number(t[i + 1]?.slice(2));
  const out: ({ lat: number; lon: number } | null)[] = [];
  for (let j = i + 2; j < end && j < t.length; ) {
    const k = /^1m(\d+)$/.exec(t[j] ?? "");
    if (!k) {
      j++;
      continue;
    }
    const kids = t.slice(j + 1, j + 1 + Number(k[1]));
    const lon = kids.find((x) => x.startsWith("1d"))?.slice(2);
    const lat = kids.find((x) => x.startsWith("2d"))?.slice(2);
    out.push(lat && lon ? { lat: Number(lat), lon: Number(lon) } : null);
    j += 1 + Number(k[1]);
  }
  return out;
}

/**
 * A Google Maps directions link as a trip: `/maps/dir/<A>/<B>/<C>/@…/data=…`, or the URL API form
 * `/maps/dir/?api=1&origin=…&waypoints=…|…&destination=…` (usable only where it gives coordinates).
 * An empty or "My location" first waypoint means the rider's location. Null when any other
 * waypoint has no coordinates.
 */
export function tripFromDirections(url: string): SharedTrip | null {
  let points: { name: string; at: { lat: number; lon: number } | null }[];
  const api = /\/maps\/dir\/?\?(.*)$/.exec(url)?.[1];
  if (api) {
    const q = new URLSearchParams(api);
    const values = [q.get("origin") ?? "", ...(q.get("waypoints")?.split("|") ?? []), q.get("destination") ?? ""];
    points = values.map((v) => ({ name: decode(v), at: coordsFromUrl(`?q=${v}`) }));
  } else {
    const path = /\/maps\/dir\/(.*?)(?:\/(?:@|data=|am=)|[?#]|$)/.exec(url)?.[1];
    if (path === undefined) return null;
    const coords = waypointCoords(url);
    points = path.split("/").map((seg, n) => ({
      name: waypointName(seg),
      at: coords[n] ?? coordsFromUrl(`?q=${decode(seg)}`),
    }));
  }
  if (points.length < 2) return null;
  const [first, ...rest] = points;
  const place = (p: (typeof points)[number] | undefined): SharedPlace | null =>
    p?.at ? { name: p.name && !HERE.test(p.name) ? p.name : null, ...p.at } : null;
  const here = !first || (!first.at && (!first.name || HERE.test(first.name)));
  const from = here ? null : place(first);
  const stops = rest.map(place);
  const to = stops.at(-1);
  if ((!here && !from) || !to || stops.some((s) => !s)) return null;
  return { from, vias: stops.slice(0, -1) as SharedPlace[], to };
}

/** What a share is: one place (the destination) or, for a Google Maps directions link, a whole trip. */
export async function readShare(
  text: string,
  open: (url: string) => Promise<string> = followRedirects,
): Promise<SharedTrip | null> {
  const url = firstUrl(text);
  if (!url) return null;
  const final = isShortLink(url) ? await open(url).catch(() => url) : url;
  if (/\/maps\/dir\//.test(final)) return tripFromDirections(final);
  const place = await placeFromShare(final, async (u) => u);
  if (!place) return null;
  return { from: null, vias: [], to: place.name ? place : { ...place, name: nameFromText(text, url) } };
}
