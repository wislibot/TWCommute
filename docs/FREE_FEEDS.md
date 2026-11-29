# Free city feeds instead of TDX

Research from 2026-11-10: which live data we can get without TDX points, what it saves, and the plan.

**Implemented** (steps 1–4 below): `apps/ingest/src/bike/open-data.ts`, `apps/ingest/src/bus/open-data.ts`, `apps/ingest/src/bus/demand.ts`. Ingest settings:
- `FREE_CITY_FEEDS` (default `true`) turns the free feeds on.
- `BUS_IDLE_MINUTES` (default 15; 0 polls always) controls how long a TDX bus feed keeps polling after the last rider's request.

Not done yet:
- Measure on the server how many Taipei / New Taipei free-feed rows join the GTFS.
- Taipei's YouBike file has no e-bike count, so Taipei stations show no e-bike split.
- There is no separate night slow-down; idle cities already stop polling at night.

## What TDX costs us

TDX charges basic data by calls and by volume, added together: 1 point per 1,500 calls plus 1 point per 150 MB (1 point = NT$1). Each feed ingest polls costs the same number of calls whatever its size, so **one feed polled every minute costs about 1 point a day** before data volume.

At ingest's default intervals (bus ETAs 60 s, YouBike 120 s, TRA 120 s, 30-day month):

| Feeds | All on TDX | With the free feeds below |
| --- | --- | --- |
| Bus ETAs: 22 cities + InterCity | 23 × 28.8 = 662 | 21 × 28.8 = 605 |
| YouBike availability: 15 cities | 15 × 14.4 = 216 | 10 × 14.4 = 144 |
| TRA delays | 14 | 14 |
| **Call points / month** | **≈ 893** | **≈ 763** |
| **With data volume (estimate)** | **≈ 1,250–1,600** | **≈ 900–1,100** |

Volume is estimated from Hsinchu, where it added about 40% (459 MB for 11,982 calls, 1–2 Nov). The feeds that go free are the biggest ones (Taipei and New Taipei buses, the large YouBike cities), so volume falls by more than the call count. Halving the intervals (bus 30 s, bike 60 s, as `docs/DATA.md` once assumed) doubles everything.

**So free feeds save about 25–35%, not everything.** Most of the 23 bus feeds are cities with no free alternative, and TDX charges per feed. The larger saving is polling only cities where someone is using the app (plan, step 3).

### The live map

The map shows buses from their GPS (TDX `RealTimeByFrequency`, one call per city) and TRA trains from TRA's live board (`TrainLiveBoard`, one national call). Both are polled from TDX only while someone has the map open over them: `VEHICLE_CITIES` (default none), every `VEHICLE_INTERVAL_S` (30 s), stopping `VEHICLE_IDLE_MINUTES` (3) after the last request, and the board every `TRA_BOARD_INTERVAL_S` (120 s). Taipei and New Taipei GPS comes from the cities' free `GetBusData.gz` instead, polled always. That file changes about once a minute. Polled only on demand, a map opened over a quiet city drew about a third of its buses standing until their second fix (live check 2026-11-27: 26–43% standing, against 4.5% once warm). For Hsinchu (two cities, about 33 KB and 24 KB a call) that is 4.5 calls a minute while the map is open, about 0.2 points an hour; nothing while it is closed. On the free plan's 5 calls a minute, either keep the vehicle cities to the region's two or raise `VEHICLE_INTERVAL_S`.

## Free feeds that work (checked 2026-11-10, no key)

All are listed on data.gov.tw under 政府資料開放授權條款－第1版, marked 免費.

**Bus ETAs**

| City | URL | Format | Notes |
| --- | --- | --- | --- |
| Taipei | `https://tcgbusfs.blob.core.windows.net/blobbus/GetEstimateTime.gz` | gzip JSON, 124 KB | 29,397 rows, 416 routes; updated within a minute of fetching |
| New Taipei | `https://tcgbusfs.blob.core.windows.net/ntpcbus/GetEstimateTime.gz` | gzip JSON, 130 KB | 34,280 rows, 637 routes. Also as CSV from `data.ntpc.gov.tw` (dataset 122907, "every 2 min") |

Rows are `{RouteID, StopID, EstimateTime, GoBack}`. `EstimateTime` is seconds, or a negative status: -1, -2, -3 and -4 appear, which look like TDX `StopStatus` 1–4 (not departed / not stopping / last bus gone / not running today). That reading is still to be confirmed against Taipei's field documentation. `GoBack` 0/1 is the direction; 2 and 3 appear on status rows. Stop lists with names and coordinates are at `…/blobbus/GetStop.gz` (1.4 MB).

**Bus lines, both directions.** The API reads three files per city (`blobbus` for Taipei, `ntpcbus` for New Taipei) for the directions TDX's GTFS lacks (615 is `TPE104710_0` alone). It reads them once a day, at 0 TDX calls (`apps/api/src/vehicles/city-shapes.ts`).

| File | Size (Taipei / New Taipei) | What the API uses |
| --- | --- | --- |
| `GetRoute.gz` | 77 / 97 KB | `pathAttributeId` (the GPS feed's `RouteID`, TDX's sub-route) → route `Id` |
| `GetBusShape.gz` | 3.4 / 3.3 MB | a bare JSON array of `{RouteID, SubRouteID, GoBack, wkt}`. `SubRouteID` is -1 for the route's own line. |
| `GetStop.gz` | 1.4 / 1.5 MB | ordered stops by `routeId` and `goBack`. `stopLocationId` is the pole that other routes' stops share. |

Measured 2026-11-26: where the GTFS has a direction, the city's line lies within 30 m of it (median 100%). Direction 0 is the same in both.

