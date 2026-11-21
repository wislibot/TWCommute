# TWCommute — product assessment and plan

This reviews the Gemini-generated report *"Taiwan Transit App Market Research"* (Google Doc), checks its claims, and sets the product direction.

## Verdict

**Build it, but as a focused tool, not "a better Google Maps".** The idea is sound and very buildable: Taiwan publishes national transit data through TDX, and OpenTripPlanner is a mature open-source router. But the report overstates the gap. Google Maps, Apple Maps and Citymapper already cover Taiwan, so winning means doing the few things they don't.

## What the report got wrong or outdated

| Report claim | What we found |
| --- | --- |
| Google Maps "relies heavily on static timetables" for buses and "excludes YouBike routing". | Google Maps has shown **live bus arrivals in Taiwan since January 2017** (Taipei, New Taipei, Taoyuan, Taichung, Kaohsiung), and shows YouBike availability; bike-share was added to directions in Taipei/New Taipei. Apple Maps covers Taiwan transit and YouBike too. ([technews](https://technews.tw/?p=216674), [bnext](https://www.bnext.com.tw/article/54035/google-maps-youbike), [AppleInsider](https://appleinsider.com/articles/17/10/13/apple-maps-transit-directions-go-live-in-taiwan)) |
| Nobody does unified multimodal routing. | **Citymapper covers all of Taiwan**, and local apps (台灣交通 "智慧轉乘", 台灣鐵道通) plan across modes. ([Citymapper](https://content.citymapper.com/news/2388/citymapper-lai-tai-wan-la)) |
| Commuter Pro at NT$490/year. | **Bus+ PRO is NT$45/month or NT$445/year**, so NT$490 is above the incumbent. Citymapper was sold to Via in 2023 with most investors not getting their money back, so consumer transit apps are hard to monetize. ([App Store](https://apps.apple.com/tw/app/bus-%E5%85%AC%E8%BB%8A%E5%8B%95%E6%85%8B-%E8%87%BA%E9%90%B5-ubike-%E6%9F%A5%E8%A9%A2/id967861325), [TechCrunch](https://techcrunch.com/?p=2501182)) |
| TPASS is flat-rate, with 710k monthly users. | TPASS 2.0 adds **frequent-rider rebates**. About **982k people a month** used TPASS 1.0 + 2.0 in December 2025. ([CTEE](https://www.ctee.com.tw/news/20251204701134-430104)) |
| A detailed TDX tier/point table. | Not confirmed. MOTC only states six tiers at **NT$200–20,000+/month**, with 50% off for academic/public-interest users. **GTFS downloads are free while in Beta.** ([MOTC](https://www.motc.gov.tw/ch/app/news_list/view?module=news&id=14&serno=44e2cc94-8a1b-4fc0-b70e-f07551a05e2a), TDX GTFS spec) |
| Multi-stop transit needs a custom concatenated pipeline. | OpenTripPlanner 2.7+ supports `via` stops with `minimumWaitTime` natively, but on the full-Taiwan graph one via search takes 18–24 s. We chain plain searches per segment instead (about 2–3 s each), which also controls the stay exactly. |
| TDX provides GTFS-Realtime for routing. | TDX docs list GTFS-RT, but say its **delivery mechanism is "in progress"**; only static GTFS is downloadable. We use TDX's native bus ETA and TRA delay APIs instead (see ARCHITECTURE.md). |

Confirmed: 8.57M visitors in 2025, 76.4% independent travelers ([CNA](https://www.cna.com.tw/news/ahel/202601260266.aspx), [UDN](https://udn.com/news/story/7266/9668089)); UMAJI's failure (~NT$150M, ~23k downloads, ~2k active users; Control Yuan correction) ([Mirror Media](https://www.mirrormedia.mg/story/20200813edi017)).

## Positioning: what we do that others don't

1. **Multi-stop transit days.** "MRT to Dihua St, stay 90 min, bus to Dadaocheng Wharf, then home." Google Maps disables stops along the way in transit mode; Citymapper has none either.
2. **YouBike and transit in one trip, with dock risk.** We warn when the pickup has few bikes or the drop-off few docks, and suggest a backup station.
3. **TPASS-aware.** Every route says whether your pass covers it.
4. **Truly multilingual and calm.** zh-TW, English, Japanese, Korean; station codes always shown; no ads while you move (one ad card only while you wait at a stop); **no account needed** (an optional one keeps places on every phone) (UMAJI's sign-up wall was one of its failures).

## Users

- **Independent travelers** (8.57M/yr): language barriers, confusing buses, day itineraries with several stops.
- **Foreign students and residents** (>140k students, >1.19M foreign residents and workers): daily bus/YouBike commutes, Chinese-only local apps.
- **Domestic TPASS commuters** (~1M/month): the hardest to win (Bus+ and Google habits); target with multi-stop errands and pass coverage.

## Business model (indie)

| Tier | Price | Includes |
| --- | --- | --- |
| Free | — | Routing, live arrivals, YouBike map, 4 languages, up to 2 stops along the way, 3 saved places named any way, one ad card only while waiting at a stop |
| Pro | NT$45/month or NT$390/year | Up to 5 stops, more saved places, saved routines + departure alerts, dock-risk alerts, later widgets / Live Activities |
| Tourist Pass | NT$99 / 14 days (non-renewing) | Pro for a trip |
| Later | commission | THSR / day-tour affiliate links (Klook, KKday) |

**Before payments: the Pro test sheet.** Settings → TWCommute Pro, "Add a stop" once a day already has the 2 free stops, "Add a place" once 3 are saved, or the link `twcommute://pro` shows what Pro would add and its three prices, asks what feels fair per month, and offers "Tell me when Pro is ready". Nothing can be bought. Each step is sent to `POST /v1/interest` with only the day, the choice, the language and the platform, plus whether this install is doing it for the first time (so people are counted without any id). The API appends them to `INTEREST_PATH`; read the results with `pnpm --filter @twc/api exec tsx src/interest-cli.ts <INTEREST_PATH>`. Pass: at least 5% of the people who open it ask to be told, and NT$45 sits inside the range people call fair.

**Saved places.** No fixed Home, Work and School: a rider saves up to 3 places and names them in any language. With no fixed kinds, Home's next-trip card orders places by the rider's own habit: the place they most often set off to within 2 hours of this time of day comes first (`nextPlaces`, kept on the phone). Settings from before this change keep their places, named Home, Work and School in the rider's language.

**Waiting card ad.** During a trip, once the rider has stood within 60 m of the boarding stop for 10 s and the ride leaves in 3 minutes or more, the trip sheet rises a little and shows one AdMob native ad under "While you wait", laid out like the app's own cards with an "Ad" label and the AdChoices icon (`components/wait-ad.tsx`, rule in `lib/wait-ad.ts`). It never shows while walking or riding, stays while the rider paces at the stop, leaves when the ride is under 3 minutes away and does not come back for that ride. Requests are non-personalised and rated PG, and the ad SDK starts only when the first ad is wanted. Development builds use Google's test ad unit and test app ids; release builds show nothing until the real unit ids are set in `EXPO_PUBLIC_ADMOB_NATIVE_IOS` / `_ANDROID` and the real app ids replace the test ones in `app.json`. Design and motion: Figma, "Waiting card · while you wait (Nov 20)".

**Accounts (optional).** TWCommute works fully without one; the profile (avatar on Home) offers sign-in with Apple (iPhone), a 6-digit code by email, and later Google. An account keeps saved places, their names, the hours a rider usually goes to them, language, TPASS and home layout on every phone; live location, the server setting and trips never leave the phone. Supabase (project `uorkjocxpidvafkpksko`, free tier) holds only accounts: one `profiles` row per rider with row-level security (`supabase/migrations`), and `delete_my_account()` behind "Delete account". Transit data stays on our own API, so the free tier (500 MB, 5 GB egress a month) only carries a few KB per rider. Sync (`lib/account.ts`, rule in `lib/account-sync.ts`): the first time an account meets a phone both copies are kept (the account's places first, the same place by id, name or within 50 m counted once, up to the free 3); after that the copy changed last wins whole, so deletions stick. Sign-in email goes through Resend from `login@twcommute.com` (custom SMTP; template in `supabase/templates/sign-in.html`, 8-digit code plus link, in the rider's language). Before launch: enable the Apple provider with client id `app.twcommute`, back up `profiles` weekly with `pg_dump` from the home server (the free tier keeps no backups), and later verify Supabase tokens on our API for Pro endpoints.

**Profile.** Home's corner shows the rider's avatar (their email's first letter, or a person when signed out) instead of a Settings button. It opens a sheet over Home, so the map stays where it was: who they are (tap to sign in or manage the account), tiles for Places and Trips, the place buttons, the last two trips with "Again" (plan the same destination from where you are now), and Settings last. Places get their own page (rename, move, remove, add); Trips lists every trip started with Start, by Taipei day, kept only on the phone (`lib/trips.ts`, at most 100) and clearable. Settings keeps Pro, Home layout, language, pinyin, TPASS, server and about. Designs: Figma "Profile & Settings · Top 3 (Nov 22)", option 1. Offline cities (from the design) wait for offline maps (Phase 3).

Subscriptions via RevenueCat (App Store / Play billing). Costs are mostly fixed: one VM for OTP plus the TDX tier, and they do not grow with users.

## Risks

| Risk | Mitigation |
| --- | --- |
| Google Maps habit | Lead with what Google can't do (multi-stop, YouBike + transit, TPASS); acquire foreigners first (student orientations, expat groups, travel forums). |
| Live bus data quality | Label every time "Live" or "Scheduled"; fall back to timetables when feeds are stale. |
| TDX cost and terms | Server-side polling only; usage is fixed by polling intervals, not users. Verify the tier and attribution terms in Phase 0. |
| Low willingness to pay | Price at or below Bus+; keep fixed costs small; a tourist pass suits short stays. |
| Data mapping assumptions | Phase 0 audit (docs/DATA.md) verifies GTFS ↔ TDX id matching before launch. |

## Roadmap

- **Phase 0, data audit (go/no-go):** TDX key, GTFS download, validation, OTP graph build, live-data coverage per city, TDX tier. See docs/DATA.md.
- **Phase 1, MVP:** ingest, OTP, API, and the mobile app in this repo; internal TestFlight / Play testing with foreign students.
- **Phase 2, launch:** RevenueCat Pro + Tourist Pass, saved routines and alerts, dock-risk v2 (historical probabilities), verified TPASS data, store listings in 4 languages, privacy policy, production VM.
- **Phase 3:** iOS Live Activities and widgets, offline maps, fare amounts, affiliate links, POI geocoder, web planner.
