# Hand-off: where TWCommute stands (2026-11-08)

This is the summary of the sessions that built TWCommute so far, for continuing on another machine (next: a MacBook). Start here, then read the docs it points to.

## What TWCommute is
A multilingual (繁體中文 / English / 日本語 / 한국어) transit planner for Taiwan: MRT, TRA, HSR, buses and YouBike. It started from your Gemini "Taiwan Transit App Market Research" doc.

**Your decisions:**
- an indie product with revenue;
- a cross-platform mobile app;
- TypeScript everywhere;
- all of Taiwan from day one, starting with one region at a time.

**What sets it apart** (docs/PRODUCT.md):
- **Multi-stop days:** add stops along the way, with how long you stay at each.
- **YouBike + transit:** one trip can mix both, with warnings for docks that may be empty or full, and a backup station.
- **TPASS coverage:** each option says whether your monthly pass covers it.
- **Live or Scheduled:** every time is labelled.
- **No ads, no account.**

## Code layout
A pnpm monorepo: Node 22, pnpm 10, turbo, biome, vitest. `pnpm check` runs lint, typecheck and tests.

**apps/ingest** polls TDX for bus ETAs, YouBike and TRA delays, and serves:
- GBFS (YouBike) and GTFS-RT (TRA delays) to OpenTripPlanner;
- live ETAs to the API;
- the GTFS download, repair and trim CLIs;
- the Phase 0 data-audit CLI.

**apps/api** (Fastify):
- `/v1/plan`: trips with stops run as chained OTP searches;
- `/v1/search`, `/v1/stops/nearby`, `/v1/stops/:id/departures`, `/v1/bikes`, `/v1/health`.

**apps/mobile** (Expo SDK 57, RN 0.86, Expo Router, MapLibre RN 11, TanStack Query, zustand, i18next):
- The server address is set in Settings → Server.
- Android allows plain http.
- `eas.json` has a `preview` profile that builds an APK.

