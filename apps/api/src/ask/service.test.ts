import { describe, expect, it, vi } from "vitest";
import type { StopIndex } from "../stops/search";
import { type AskDeps, ask } from "./service";

/** A Claude that asks for one place, then answers; it records what it was sent. */
function fakeClaude() {
  const create = vi
    .fn()
    .mockResolvedValueOnce({
      stop_reason: "tool_use",
      content: [{ type: "tool_use", id: "t1", name: "find_place", input: { query: "Taipei" } }],
    })
    .mockResolvedValueOnce({ stop_reason: "end_turn", content: [{ type: "text", text: "Take the 14:00 train." }] });
  return { create, claude: { beta: { messages: { create } } } as unknown as AskDeps["claude"] };
}

const deps = (claude: AskDeps["claude"]): AskDeps => ({
  claude,
  otp: { query: vi.fn() },
  ingest: { busEta: vi.fn(), bikesNearby: vi.fn() },
  liveWindowMinutes: 45,
  index: {
    load: async () => [
      { id: "tra:1000", zh: "臺北", en: "Taipei", lat: 25.04, lon: 121.51, kind: "station", modes: ["RAIL"] },
    ],
  } as unknown as StopIndex,
  now: () => new Date("2026-11-12T13:30:00+08:00"),
});

describe("ask", () => {
  it("runs the tools Claude asks for and returns its answer", async () => {
    const { create, claude } = fakeClaude();
    const res = await ask(
      {
        messages: [{ role: "user", text: "Next train to Taipei?" }],
        locale: "en",
        position: { lat: 24.8, lon: 120.97 },
      },
      deps(claude),
    );
    expect(res).toEqual({ reply: "Take the 14:00 train." });
    const first = create.mock.calls[0]?.[0];
    expect(JSON.stringify(first.messages[0].content[0])).toContain("2026-11-12T13:30:00+08:00");
    const second = create.mock.calls[1]?.[0];
    const result = second.messages.at(-1).content[0];
    expect(result).toMatchObject({ type: "tool_result", tool_use_id: "t1" });
  });
});
