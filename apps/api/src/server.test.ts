import { describe, expect, it, vi } from "vitest";
import { OtpError } from "./otp/client";
import { itineraryWithVia } from "./otp/fixtures";
import { createServer } from "./server";

function deps(overrides: Record<string, unknown> = {}) {
  return {
    otp: {
      query: vi.fn().mockResolvedValue({
        planConnection: {
          routingErrors: [],
          pageInfo: { startCursor: "s", endCursor: "e", hasNextPage: true, hasPreviousPage: false },
          edges: [{ node: itineraryWithVia }],
        },
      }),
    },
    ingest: {
      busEta: vi.fn().mockResolvedValue([]),
      bikesNearby: vi.fn().mockResolvedValue([]),
      bikesInBBox: vi.fn().mockResolvedValue([]),
      vehicles: vi.fn().mockResolvedValue({ buses: [], tra: [], traAt: null, pending: false }),
      headways: vi.fn().mockResolvedValue([]),
      health: vi.fn().mockResolvedValue({ status: "ok", feeds: [] }),
    },
    liveWindowMinutes: 45,
    planRateLimitPerMin: 2,
    now: () => new Date("2026-10-11T08:55:00+08:00"),
    ...overrides,
  };
}

const body = { from: { lat: 25.026, lon: 121.543 }, to: { lat: 25.0569, lon: 121.508 }, tpassId: "kpntp" };