**YouBike availability and stations.** All five use YouBike's own station schema: `sno`, `sna`/`snaen`, `lat`/`lng`, `tot`, `sbi` (bikes), `bemp` (free docks), `act`, `mday`, and a YouBike 2.0 / 2.0E split in some of them. One file gives both the station list and availability, so it replaces both TDX calls.

| City | URL | Format |
| --- | --- | --- |
| Taipei | `https://tcgbusfs.blob.core.windows.net/dotapp/youbike/v2/youbike_immediate.json` | JSON, 955 KB, "every 1 min" |
| New Taipei | `https://data.ntpc.gov.tw/api/datasets/010e5b15-3823-4b20-b401-b1cf000550c5/csv/file` | CSV, "every 5 min" |
| Taoyuan | `https://opendata.tycg.gov.tw/api/dataset/5ca2bfc7-9ace-4719-88ae-4034b9a5a55c/resource/08274d61-edbe-419d-8fcc-7a643831283d/download` | JSON (dataset 28228; the newer 173677 has no station IDs) |
| Taichung | `https://newdatacenter.taichung.gov.tw/api/v1/no-auth/resource.download?rid=bf0fee92-9980-418c-a095-2eacf2eb49f6` | JSON, "every 10 min" |
| Kaohsiung | `https://openapi.kcg.gov.tw/Api/Service/Get/b4dd9c40-9027-4125-8666-06bef1756092` | JSON wrapped in `{data:{retVal:[…]}}` |

All five had the same `mday` (23:19:03 at 23:20), so they republish YouBike's central data and are as fresh as TDX's whatever their listed frequency.

**IDs match TDX.** TDX prefixes the city's own IDs with a city code. YouBike `StationUID` = `TPE` + `sno` (`TPE500101001` in our fixtures). Bus `RouteUID` = `TPE` + `RouteID`: the Phase 0 audit's `TPE10471` is route 10471, the first row of Taipei's feed. So adapters can output TDX-shaped rows, and GTFS, GBFS, the stores and the API stay as they are. Still to measure on the server: the share of Taipei and New Taipei feed rows that join to GTFS `stop_id`s, against the TDX numbers in `docs/DATA.md`.

## Listed but not usable yet

- **Tainan bus ETAs** (`soa.tainan.gov.tw`, dataset 85847): returned "API rate limit exceeded" on both tries, so the limit looks shared by all callers. Ask Tainan's transport bureau (臺南市政府交通局) for access.
- **Taichung bus ETAs**: the open datasets (83747, 83749) are samples. Live access is free but needs an application and signed authorisation to Taichung's transport bureau (臺中市政府交通局), and comes with usage limits. Check the terms allow commercial use.
- **Hsinchu City YouBike** (67781): a yearly spreadsheet, not live.
- **Every other city's buses and YouBike, intercity buses and TRA delays**: TDX only.

## Avoid

- **YouBike's own website API** (`apis.youbike.com.tw`): no open-data licence, so not safe to use in a paid product.
- **City apps' private endpoints** (for example Kaohsiung's iBus, which is being retired): unlicensed and can vanish at any time.

## Licence

政府資料開放授權條款－第1版 allows any use, including commercial products and sublicensing, with no fee. It is compatible with CC BY 4.0. **Attribution is a condition:** each provider must be credited in the 顯名聲明 format. Without that, use counts as never licensed. Add each city agency to `data-credit.tsx` next to the TDX credit:
- 臺北市政府交通局
- 臺北市公共運輸處
- 新北市政府交通局
- 桃園市政府交通局
- 臺中市政府交通局
- 高雄市政府交通局

City feeds come with no service guarantee. A URL or format can change without notice: Taoyuan has already published a replacement dataset without station IDs.

## Plan

1. **YouBike adapters.** One parser for the shared schema and five URLs, returning `TdxBikeStation`/`TdxBikeAvailability`-shaped rows. When a free feed fails a few polls in a row, fall back to TDX for that city and log it. This saves 5 stations calls and 5 availability calls.
2. **Taipei and New Taipei bus ETA adapter.** One gzip parser, two URLs, returning `TdxBusEta` rows: `StopUID` = city code + `StopID`, `RouteUID` = city code + `RouteID`, negative `EstimateTime` → `StopStatus`. `Direction` comes from the stop list (`GetStop.gz`, refreshed with the route lists), not the row's `GoBack`: the two disagree on about one in five live rows. It has the same TDX fallback, and falls back too when under half the feed's stops are in the loaded GTFS (a guard against wrong IDs).
3. **Poll only active cities.** Poll a TDX-backed city only while someone has used the app there in the last ~15 minutes. The API already knows each request's location. Poll right away when a quiet city becomes active; that first user may see scheduled times for a few seconds. Also slow down between about 00:30 and 05:00. Cost then follows how many cities have users at a time, not how many users there are. It never exceeds the table above, and at launch it is likely a few hundred points a month.
4. **Attribution** for each new provider (see Licence).
5. **Later:** apply for Taichung buses and ask Tainan about its limit. Both are small next to step 3.

Sources: [data.gov.tw dataset catalogue](https://data.gov.tw/datasets/export/csv) (datasets 129025, 122907, 137993, 146969, 28228, 136781, 173477, 85847, 83747, 83749, 67781); [TDX 收費要點 and 資料服務定價](https://tdx.transportdata.tw/pricing); [政府資料開放授權條款 (iThome)](https://www.ithome.com.tw/news/97922); [Taichung bus data application (e-櫃台)](https://eservices.taichung.gov.tw/Common/CaseFormDownload?pkid=25951).
