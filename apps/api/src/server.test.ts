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
});
