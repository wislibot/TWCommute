# TPASS and the phone wallet (Nov 26, 2026)

Research and a recommendation. Nothing here is built yet. Claims marked *reported* come from news
or guides, not from MOTC or an issuer; check them before building on them.

## What TPASS is today

**1.0, the monthly pass.** One price for 30 days of a living circle's buses, metro, local TRA trains
and YouBike, counted from the first ride.
- 基北北桃 (Keelung, Taipei, New Taipei, Taoyuan) is still NT$1,200, and MOTC's table lists the Airport
  MRT as covered.
- MOTC's table also has 北北宜 at NT$1,800 and 北北宜 + 基北北桃 at NT$2,300.
- The app's `packages/fares` has neither of those two.

**2.0, the frequent-rider rebate.** You pay per ride with a registered card, and money comes back
the next month. The rebate depends on how many rides you take in the month:

| Rides | Back |
|---|---|
| 11–30 rides on city buses, 公路客運 and short 國道客運 | 15% |
| 31 or more of those | 30% |
| 11 or more TRA rides (Taipei Metro too, *reported*) | another 2% |

- The rebate is on what you actually paid, after transfer discounts.
- Registration is at tpass.tw: up to 5 cards per issuer, and each card counts on its own.
- From the 25th of the next month, you collect the rebate by tapping the card at a convenience
  store or a top-up machine.

**2.0+** (since 2025-12-01). On 91 long-distance 國道客運 routes, 2 rides a month give 15% back and 4
rides give 30%. The cap is NT$2,500 per card per month (*reported*).

**Ways to pay.**
- LINE Pay Money's QR code joins the rebate from 2026-12-01 (*reported*).
- Taipei Metro took QR tickets from January 2026 and bank-card and phone-wallet taps from July 2026
  (*reported*). Buses still need a card.

## What the app already does

- The rider picks a pass (Plan, Settings).
- The API marks every trip covered, partial, not covered or unknown (`apps/api/src/plan/tpass.ts`).
- The trip card shows a TPASS badge.

Gaps found while researching:
1. **Airport MRT stays "unknown" for 基北北桃.** `METRO_CITY` leaves TYMC out because the 桃竹竹苗
   passes cover only A7–A22. Under 基北北桃 it is covered.
2. **Missing passes:** 北北宜 and 北北宜 + 基北北桃.
3. **Unchecked passes:** 4 of the 7 passes have `verifiedAt: null`.
4. **No rebate:** 2.0 isn't modelled at all, and no fares exist anywhere in the API, so neither the
   rebate nor what you pay without a pass can be computed yet.

## Ideas, best first

The rider's real question is "what does this cost me, and am I on the cheapest way to pay?" Each
idea answers part of it.

1. **Leg by leg on the trip (the trip map).**
   - Colour each leg on the itinerary: covered by your pass, or "you pay NT$xx".
   - Today the trip gets one badge, so "partial" doesn't say which leg costs money.
   - Needs: a fare per leg (TDX fare data costs calls, or GTFS fares in OTP if the feed has them).
2. **Pass or no pass, every month.** From the trips you start in the app, compare three totals:
   pay per ride with the 2.0 rebate, each 1.0 pass, and both. Then say it plainly: "The 1,200 pass
   saved you NT$420 in November" or "Skip the pass: the rebate gives you NT$180."
   - This is Pro's planned "TPASS savings" row, made useful.
   - Outside judge: last month's real rides and amounts from tpass.tw's own history, against the
     app's estimate.
3. **2.0 ride counter.** "8 of 11 bus rides this month; 3 more and all 11 get 15% back." It counts
   only trips started in the app, so call it an estimate and link to tpass.tw for the official count.
4. **Pass clock.** Record the day the 1.0 pass starts. Remind the rider 3 days before the 30 days
   run out, and on a long weekend suggest starting it after the holiday.
5. **Coverage on the map.**
   - When a trip leaves the living circle, shade the circle and name the last covered stop ("Your
     pass covers TRA to 埔心; 楊梅 onwards is extra").
   - The map already knows cities (`plan/city.ts`).
6. **Covered first.** When two trips are within 3 minutes of each other, rank the covered one first
   and say why ("Covered by your pass, 2 min slower").

Suggested order: fix gaps 1–3 first (data, cheap, and it makes every badge right), then idea 1, then
2 and 3 together, since they share the ride log.

## The phone wallet: my opinion

**Don't build a wallet. Build a card shelf.**

**We can't read or hold the cards.**
- An EasyCard's or iPASS's balance and history are locked with the issuer's keys.
- Only the issuer can put a card into Apple or Google Wallet.
- On iPhone, iPASS lets its own iPASS MONEY app read PLUS cards. EasyCard is not in Apple Wallet,
  and its talks with Apple stopped in 2025 (*reported*).
- A third-party app reading these cards would need keys we can't lawfully have.

**We shouldn't hold money.**
- Storing value or moving money needs a licence from the FSC (金管會). It also carries the issuers'
  liability.
- It would put us up against EasyWallet, iPASS MONEY and LINE Pay, which riders already have.

**What a card shelf does instead.** Settings → "What I tap with": EasyCard, iPASS, a bank card or
phone, LINE Pay QR. Add "registered for TPASS 2.0" and the 1.0 pass's start day. It drives ideas 1–4:
- the right price for each leg;
- the 2.0 counter, only for cards that count;
- the pass clock;
- a "tap with" hint at the gate (for example, "This bus needs your card; the MRT takes your phone").

For balance and top-ups, a button opens the issuer's app (EasyWallet, iPASS MONEY). The shelf keeps
only labels on the phone, so there are no card numbers to protect.

## Verify before building

- The 2.0 rules, the TRA and Taipei Metro +2%, and the NT$2,500 cap: check tpass.tw's own page.
- 北北宜 coverage, and its prices on the MOTC table.
- Whether a bank-card or phone tap at Taipei Metro counts for transfer discounts and the 2.0
  rebate.
- Whether TDX or OTP can give fares per leg, and what TDX fare calls cost.

## Sources

- TPASS 2.0 rebate and LINE Pay registration: https://www.mirrormedia.mg/story/20261116edi054 ,
  https://www.chinatimes.com/realtimenews/20261116002252-260405
- 2.0 Q&A (New Taipei): https://www.hakka-affairs.ntpc.gov.tw/archive/file/公共運輸常客優惠回饋QA.pdf
- 2.0+ for long-distance buses: https://udn.com/news/story/7266/9170585
- Rebate collection from May 2026: https://news.cnyes.com/news/id/6468412 , https://www.tpass.tw/news/86
- 基北北桃 1,200 and the Airport MRT: https://www.money101.com.tw/blog/%E5%8C%97%E6%8D%B7%E6%8D%B7%E9%81%8B-8-%E6%8A%98%E5%84%AA%E6%83%A0%E5%8F%96%E6%B6%88-%E5%B8%B8%E5%AE%A2%E6%96%B9%E6%A1%88%E6%90%AD%E8%B6%8A%E5%A4%9A%E7%9C%81%E8%B6%8A%E5%A4%9A
- EasyCard and Apple Pay: https://mrmad.com.tw/iphone-support-easycard-ipass ,
  https://tech.udn.com/tech/story/124457/9444849
- iPASS card reading on phones: https://www.i-pass.com.tw/Page/CardSensor
- Taipei Metro QR and phone taps: https://applealmond.com/posts/299288 ,
  https://sunandsky.jp/payment-in-taiwan/
