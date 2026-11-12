import type Anthropic from "@anthropic-ai/sdk";
import {
  type AskRequest,
  type AskResponse,
  type Departure,
  type Itinerary,
  type Locale,
  PlanRequest,
} from "@twc/contracts";
import { z } from "zod";
import { type PlanDeps, plan } from "../plan/service";
import { type StopIndex, searchStops } from "../stops/search";
import { nearbyStops, type StopDeps, stopDepartures } from "../stops/service";

export type AskDeps = PlanDeps &
  StopDeps & {
    index: StopIndex;
    claude: Pick<Anthropic, "beta">;
    model?: string;
  };

/** Tool rounds per question: find places, check departures, plan, maybe re-plan. */
const MAX_ROUNDS = 6;

/** Stable, so it caches: everything that changes per request goes in the user turn. */
const SYSTEM = `You are the trip planner inside TWCommute, a public transport app for Taiwan (buses, TRA trains, MRT, THSR, YouBike).
Riders talk to you, often by voice, in Chinese, English, Japanese or Korean. Reply in the language of their last message.

How to work:
- Turn place names into stops with find_place before planning. Prefer stations and well-known stops; if a name is ambiguous, pick the most likely one near the rider and say which you chose.
- For "when is the next bus/train" use nearby_departures (near the rider) or stop_departures (a stop you found).
- For trips, including days with several stops and a stay at each ("Dihua Street for 90 minutes, then the wharf"), call plan_trip once with every stop as a via, in order.
- Use the rider's position as the start when they don't say where they start.
- Times are Taiwan time (UTC+8).

How to answer: short, for reading on a phone or hearing aloud. Lead with the answer: which ride, when it leaves, from where, when they arrive. Two to four sentences, no markdown tables, no lists longer than three items. Say "scheduled" when a time is not live. Mention TPASS coverage when the plan reports it. Never invent times, routes or stops; if a tool finds nothing, say so and suggest what to try.`;

const PlaceSchema = z.object({
  lat: z.number(),
  lon: z.number(),
  label: z.string().max(200),
  stop_id: z.string().max(200).optional(),
});

/** A place in a tool's input (strict tool schemas are kept inline, no $ref). */
const PLACE_JSON = {
  type: "object",
  properties: {
    lat: { type: "number" },
    lon: { type: "number" },
    label: { type: "string" },
    stop_id: { type: "string" },
  },
  required: ["lat", "lon", "label"],
  additionalProperties: false,
} as const;

