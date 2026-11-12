import { z } from "zod";

const EnvSchema = z.object({
  HOST: z.string().default("0.0.0.0"),
  PORT: z.coerce.number().int().default(3000),
  /** OTP GTFS GraphQL endpoint. */
  OTP_URL: z.string().default("http://localhost:8080/otp/gtfs/v1"),
  INGEST_URL: z.string().default("http://localhost:8081"),
  INTERNAL_TOKEN: z.string().optional(),
  /**
   * Access key for the app's API. When set, every /v1 route except /v1/health needs
   * `Authorization: Bearer <key>`; the app sends it from Settings → Server.
   */
  API_TOKEN: z.string().min(16).optional(),
  /** Requests per minute per IP for /v1/plan (routing is CPU-heavy). */
  PLAN_RATE_LIMIT_PER_MIN: z.coerce.number().int().positive().default(30),
  /**
   * Turns on Ask, the talking trip planner (POST /v1/ask), which calls Claude and costs money per
   * question. Off when unset.
   */
  ANTHROPIC_API_KEY: z.string().min(1).optional(),
  ASK_MODEL: z.string().default("claude-opus-5-5"),
  /** Questions per minute per IP for /v1/ask. */
  ASK_RATE_LIMIT_PER_MIN: z.coerce.number().int().positive().default(6),
  /** Bus legs departing within this window get the TDX live-ETA overlay. */
  LIVE_OVERLAY_WINDOW_MIN: z.coerce.number().int().positive().default(45),
});

export type Config = z.infer<typeof EnvSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return EnvSchema.parse(env);
}
