import type { BBox } from "@twc/contracts";
import type { TdxBusPosition, TdxTraLiveBoard } from "@twc/tdx";

/** One GPS fix. `time` is epoch ms; speed is m/s and bearing degrees from north, when known. */
export interface BusFix {
  lat: number;
  lon: number;
  time: number;
  speed?: number;
  bearing?: number;
}

/** A bus on the road, with its last few fixes (oldest first) so its pace along the route is known. */
export interface BusVehicle {
  plate: string;
  city: string;
  /** TDX SubRouteUID and direction: the GTFS / OTP route is `<subRouteUid>_<direction>`. */
  subRouteUid: string;
  direction: number;
  fixes: BusFix[];
}

/** A fix older than this is a bus that stopped reporting (garage, tunnel, broken GPS). */
export const STALE_MS = 3 * 60_000;
/** Fixes kept per bus: enough for its pace over the last minute or two. */
const KEEP_FIXES = 6;

/** An extent with a margin of about 2 km, so a map at a city's edge still asks for it. */
function grow(b: BBox, by = 0.02): BBox {
  return { minLat: b.minLat - by, minLon: b.minLon - by, maxLat: b.maxLat + by, maxLon: b.maxLon + by };
}

const intersects = (a: BBox, b: BBox) =>
  a.minLat <= b.maxLat && b.minLat <= a.maxLat && a.minLon <= b.maxLon && b.minLon <= a.maxLon;

/** Buses' GPS fixes by city, and where TRA trains are. */
export class VehicleStore {
  private buses = new Map<string, Map<string, BusVehicle>>();
  /** Where each city's buses have been seen, to poll only the cities a map shows. */
  private extents = new Map<string, BBox>();
  traBoard: TdxTraLiveBoard[] = [];
  traBoardAt = 0;

  constructor(private readonly now: () => number = Date.now) {}

  setBuses(city: string, rows: readonly TdxBusPosition[]): void {
    const before = this.buses.get(city) ?? new Map<string, BusVehicle>();
    const next = new Map<string, BusVehicle>();
    const cutoff = this.now() - STALE_MS;
    let extent: BBox | undefined;
    for (const r of rows) {
      const p = r.BusPosition;
      const time = r.GPSTime ? Date.parse(r.GPSTime) : Number.NaN;
      // DutyStatus 2: the trip is over. BusStatus other than 0: out of service or an incident.
      if (!p || !r.PlateNumb || !r.SubRouteUID || r.DutyStatus === 2 || (r.BusStatus ?? 0) !== 0) continue;
      if (!Number.isFinite(time) || time < cutoff || !(p.PositionLat > 20 && p.PositionLon > 115)) continue;
      const direction = r.Direction ?? 0;
      const fix: BusFix = {
        lat: p.PositionLat,
        lon: p.PositionLon,
        time,
        ...(r.Speed != null && r.Speed >= 0 ? { speed: r.Speed / 3.6 } : {}),
        ...(r.Azimuth != null && r.Azimuth >= 0 && r.Azimuth <= 360 ? { bearing: r.Azimuth } : {}),
      };
      const old = before.get(r.PlateNumb);
      // A bus that changed route (a new trip) starts its history again.
      const same = old && old.subRouteUid === r.SubRouteUID && old.direction === direction;
      const fixes = same ? old.fixes.filter((f) => f.time >= cutoff && f.time < time) : [];
      fixes.push(fix);
      next.set(r.PlateNumb, {
        plate: r.PlateNumb,
        city,
        subRouteUid: r.SubRouteUID,
        direction,
        fixes: fixes.slice(-KEEP_FIXES),
      });
      extent = extent
        ? {
            minLat: Math.min(extent.minLat, fix.lat),
            minLon: Math.min(extent.minLon, fix.lon),
            maxLat: Math.max(extent.maxLat, fix.lat),
            maxLon: Math.max(extent.maxLon, fix.lon),
          }
        : { minLat: fix.lat, minLon: fix.lon, maxLat: fix.lat, maxLon: fix.lon };
    }
    this.buses.set(city, next);
    if (extent) {
      const seen = this.extents.get(city);
      this.extents.set(
        city,
        seen
          ? {
              minLat: Math.min(seen.minLat, extent.minLat),
              minLon: Math.min(seen.minLon, extent.minLon),
              maxLat: Math.max(seen.maxLat, extent.maxLat),
              maxLon: Math.max(seen.maxLon, extent.maxLon),
            }
          : extent,
      );
    }
  }

  /** Where a city's buses run before any is seen (its bus stops, from the GTFS). */
  seedExtent(city: string, b: BBox): void {
    if (!this.extents.has(city)) this.extents.set(city, b);
  }

  /** A quiet city's buses go (they would only get staler); where it is stays known. */
  dropBuses(city: string): void {
    this.buses.delete(city);
  }

  hasBuses(city: string): boolean {
    return this.buses.has(city);
  }

  /** The cities a map over `b` needs: those seen there, and those never polled yet. */
  citiesFor(b: BBox, cities: readonly string[]): string[] {
    return cities.filter((c) => {
      const e = this.extents.get(c);
      return !e || intersects(grow(e), b);
    });
  }

  busesIn(b: BBox): BusVehicle[] {
    const cutoff = this.now() - STALE_MS;
    const area = grow(b, 0.005);
    const out: BusVehicle[] = [];
    for (const city of this.buses.values()) {
      for (const v of city.values()) {
        const last = v.fixes.at(-1);
        if (!last || last.time < cutoff) continue;
        if (last.lat >= area.minLat && last.lat <= area.maxLat && last.lon >= area.minLon && last.lon <= area.maxLon)
          out.push(v);
      }
    }
    return out;
  }

  setTraBoard(rows: readonly TdxTraLiveBoard[]): void {
    this.traBoard = [...rows];
    this.traBoardAt = this.now();
  }
}
