import { timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import { BBox, Locale, PlanRequest, WalkQuery } from "@twc/contracts";
import { TPASS_PASSES } from "@twc/fares";
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import { z } from "zod";
import { InterestEvent, recordInterest } from "./interest";
import type { IngestClient } from "./lib/ingest-client";
import type { OtpClient } from "./otp/client";
import { OtpError } from "./otp/client";
import { plan } from "./plan/service";
import { routeView } from "./routes/service";
import { type PlaceRow, StopIndex, searchStops } from "./stops/search";
import { nearbyStops, stopDepartures, stopsInBox } from "./stops/service";
import type { CityShapes } from "./vehicles/city-shapes";
import { RailTimetable } from "./vehicles/rail";
import { vehiclesIn } from "./vehicles/service";
import { ShapeCache } from "./vehicles/shapes";
import { MAX_WALK_METERS, walkRoute } from "./walk/service";

export interface ApiDeps {
  otp: Pick<OtpClient, "query">;
  ingest: Pick<IngestClient, "busEta" | "bikesNearby" | "bikesInBBox" | "vehicles" | "headways" | "health">;
  liveWindowMinutes: number;
  planRateLimitPerMin: number;
  /** OpenStreetMap places for search (a JSON file of PlaceRow); stops and stations only when unset. */
  placesPath?: string;
  /** Where the Pro test sheet's taps are appended as JSON lines; logged only when unset. */
  interestPath?: string;
  /** When set, /v1 routes other than /v1/health need `Authorization: Bearer <apiToken>`. */
  apiToken?: string;
  /** Taipei and New Taipei bus directions TDX's GTFS lacks, from the cities' free files. */
  cityShapes?: Pick<CityShapes, "shape">;
  now?: () => Date;
  logger?: boolean;
}

/** Constant-time comparison, so response timing does not reveal how much of a key was right. */
function sameKey(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * The phone's address. Behind a Cloudflare Tunnel every request comes from cloudflared on this
 * machine, so trust its CF-Connecting-IP header then, and only then (anyone else could fake it).
 */
function clientIp(req: FastifyRequest): string {
  const cf = req.headers["cf-connecting-ip"];
  const loopback = req.ip === "127.0.0.1" || req.ip === "::1" || req.ip === "::ffff:127.0.0.1";
  return loopback && typeof cf === "string" && cf ? cf : req.ip;
}

const SearchQuery = z.object({
  q: z.string().trim().min(2).max(60),
  locale: Locale.default("en"),
  /** Where the rider is: places of one name rank nearest first. */
  lat: z.coerce.number().min(-90).max(90).optional(),
  lon: z.coerce.number().min(-180).max(180).optional(),
});

const NearbyQuery = z.object({
  lat: z.coerce.number().min(21).max(27),
  lon: z.coerce.number().min(118).max(123),
  radius: z.coerce.number().int().min(50).max(1500).default(500),
  /** A map's view: with all four, every stop in the box instead of the nearest few. */
  minLat: z.coerce.number().min(21).max(27).optional(),
  minLon: z.coerce.number().min(118).max(123).optional(),
  maxLat: z.coerce.number().min(21).max(27).optional(),
  maxLon: z.coerce.number().min(118).max(123).optional(),
});
/** The widest box of stops answered, in degrees a side: a tablet's map at the zoom stops show from. */
const MAX_STOP_BOX = 0.1;

/** Straight-line meters (haversine). */
function meters(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

export async function createServer(deps: ApiDeps): Promise<FastifyInstance> {
  const app = Fastify({ logger: deps.logger ?? false });
  const { placesPath } = deps;
  const stopIndex = new StopIndex(
    deps.otp,
    Date.now,
    placesPath ? async () => JSON.parse(await readFile(placesPath, "utf8")) as PlaceRow[] : undefined,
  );
  const { cityShapes } = deps;
  const shapes = new ShapeCache(deps.otp, Date.now, cityShapes ? (id) => cityShapes.shape(id) : undefined);
  const rail = new RailTimetable(deps.otp);
  await app.register(cors, { origin: true, methods: ["GET", "POST"] });
  await app.register(rateLimit, { global: false, keyGenerator: clientIp });

  const { apiToken } = deps;
  if (apiToken) {
    // Health stays open: the app uses it to find the server and tell "wrong key" from "no server".
    app.addHook("onRequest", async (req, reply) => {
      if (!req.url.startsWith("/v1/") || req.url.startsWith("/v1/health")) return;
      const given = req.headers.authorization?.replace(/^Bearer\s+/i, "") ?? "";
      if (!sameKey(given, apiToken)) return reply.code(401).send({ error: "unauthorized" });
    });
  }

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof OtpError) {
      req.log.error({ err: err.message }, "router error");
      return reply.code(503).send({ error: "router_unavailable" });
    }
    if ((err as { statusCode?: number }).statusCode === 429) return reply.code(429).send({ error: "rate_limited" });
    req.log.error(err);
    return reply.code(500).send({ error: "internal" });
  });

  app.post(
    "/v1/plan",
    { config: { rateLimit: { max: deps.planRateLimitPerMin, timeWindow: "1 minute" } } },
    async (req, reply) => {
      const parsed = PlanRequest.safeParse(req.body);
      if (!parsed.success) return reply.code(400).send({ error: "invalid_request", issues: parsed.error.issues });
      return plan(parsed.data, deps);
    },
  );

  app.get("/v1/search", async (req, reply) => {
    const parsed = SearchQuery.safeParse(req.query);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_query" });
    const { q, locale, lat, lon } = parsed.data;
    const near = lat !== undefined && lon !== undefined ? { lat, lon } : undefined;
    return { results: await searchStops(q, locale, { index: stopIndex }, near) };
  });

  // A map asks again as it is panned; a full box costs OTP about a hundred nearest-stops asks.
  app.get("/v1/stops/nearby", { config: { rateLimit: { max: 120, timeWindow: "1 minute" } } }, async (req, reply) => {
    const parsed = NearbyQuery.safeParse(req.query);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_query" });
    const { lat, lon, radius, minLat, minLon, maxLat, maxLon } = parsed.data;
    if (minLat === undefined || minLon === undefined || maxLat === undefined || maxLon === undefined)
      return { stops: await nearbyStops(lat, lon, radius, deps) };
    if (maxLat <= minLat || maxLon <= minLon) return reply.code(400).send({ error: "invalid_bbox" });
    // A hair over, so a box of exactly the limit is not refused for its rounding (25.1 - 25 > 0.1).
    if (maxLat - minLat > MAX_STOP_BOX + 1e-9 || maxLon - minLon > MAX_STOP_BOX + 1e-9)
      return reply.code(400).send({ error: "bbox_too_large" });
    return { stops: await stopsInBox({ minLat, minLon, maxLat, maxLon }, { lat, lon }, deps) };
  });

  app.get<{ Params: { id: string } }>("/v1/stops/:id/departures", async (req, reply) => {
    const board = await stopDepartures(req.params.id, deps);
    if (!board) return reply.code(404).send({ error: "stop_not_found" });
    return board;
  });

  // A route's screen refreshes its buses and ETAs every 15 s or so while open.
  app.get<{ Params: { id: string } }>(
    "/v1/routes/:id",
    { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } },
    async (req, reply) => {
      const { stop, lat, lon, locale } = req.query as Record<string, string | undefined>;
      const near = lat !== undefined && lon !== undefined ? { lat: Number(lat), lon: Number(lon) } : undefined;
      const rider = {
        ...(stop ? { stopId: stop } : {}),
        ...(near && Number.isFinite(near.lat) && Number.isFinite(near.lon) ? { near } : {}),
      };
      const lang = Locale.safeParse(locale).data ?? "en";
      const view = await routeView(req.params.id, rider, lang, {
        otp: deps.otp,
        ingest: deps.ingest,
        shapes,
        rail,
        ...(deps.now ? { now: deps.now } : {}),
      });
      if (!view) return reply.code(404).send({ error: "route_not_found" });
      return view;
    },
  );

  // A guided walk refetches when the rider strays, so it gets its own, looser limit than /v1/plan.
  app.get("/v1/walk", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (req, reply) => {
    const parsed = WalkQuery.safeParse(req.query);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_query" });
    const q = parsed.data;
    const from = { lat: q.fromLat, lon: q.fromLon };
    const to = { lat: q.toLat, lon: q.toLon };
    if (meters(from, to) > MAX_WALK_METERS) return reply.code(400).send({ error: "too_far" });
    const route = await walkRoute(from, to, q.locale, deps);
    if (!route) return reply.code(404).send({ error: "no_walk" });
    return route;
  });

  app.get("/v1/bikes", async (req, reply) => {
    const parsed = BBox.safeParse(
      Object.fromEntries(Object.entries(req.query as Record<string, string>).map(([k, v]) => [k, Number(v)])),
    );
    if (!parsed.success) return reply.code(400).send({ error: "invalid_bbox" });
    const b = parsed.data;
    if (b.maxLat - b.minLat > 0.2 || b.maxLon - b.minLon > 0.2)
      return reply.code(400).send({ error: "bbox_too_large" });
    return { stations: await deps.ingest.bikesInBBox(b) };
  });

  // The live map asks every 10 s or so while open.
  app.get("/v1/vehicles", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (req, reply) => {
    const { locale, ...rest } = req.query as Record<string, string>;
    const parsed = BBox.safeParse(Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, Number(v)])));
    if (!parsed.success) return reply.code(400).send({ error: "invalid_bbox" });
    const b = parsed.data;
    if (b.maxLat - b.minLat > 0.6 || b.maxLon - b.minLon > 0.6)
      return reply.code(400).send({ error: "bbox_too_large" });
    const lang = Locale.safeParse(locale).data ?? "en";
    return vehiclesIn(b, lang, { ingest: deps.ingest, shapes, rail, ...(deps.now ? { now: deps.now } : {}) });
  });

  // The Pro test sheet: counts interest before Pro can be bought (see interest.ts for what is kept).
  app.post("/v1/interest", { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } }, async (req, reply) => {
    const parsed = InterestEvent.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_request" });
    if (deps.interestPath) await recordInterest(parsed.data, deps.interestPath, deps.now?.() ?? new Date());
    else req.log.info({ interest: parsed.data }, "pro interest");
    return reply.code(204).send();
  });

  app.get("/v1/tpass/passes", async () => ({
    passes: TPASS_PASSES.map(({ id, name, priceTwd, residentPriceTwd, cities, verifiedAt }) => ({
      id,
      name,
      priceTwd,
      residentPriceTwd,
      cities,
      verifiedAt,
    })),
  }));

  app.get("/v1/health", async (_req, reply) => {
    const [ingest, router] = await Promise.allSettled([
      deps.ingest.health(),
      deps.otp.query("{ feeds { feedId } }", {}),
    ]);
    const body = {
      status:
        ingest.status === "fulfilled" && ingest.value.status === "ok" && router.status === "fulfilled"
          ? "ok"
          : "degraded",
      router: router.status === "fulfilled" ? "ok" : "unavailable",
      feeds: ingest.status === "fulfilled" ? ingest.value.feeds : [],
      ...(ingest.status === "fulfilled" && ingest.value.busLive ? { busLive: ingest.value.busLive } : {}),
    };
    return reply.code(router.status === "fulfilled" ? 200 : 503).send(body);
  });

  return app;
}