const TOOLS: Anthropic.Beta.BetaTool[] = [
  {
    name: "find_place",
    description:
      "Find stops and stations by name (Chinese, English or pinyin). Returns up to 6 matches with id, name, position and modes.",
    input_schema: {
      type: "object",
      properties: { query: { type: "string", description: "A stop, station or area name." } },
      required: ["query"],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: "nearby_departures",
    description:
      "The next departures at the stops nearest a position (usually the rider's), with live times when known.",
    input_schema: {
      type: "object",
      properties: { lat: { type: "number" }, lon: { type: "number" } },
      required: ["lat", "lon"],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: "stop_departures",
    description: "The next departures at one stop, by the id find_place returned.",
    input_schema: {
      type: "object",
      properties: { stop_id: { type: "string" } },
      required: ["stop_id"],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: "plan_trip",
    description:
      "Plan a trip by public transport and YouBike, optionally through stops where the rider stays a while. Returns the best options with legs, times and TPASS coverage.",
    input_schema: {
      type: "object",
      properties: {
        from: PLACE_JSON,
        to: PLACE_JSON,
        vias: {
          type: "array",
          description: "Stops along the way, in order, each with how long the rider stays.",
          items: {
            type: "object",
            properties: { place: PLACE_JSON, dwell_minutes: { type: "integer" } },
            required: ["place", "dwell_minutes"],
            additionalProperties: false,
          },
        },
        time: { type: "string", description: "ISO 8601 with +08:00 offset; omit for now." },
        arrive_by: { type: "boolean", description: "True when `time` is when to arrive, not leave." },
      },
      required: ["from", "to"],
      additionalProperties: false,
    },
    strict: true,
  },
];

const PlanTripInput = z.object({
  from: PlaceSchema,
  to: PlaceSchema,
  vias: z.array(z.object({ place: PlaceSchema, dwell_minutes: z.number().int() })).optional(),
  time: z.string().optional(),
  arrive_by: z.boolean().optional(),
});

const place = (p: z.infer<typeof PlaceSchema>) => ({
  lat: p.lat,
  lon: p.lon,
  label: p.label,
  ...(p.stop_id ? { stopId: p.stop_id } : {}),
});

const hhmm = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Taipei" });

function departureLine(d: Departure, now: number): string {
  const at =
    d.live?.etaSeconds != null
      ? Date.parse(d.live.asOf) + d.live.etaSeconds * 1000
      : Date.parse(d.estimated ?? d.scheduled);
  const route = [d.trainClass, d.routeShortName].filter(Boolean).join(" ") || d.mode;
  const minutes = Math.max(0, Math.round((at - now) / 60_000));
  return `${d.mode} ${route} to ${d.headsignEn ?? d.headsign ?? "?"}: ${hhmm(new Date(at).toISOString())} (in ${minutes} min, ${d.realtime})${d.serviceAlert ? `, may not run (${d.serviceAlert})` : ""}`;
}

function itineraryLines(it: Itinerary, i: number): string {
  const legs = it.legs
    .filter((l) => l.mode !== "WALK" || l.durationSeconds >= 120)
    .map((l) => {
      const route = [l.route?.trainClass, l.route?.shortName].filter(Boolean).join(" ");
      const risk = l.dockRisk && l.dockRisk.level !== "low" ? ` [dock risk ${l.dockRisk.level}]` : "";
      return `  - ${l.mode}${route ? ` ${route}` : ""}${l.headsign ? ` to ${l.headsignEn ?? l.headsign}` : ""}: ${l.from.name} ${hhmm(l.start.estimated ?? l.start.scheduled)} → ${l.to.name} ${hhmm(l.end.estimated ?? l.end.scheduled)} (${l.realtime})${risk}`;
    });
  const tpass = it.tpass ? `, TPASS ${it.tpass.coverage}` : "";
  return [
    `Option ${i + 1}: ${hhmm(it.start)}–${hhmm(it.end)}, ${Math.round(it.durationSeconds / 60)} min, ${it.transfers} transfers${tpass}`,
    ...legs,
  ].join("\n");
}

async function boardText(id: string, deps: AskDeps, now: number): Promise<string> {
  const board = await stopDepartures(id, deps);
  if (!board) return `No stop with id ${id}.`;
  const lines = board.departures.slice(0, 8).map((d) => departureLine(d, now));
  return [`${board.stop.name}${board.stop.nameEn ? ` (${board.stop.nameEn})` : ""}:`, ...lines].join("\n") || "none";
}

/** Run one tool; errors go back to Claude as text so it can try something else. */
async function runTool(
  name: string,
  input: unknown,
  locale: Locale,
  deps: AskDeps,
  state: { plan?: PlanRequest },
): Promise<string> {
  const now = (deps.now?.() ?? new Date()).getTime();
  switch (name) {
    case "find_place": {
      const { query } = z.object({ query: z.string() }).parse(input);
      const hits = (await searchStops(query, locale, { index: deps.index })).slice(0, 6);
      return hits.length
        ? hits.map((h) => `${h.id} | ${h.name} | ${h.kind} | ${h.modes.join(",")} | ${h.lat},${h.lon}`).join("\n")
        : `Nothing matches "${query}".`;
    }
    case "nearby_departures": {
      const { lat, lon } = z.object({ lat: z.number(), lon: z.number() }).parse(input);
      const stops = (await nearbyStops(lat, lon, 400, deps)).slice(0, 3);
      if (!stops.length) return "No stops within 400 m.";
      const boards = await Promise.all(stops.map((s) => boardText(s.id, deps, now)));
      return stops.map((s, i) => `[${Math.round(s.distanceMeters ?? 0)} m] ${boards[i]}`).join("\n\n");
    }
    case "stop_departures": {
      const { stop_id } = z.object({ stop_id: z.string() }).parse(input);
      return boardText(stop_id, deps, now);
    }
    case "plan_trip": {
      const args = PlanTripInput.parse(input);
      const req = PlanRequest.parse({
        from: place(args.from),
        to: place(args.to),
        vias: (args.vias ?? []).map((v) => ({ place: place(v.place), dwellMinutes: v.dwell_minutes })),
        ...(args.time ? { time: args.time } : {}),
        arriveBy: args.arrive_by ?? false,
        locale,
      });
      const res = await plan(req, deps);
      state.plan = req;
      if (!res.itineraries.length) return `No routes found${res.errors[0] ? `: ${res.errors[0].message}` : ""}.`;
      return res.itineraries.slice(0, 3).map(itineraryLines).join("\n\n");
    }
    default:
      return `Unknown tool ${name}.`;
  }
}

/** Answer a rider's question with Claude, which looks things up with the app's own data. */
export async function ask(req: AskRequest, deps: AskDeps): Promise<AskResponse> {
  const now = deps.now?.() ?? new Date();
  const context = [
    `Now: ${now.toLocaleString("sv-SE", { timeZone: "Asia/Taipei" }).replace(" ", "T")}+08:00.`,
    req.position ? `Rider's position: ${req.position.lat}, ${req.position.lon}.` : "Rider's position: unknown.",
    `App language: ${req.locale}.`,
  ].join(" ");
  const messages: Anthropic.Beta.BetaMessageParam[] = req.messages.map((m, i) =>
    m.role === "user" && i === req.messages.length - 1
      ? {
          role: "user",
          content: [
            { type: "text", text: context },
            { type: "text", text: m.text },
          ],
        }
      : { role: m.role, content: m.text },
  );
  const state: { plan?: PlanRequest } = {};

  for (let round = 0; round <= MAX_ROUNDS; round++) {
    const response = await deps.claude.beta.messages.create({
      model: deps.model ?? "claude-opus-5-5",
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low" },
      system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
      tools: round < MAX_ROUNDS ? TOOLS : [],
      messages,
    });
    if (response.stop_reason === "refusal") return { reply: "Sorry, I can't help with that one." };
    const uses = response.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
    if (response.stop_reason !== "tool_use" || uses.length === 0) {
      const reply = response.content
        .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
        .map((b) => b.text)
        .join("\n")
        .trim();
      return { reply: reply || "Sorry, I couldn't work that out.", ...(state.plan ? { plan: state.plan } : {}) };
    }
    messages.push({ role: "assistant", content: response.content });
    const results = await Promise.all(
      uses.map(async (u): Promise<Anthropic.Beta.BetaToolResultBlockParam> => {
        try {
          return {
            type: "tool_result",
            tool_use_id: u.id,
            content: await runTool(u.name, u.input, req.locale, deps, state),
          };
        } catch (err) {
          return {
            type: "tool_result",
            tool_use_id: u.id,
            content: `Error: ${(err as Error).message}`,
            is_error: true,
          };
        }
      }),
    );
    messages.push({ role: "user", content: results });
  }
  return { reply: "Sorry, that took too many steps. Try asking more simply." };
}