describe("API server", () => {
  it("plans a trip and returns enriched itineraries", async () => {
    const app = await createServer(deps());
    const res = await app.inject({ method: "POST", url: "/v1/plan", payload: body });
    expect(res.statusCode).toBe(200);
    const json = res.json();
    expect(json.itineraries).toHaveLength(1);
    expect(json.itineraries[0].tpass.coverage).toBe("covered");
    expect(json.itineraries[0].legs[0].dockRisk.level).toBe("high");
    expect(json.nextCursor).toBe("next:e");
  });

  it("rejects invalid requests", async () => {
    const app = await createServer(deps());
    const res = await app.inject({ method: "POST", url: "/v1/plan", payload: { from: { lat: 999 } } });
    expect(res.statusCode).toBe(400);
  });

  it("returns 503 when the router is down", async () => {
    const app = await createServer(deps({ otp: { query: vi.fn().mockRejectedValue(new OtpError("down", null)) } }));
    const res = await app.inject({ method: "POST", url: "/v1/plan", payload: body });
    expect(res.statusCode).toBe(503);
  });

  it("rate-limits planning per client", async () => {
    const app = await createServer(deps());
    const codes = [];
    for (let i = 0; i < 3; i++)
      codes.push((await app.inject({ method: "POST", url: "/v1/plan", payload: body })).statusCode);
    expect(codes).toEqual([200, 200, 429]);
  });

  it("rate-limits each phone behind a Cloudflare Tunnel, trusting the header only from loopback", async () => {
    const app = await createServer(deps());
    const send = (ip: string, remoteAddress = "127.0.0.1") =>
      app
        .inject({ method: "POST", url: "/v1/plan", payload: body, remoteAddress, headers: { "cf-connecting-ip": ip } })
        .then((r) => r.statusCode);
    expect([await send("1.1.1.1"), await send("1.1.1.1"), await send("1.1.1.1")]).toEqual([200, 200, 429]);
    expect(await send("2.2.2.2")).toBe(200);
    // From the LAN the header is ignored, so changing it doesn't buy a fresh limit.
    expect([await send("3.3.3.3", "192.168.0.5"), await send("4.4.4.4", "192.168.0.5")]).toEqual([200, 200]);
    expect(await send("5.5.5.5", "192.168.0.5")).toBe(429);
  });

  it("validates bike bbox and lists TPASS passes", async () => {
    const app = await createServer(deps());
    expect((await app.inject("/v1/bikes?minLat=25&minLon=121.5&maxLat=25.05&maxLon=121.55")).statusCode).toBe(200);
    expect((await app.inject("/v1/bikes?minLat=22&minLon=120&maxLat=25.05&maxLon=121.55")).statusCode).toBe(400);
    const passes = (await app.inject("/v1/tpass/passes")).json().passes;
    expect(passes.map((p: { id: string }) => p.id)).toContain("kpntp");
  });

  it("accepts a Pro interest tap and rejects anything else", async () => {
    const app = await createServer(deps());
    const ok = { event: "notify", plan: "yearly", source: "settings", locale: "en", platform: "ios", first: true };
    expect((await app.inject({ method: "POST", url: "/v1/interest", payload: ok })).statusCode).toBe(204);
    const bad = { ...ok, deviceId: "abc", event: "buy" };
    expect((await app.inject({ method: "POST", url: "/v1/interest", payload: bad })).statusCode).toBe(400);
  });

  it("asks for the access key when one is set, except on health", async () => {
    const app = await createServer(deps({ apiToken: "k".repeat(32) }));
    const url = "/v1/bikes?minLat=25&minLon=121.5&maxLat=25.05&maxLon=121.55";
    expect((await app.inject(url)).statusCode).toBe(401);
    expect((await app.inject({ url, headers: { authorization: `Bearer ${"x".repeat(32)}` } })).statusCode).toBe(401);
    expect((await app.inject({ url, headers: { authorization: `Bearer ${"k".repeat(32)}` } })).statusCode).toBe(200);
    expect((await app.inject("/v1/health")).statusCode).toBe(200);
  });

  it("answers a map with every stop in its box, and the nearest few without one", async () => {
    const stop = {
      gtfsId: "tw:TPE1",
      name: "臺北車站(忠孝)",
      nameEn: null,
      code: null,
      lat: 25.0465,
      lon: 121.5167,
      vehicleMode: "BUS",
    };
    const query = vi.fn(async (q: string, _variables?: Record<string, unknown>) =>
      q.includes("stopsByBbox")
        ? { stopsByBbox: [stop] }
        : { stopsByRadius: { edges: [{ node: { distance: 12, stop } }] } },
    );
    const app = await createServer(deps({ otp: { query } }));
    const near = await app.inject({ method: "GET", url: "/v1/stops/nearby?lat=25.0465&lon=121.5167&radius=300" });
    expect(near.json().stops).toMatchObject([{ id: "tw:TPE1", distanceMeters: 12 }]);
    const box = "minLat=25.04&minLon=121.51&maxLat=25.05&maxLon=121.52";
    const area = await app.inject({
      method: "GET",
      url: `/v1/stops/nearby?lat=25.0465&lon=121.5167&radius=300&${box}`,
    });
    expect(area.statusCode).toBe(200);
    expect(area.json().stops).toEqual([
      { id: "tw:TPE1", name: "臺北車站(忠孝)", lat: 25.0465, lon: 121.5167, modes: ["BUS"] },
    ]);
    expect(query.mock.calls.at(-1)?.[1]).toEqual({ minLat: 25.04, minLon: 121.51, maxLat: 25.05, maxLon: 121.52 });
    // A box wider than any map of stops, or inside out, is refused before OTP is asked.
    const asked = query.mock.calls.length;
    const wide = await app.inject({
      method: "GET",
      url: "/v1/stops/nearby?lat=25&lon=121.5&minLat=25&minLon=121&maxLat=25.05&maxLon=121.6",
    });
    expect(wide.statusCode).toBe(400);
    expect(wide.json()).toEqual({ error: "bbox_too_large" });
    // A box of exactly the limit is fine wherever it is (25.1 - 25 is a hair over 0.1 in floating point).
    const edge = await app.inject({
      method: "GET",
      url: "/v1/stops/nearby?lat=25.05&lon=121.55&minLat=25&minLon=121.5&maxLat=25.1&maxLon=121.6",
    });
    expect(edge.statusCode).toBe(200);
    const flipped = await app.inject({
      method: "GET",
      url: "/v1/stops/nearby?lat=25&lon=121.5&minLat=25.05&minLon=121.5&maxLat=25&maxLon=121.51",
    });
    expect(flipped.statusCode).toBe(400);
    expect(query.mock.calls.length).toBe(asked + 1);
  });
});
