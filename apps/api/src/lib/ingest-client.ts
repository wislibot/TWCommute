import type { BBox, BikeStation, HealthResponse } from "@twc/contracts";
import type { IngestBusTimes } from "../vehicles/eta-bus";

export interface EtaQuery {
  stopUid: string;
  routeUid?: string;
  subRouteUid?: string;
  direction?: number;
  /** Where a trip leg gets off; lets ingest use a route-level ETA shared by several variants. */
  toStopUid?: string;
}

export interface EtaResult {
  stopUid: string;
  routeUid: string;
  subRouteUid?: string;
  direction: number;
  etaSeconds: number | null;
  stopStatus: number;
  isLastBus: boolean;
  asOf: string;
}

export interface IngestVehicles {
  buses: Array<{
    plate: string;
    subRouteUid: string;
    direction: number;
    fixes: Array<{ lat: number; lon: number; time: number; speed?: number; bearing?: number }>;
  }>;
  /** Buses of cities shown from their bus times (no GPS); missing from an older ingest. */
  busTimes?: IngestBusTimes[];
  tra: Array<{ TrainNo: string; StationID: string; TrainStationStatus: number; DelayTime: number }>;
  /** When the TRA board was fetched (epoch ms), or null before the first fetch. */
  traAt: number | null;
  pending: boolean;
}

/** Client for the ingest service's internal routes (live ETAs, bike stations, health). */
export class IngestClient {
  private readonly fetchImpl: typeof fetch;

  constructor(
    private readonly baseUrl: string,
    private readonly token?: string,
    fetchImpl?: typeof fetch,
  ) {
    this.fetchImpl = fetchImpl ?? fetch;
  }

  async busEta(queries: EtaQuery[]): Promise<(EtaResult | null)[]> {
    if (queries.length === 0) return [];
    const body = await this.request<{ results: (EtaResult | null)[] }>("/internal/bus-eta", {
      method: "POST",
      body: JSON.stringify({ queries }),
    });
    return body.results;
  }

  async bikesInBBox(b: BBox): Promise<BikeStation[]> {
    const q = new URLSearchParams(Object.entries(b).map(([k, v]) => [k, String(v)]));
    return (await this.request<{ stations: BikeStation[] }>(`/internal/bikes?${q}`)).stations;
  }

  async bikesNearby(
    lat: number,
    lon: number,
    radius: number,
    limit = 10,
  ): Promise<Array<BikeStation & { distanceMeters: number }>> {
    const q = new URLSearchParams({ lat: String(lat), lon: String(lon), radius: String(radius), limit: String(limit) });
    return (
      await this.request<{ stations: Array<BikeStation & { distanceMeters: number }> }>(`/internal/bikes/nearby?${q}`)
    ).stations;
  }

  /** Buses' GPS near a map, and where TRA trains are; asking keeps their polls going. */
  async vehicles(b: BBox): Promise<IngestVehicles> {
    const q = new URLSearchParams(Object.entries(b).map(([k, v]) => [k, String(v)]));
    return this.request<IngestVehicles>(`/internal/vehicles?${q}`);
  }

  /** How often a route that runs on headways comes (GTFS frequencies; seconds after midnight). */
  async headways(routeId: string): Promise<Array<{ start: number; end: number; headwaySecs: number }>> {
    return (
      await this.request<{ headways: Array<{ start: number; end: number; headwaySecs: number }> }>(
        `/internal/headways/${encodeURIComponent(routeId)}`,
      )
    ).headways;
  }

  async health(): Promise<HealthResponse> {
    return this.request<HealthResponse>("/health");
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await this.fetchImpl(`${this.baseUrl.replace(/\/$/, "")}${path}`, {
      ...init,
      headers: {
        ...(init.body ? { "content-type": "application/json" } : {}),
        ...(this.token ? { "x-internal-token": this.token } : {}),
      },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) throw new Error(`ingest ${path} → HTTP ${res.status}`);
    return (await res.json()) as T;
  }
}
