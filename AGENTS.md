# TWCommute: rules for every agent

Transit app for Taiwan. pnpm 10 workspace with Turborepo: `apps/api` (planner API), `apps/ingest` (live data),
`apps/mobile` (Expo app, see `apps/mobile/AGENTS.md`), `apps/web` (site), `packages/*` (contracts, fares, i18n, tdx).

These rules come from the owner. They hold for every agent and every model. If a task brief conflicts with
them, stop and ask instead of choosing.

## Never

- Never commit `.env` files. Never print secrets or the value of any env variable.
- Never read `cloudflare.env`. Never handle the Resend or Supabase API keys.
- Never type a password, a sudo password or the phone's PIN. The owner types those.
- Never push to GitHub, and never merge into another branch, unless the owner asked for that push or merge.
- Never use or stop anything on ports 8081 or 3000. They belong to another project on this Mac (Talan). Do not
  draw in Talan's Figma file; bind the TWCommute file.
- Never add Claude or any paid per-call model to the product. The app's own features run without them.
- Never hand-edit `apps/mobile/ios` or `apps/mobile/android`. They are generated.
- Never use Prettier. Formatting is Biome at width 120.

## Ask the owner first

- Any commit on the main checkout. Leave `.DS_Store`, `.claude/` and the local change in
  `apps/mobile/tsconfig.json` out of every commit.
- Any deploy, restart or change on the server. Deploys go over the SSH connection the owner opens, by the
  recipe in Claude's memory note `map-stops-in-view` (push to `deploy-incoming`, then `merge --ff-only` on the
  server). No other way.
- Any call that spends TDX quota. Planner test calls: YouBike off unless it makes no TDX call, a time a day or
  more ahead, about 3 seconds apart, sent with curl.
- Entering the owner's personal data into any form.
- Changing a setting on the phone, or leaving a test build on it. After a phone test the phone's own build
  goes back on and is checked.

## Shared things: one agent at a time

- There is one phone (Xiaomi 14), one Android emulator and one iOS simulator. The simulator is shared with
  another project. Only one agent uses a device at a time, and only when its brief says so.
- Phone screenshots and location data show the owner's surroundings. Never print coordinates. Prefer the
  emulator for captures.
- Metro for this app runs on 8082. A second checkout uses 8083 (`expo start --port 8083`, and
  `RCT_METRO_PORT=8083` for an iOS build). Local port 18081 is taken by a forward to the server.
- Native builds and device tests happen in the main checkout only. A new worktree has no `ios` or `android`
  folder; do not generate them there.

## Before saying a task is done

- Run `pnpm lint`, `pnpm typecheck` and `pnpm test`, or the same three for the package you changed.
- Mobile dependencies go in with `npx expo install`. Read the versioned Expo docs before touching an Expo API
  (`apps/mobile/AGENTS.md`).
- Report what you ran and what it printed, the files you changed, and what you did not check.

## Working with several agents (Orca)

Set by the owner on 5 Dec 2026. Change it here, not in a brief.

- One coordinator talks to the owner: Claude. It keeps its own context small. It does not read logs or large
  files itself; it asks for a summary with evidence.
- Searching, reading and research stay with the coordinator's own subagents, run on `claude-sonnet-5-5` at high
  effort and named in the call. A separate worker is for an independent code change that needs its own checkout.
- At most 2 workers run at once. A worker never starts another worker.
- Worker models: `claude-opus-5-5` to implement, `claude-sonnet-5-5` at high effort for a small change with
  tests, Antigravity `gemini-4-hydrogen-high` for bulk mechanical edits with a checkable result, Antigravity
  `gemini-4-neon-high` as a second reviewer of a finished change. No Haiku, no Carbon, no Antigravity Orchestrator
  entries. Check each reviewer finding against the code before acting on it. If `agy models` no longer lists one
  of these names, stop and ask.
- The coordinator picks a worker's model and effort from these signs, not from a guess at how hard the task is.
  Take the first that fits:
  1. The same edit in many files, with a result a command can check: Hydrogen.
  2. It touches planner, map camera or journey code; or it crosses two apps or changes an API contract; or no
     test can fail for it (screens, motion, speed): Opus at high effort.
  3. Small, inside one package, with tests: Sonnet at high effort.
  4. Anything else: Opus at medium effort.
  A worker whose checks fail runs again on the same model, one effort step up.
- The coordinator's seat runs on `claude-opus-5-5` at high effort, set when the chat starts. It hands a piece to
  a `claude-fable-5-2` subagent, also at high effort, when the cause is unknown (a crash, a slowdown, wrong
  data), when a design choice has no test to settle it, or when a fix has already failed twice.
- A worker works only in its own worktree. It may commit to its own branch when its brief says so. It never
  pushes, never merges, never touches the server, a device, TDX quota or anything under "Ask the owner first".
  If it needs one of those, it asks the coordinator and stops.
- If a worker stops on a usage limit, the coordinator tells the owner once and waits. No retry loop.