**packages/**
- `contracts`: zod schemas;
- `tdx`: the TDX client, with OAuth, a 5-per-61-s rate limiter and retries;
- `fares`: TPASS passes and coverage;
- `i18n`: strings in 4 languages.

**infra/**
- OTP 2.10 config templates;
- `docker-compose.yml`;
- scripts: `fetch-data.sh`, `otp-local.sh`, `try-it.sh`, `build-graph.sh`;
- `smoke/run.sh`: an end-to-end test on a synthetic city.

**docs/**
- `PRODUCT.md`: why and what;
- `ARCHITECTURE.md`: how;
- `DATA.md`: every data finding and measurement;
- `TRY_IT.md`: the step-by-step setup guide.

## Data findings (details in docs/DATA.md)
- **TDX free plan:** 5 requests/minute. Production live data for all cities needs about 60/min, so a paid plan.
- **TDX's national GTFS:**
  - It had 7 kinds of errors that stop OTP; `prepare-otp` repairs them.
  - Its fare files (7 GB) are dropped.
  - 187,930 service ids collapse to 445 calendars.
  - Taipei Metro appears twice, so the national copy is dropped.
- **Live bus matching:**
  - Taipei and New Taipei ETA rows lack `SubRouteUID`. They're matched through route lists and a GTFS stop index: 72% join in Taipei, 81% in New Taipei.
  - Hsinchu, intercity, Taichung and Kaohsiung rows carry `SubRouteUID`.
- **Timetables miss buses that TDX tracks live,** so stop boards also show live predictions.
- **All of Taiwan:** the graph takes 17 minutes and 12 GB to build and 7.5–9.3 GB to serve.
- **Trips with stops:** chained searches take 2–5 s; a single OTP search with stops timed out.

## Try it on your own computer: `infra/scripts/try-it.sh hsinchu|taipei`
- **Regions** (see the table below). Each builds into `data/otp-<region>`, and the downloads are shared, so switching to an already-built region only restarts.

| Region | Area | Build | Running | Live data |
| --- | --- | --- | --- | --- |
| Hsinchu | box 120.85,24.67,121.11,24.885 | 57 s, 1.6 GB | ~1.2 GB | City + County buses, 41 intercity routes, YouBike, TRA delays: ~4.2 TDX requests/min |
| Greater Taipei | box 121.28,24.85,121.80,25.30 | ~5 min, 3.9 GB | ~3.5 GB | Taipei City buses and YouBike: ~2/min |

- **Trim rule:** whole trips with two or more stops in the box, or one for trains, so HSR Hsinchu keeps its trains.
- **Intercity:** `BUS_INTERCITY_ROUTES=auto` asks TDX only for the region's intercity routes.
- **Script behaviour:**
  - waits for YouBike data before starting OTP;
  - stops early when TDX rejects the key;
  - `status` shows each feed's age;
  - refuses to run as root.
- **Remote server** (your setup): set `API_HOST=127.0.0.1` in `.env`.
  - The API listens on the server only; OTP and ingest always do.
  - The Windows laptop runs `ssh -N -o ServerAliveInterval=30 -o ExitOnForwardFailure=yes -L 0.0.0.0:3000:127.0.0.1:3000 you@server`.
  - On the laptop: set the Wi-Fi to Private, or add a firewall rule for port 3000.
  - The phone uses `http://<laptop Wi-Fi IP>:3000`.
  - Tested with a local SSH server; the Windows side is untested.
- **Checked on real Hsinchu data on 2026-10-13:**
  - station → 清華大學 (bus 182, 藍線1區, 5608 or YouBike);
  - → 高鐵新竹站 (Liujia line);
  - 竹北 → 縣政府 (65A, live);
  - live stop boards.

## The Android app
- **The file:** `TWCommute-1.0.0.apk` (about 27 MB, 64-bit), written to the repository root by a build. It is signed with the machine's Android **debug key**, which is fine for installing directly.
- **Debug key when you change machines:** copy `~/.android/debug.keystore` (on Windows `C:\Users\<you>\.android\debug.keystore`) to the new machine first. An APK signed with a different key won't install over the one on the phone; you'd have to uninstall it (and lose its settings) first.
- **R8 shrinking** is on (no renaming; keep rules in `apps/mobile/app.json`), with compressed native libraries.
- **Tried on a real phone and on the MuMu emulator.**
- **To build:**
  - **macOS / Linux** (Android SDK, NDK 27.1.12297006, JDK 17 or 21): `cd apps/mobile && npx expo prebuild -p android`, then `cd android && ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a`. The APK is in `android/app/build/outputs/apk/release/`.
  - **Windows:** `apps/mobile/scripts/build-apk.ps1` (works around the 260-character path limit; its header explains release signing).
  - **EAS:** `cd apps/mobile && npx eas-cli@latest build -p android --profile preview`. This needs a free Expo account, and `eas init` the first time.
- **After changing `app.json` plugins** (fonts, permissions), delete `apps/mobile/android/` so prebuild regenerates it.

## Open items and next steps
Updated 2026-10-24, after the first local session (Hsinchu running on a home Ubuntu server, app on a phone and the MuMu emulator; details in docs/DATA.md):

**Done:**
- Server set up; the APK builds on Windows with `apps/mobile/scripts/build-apk.ps1`.
- *May not run* warnings on buses during suspensions; a YouBike notice when nearby stations are closed.
- TPASS for the four 桃竹竹苗 passes (`verifiedAt` set): trains by station and class, intercity buses by where their stops are, YouBike free minutes.
- Search in Chinese and English whatever the app's language.
- The map opens where the user was last.
- Server discovery on the Wi-Fi and an optional access key (`API_TOKEN`).
- `try-it.sh autostart`.
- Calm map styles: OpenFreeMap Positron (light) and Dark (dark).
- **The Claude Design redesign** (2026-10-27, see below), with **pinyin over Chinese** that the user can switch on and off.

**The redesign** implements the "TWCommute redesign" Claude Design canvas (https://claude.ai/code/artifact/226675b4-4d06-45a5-94e8-47d2cdb9b4ab; its Foundations and Components boards are the spec):
- Tokens in `apps/mobile/src/constants/theme.ts`; the type scale in `components/themed-text.tsx`; countdowns and durations in Archivo Condensed (`assets/fonts/`, embedded by the `expo-font` plugin).
- Every screen restyled: home sheet (search, 拼 toggle, settings, two shortcut chips, Departures / YouBike), labelled stop pins and YouBike count pins on the map, plan, search, choose on map, route options (hero card with the countdown), route details (timeline), stop board, settings.
- **Pinyin:** `ThemedText` puts readings over Han characters when on (Settings → Display, or 拼 on the home screen; default on unless the app is in Chinese). `lib/pinyin.ts` reads Traditional text through `lib/t2s.ts` (generated from OpenCC by `scripts/gen-t2s.mjs`) so pinyin-pro gets words right; Taiwan readings are overridden there. `plain` turns it off for a text (the data credit, 日本語).
- **Checked on MuMu (light and dark, English, pinyin on):** home, YouBike tab and pins, settings, plan, search, route options, route details, stop board. It was past midnight, so no departure rows showed: check the departure rows and live countdowns in the daytime.
- **Fixed after that check but not yet seen on a device:** the walking dots stretching the route-details timeline; a YouBike-only trip's hero card (it now shows bikes to rent, not a departure countdown); overlapping stop pins (`spreadPins` keeps the ones that fit at the zoom); readings running together; the locate button fading out near the top; the data credit without pinyin. **Rebuild and check these first.**
- **Not built** (the design has them): in-trip mode and the Live Activity, zhuyin (注音), English names under Chinese stop names (the API sends one name per stop: it would need OTP's `name(language:)` in the queries and a second field in the contracts), the TPASS logo (a text plate stands in), the top-card hand-off motion, loading skeletons.

**Still open:**
1. **TPASS:** verify 基北北桃, 中彰投苗 and 南高屏 against their official pages (their station ranges, YouBike rules and intercity lists); the Airport MRT (A7–A22 for the Taoyuan passes) is still "may be covered".
2. **TDX:** email tdx@motc.gov.tw about 免審核 and the attribution wording; a paid plan is needed for wider live coverage.
3. **Release:** a real signing key (see the build script's header, or EAS).
4. **Measure:** run `infra/scripts/live-coverage.sh` for a normal day (Hsinchu County coverage), and check YouBike trips once the typhoon suspension ends.
5. **Suspensions** are inferred from live data only; TDX's bus news and TRA alerts could add the operators' own announcements.

## Repository state
- **Branch:** `claude/eager-lovelace-70z86n` on https://github.com/wislibot/TWCommute (public); the redesign and this hand-off are the latest commit. Everything is pushed, and no pull request is open.
- **The server** (Ubuntu, 192.168.0.101) runs the API, OTP and ingest; its `.env` holds the TDX key. Moving the development machine doesn't touch it.
- **Not in git:**
  - `.env`, which holds the TDX key: never commit it (the server has the only copy);
  - `data/` (downloads, graphs, logs);
  - `apps/mobile/android/` (generated);
  - `design-brief/` (the Claude Design prompt and screenshots of the old design; excluded locally).

## Resume on another machine
```bash
git clone --branch claude/eager-lovelace-70z86n https://github.com/wislibot/TWCommute.git   # or: git pull
cd TWCommute && corepack enable && pnpm install && pnpm check
```
- Copy the Android debug keystore over before building (see "The Android app").
- For an emulator on a Mac, use Android Studio's; give it a location with `adb emu geo fix 120.9716 24.8016` (Hsinchu Station: longitude first).
- A server of your own: `cp .env.example .env` and add `TDX_CLIENT_ID` / `TDX_CLIENT_SECRET`.

Suggested first message to a new Claude Code session: "Read docs/HANDOFF.md, then rebuild the APK and check the redesign fixes on the emulator."
