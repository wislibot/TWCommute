import type {
  BBox,
  BikeStation,
  DepartureBoard,
  Locale,
  PlanRequestInput,
  PlanResponse,
  RouteView,
  SearchResponse,
  StopSummary,
  VehiclesResponse,
  WalkRoute,
} from "@twc/contracts";
import { API_URL } from "./config";
import { settingsLoaded, useSettings } from "./store";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  await settingsLoaded();
  const { apiUrl, apiToken } = useSettings.getState();
  let res: Response;
  try {
    res = await fetch(`${apiUrl ?? API_URL}${path}`, {
      ...init,
      headers: {
        accept: "application/json",
        ...(init?.body ? { "content-type": "application/json" } : {}),
        ...(apiToken ? { authorization: `Bearer ${apiToken}` } : {}),
      },
    });
  } catch (err) {
    throw new ApiError((err as Error).message, null);
  }
  if (!res.ok) throw new ApiError(`HTTP ${res.status}`, res.status);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** What to tell the user about a failed request: a missing or wrong access key, or no server. */
export function errorText(err: unknown): "errors.unauthorized" | "errors.network" {
  return err instanceof ApiError && err.status === 401 ? "errors.unauthorized" : "errors.network";
}

const qs = (params: Record<string, string | number>) =>
  new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString();

export const api = {
  plan: (req: PlanRequestInput) => request<PlanResponse>("/v1/plan", { method: "POST", body: JSON.stringify(req) }),
  search: (q: string, locale: Locale, near?: { lat: number; lon: number } | null) =>
    request<SearchResponse>(`/v1/search?${qs({ q, locale, ...(near ? { lat: near.lat, lon: near.lon } : {}) })}`),
  /** The stops nearest a point; with `box` (a map's view), every stop in it, nearest the point first. */
  nearbyStops: (lat: number, lon: number, radius = 500, box?: BBox) =>
    request<{ stops: StopSummary[] }>(`/v1/stops/nearby?${qs({ lat, lon, radius, ...box })}`),
  walk: (from: { lat: number; lon: number }, to: { lat: number; lon: number }, locale: Locale) =>
    request<WalkRoute>(
      `/v1/walk?${qs({ fromLat: from.lat, fromLon: from.lon, toLat: to.lat, toLon: to.lon, locale })}`,
    ),
  departures: (stopId: string) => request<DepartureBoard>(`/v1/stops/${encodeURIComponent(stopId)}/departures`),
  bikes: (b: BBox) => request<{ stations: BikeStation[] }>(`/v1/bikes?${qs({ ...b })}`),
  vehicles: (b: BBox, locale: Locale) => request<VehiclesResponse>(`/v1/vehicles?${qs({ ...b, locale })}`),
  /** One tap on the Pro test sheet: what was chosen, never who (see apps/api/src/interest.ts). */
  interest: (body: Record<string, string | boolean>) =>
    request<void>("/v1/interest", { method: "POST", body: JSON.stringify(body) }),
  /** `rider`: `stop` (the stop they came from) or `lat`/`lon` (where they are), or neither. */
  route: (id: string, rider: Record<string, string | number>, locale: Locale) =>
    request<RouteView>(`/v1/routes/${encodeURIComponent(id)}?${qs({ ...rider, locale })}`),
};
