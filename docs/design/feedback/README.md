# Satisfying moments: motion, sound and haptics

Three ideas for making TWCommute's key moments feel done: starting a trip, waiting and boarding, and a
YouBike rent or return. Each vehicle moves, sounds and buzzes like the real one, and every piece of
feedback also answers the rider's question at that moment with data the app already has.

- **Figma:** file *TWCommute*, page *Layout explorations · English*, section *Satisfying moments · Top 3
  (Nov 25)* (research, brainstorm, specs, timelines). The five *Motion ·* frames to its right play with
  press play.
- **Clips with sound:** `video/*.mp4`. Silent Figma exports are in `video/raw/`, and the sound times are in
  `video/plan.json`.
- **Sounds:** `sounds/*.wav` (Android) and `sounds/*.caf` (iOS), plus waveforms in `sounds/svg/`.
- **Haptics:** `haptics/*.ahap` (iOS Core Haptics, with the haptic and its sound in one pattern) and
  `haptics/android.json` (VibrationEffect compositions plus plain-waveform fallbacks).
- **Motion tokens:** `motion.json` holds the curves and springs per vehicle.

## The three ideas

1. **Tap in.** Press Start and a light runs round the button like a card reader's ring. When the ring
   closes the 嗶 plays, the buzz fires and the button turns green ("Tapped in"). The route then lights
   up leg by leg and the trip tucks into the Dynamic Island. Everything finishes 0.98 s after the
   finger lifts, and nothing blocks the rider.
2. **Here it comes.** The vehicle moves on the approach track only when real data moves it. One stop
   away it plays its own sound and buzz, so the phone can stay in the pocket. At the stop each mode
   behaves differently:
   - **Bus:** a full-screen card with the route number big enough to hold up, the plate to check and
     招手, "wave it down".
   - **MRT:** the screen parts like the platform doors.
   - **TRA:** rail-joint clacks slow into the arrival, and any delay is said plainly.
   - **HSR:** an exact glide that stops to the second.

   Boarding folds the card into "On board · N stops".
3. **Click (YouBike).** On rent, the lock's shackle snaps open with a latch click and two bell rings. A
   ring counts the 30-minute fare block as you ride. At 25 min a nudge names the nearest dock and its
   free spaces. On return the latch clicks again, the ring closes green and a summary appears. The
   summary says plainly that only the dock confirms the lock.

## One sound family

Every sound uses the E-major pentatonic scale and the shape of Uber's sonic "tap": an opening
interval, a short pause, then a release. Each vehicle voices it in its own material:

| Vehicle | Sound | iOS sharpness / Android primitive |
|---|---|---|
| Bus | wooden marimba, then the doors' "psh" | 0.15–0.25 / THUD |
| MRT | glass bell | 0.85–0.95 / CLICK |
| TRA | reed horn over rail clacks | 0.5–0.7 / TICK |
| HSR | rising air, then pure high tones | swell, then 0.8–0.95 / SLOW_RISE + CLICK |
| YouBike | dock latch and bicycle bell | 1.0 latch / CLICK + TICK |

Rising notes mean "coming" or "go", and falling notes mean "missed". The loudness tiers (ITU-R
BS.1770 momentary loudness) are:
- alerts −16 LUFS;
- YouBike milestones −17 LUFS;
- confirmations −19 LUFS.

| File | Plays when | Anchor (the onset that lands on the key frame) |
|---|---|---|
| `tapin` | the reader ring closes | 0 |
| `approach_<mode>` | the vehicle reaches one stop away | 0 (TRA 0.23 s, HSR 0.30 s: their clacks and air come first) |
| `arrive_<mode>` | the vehicle stops at your stop | 0 (TRA 0.38 s, HSR 0.34 s) |
| `board` | the journey engine's `board` event | 0 |
| `missed` | the `missed` event (soft, falling) | 0 |
| `bike_rent`, `bike_nudge`, `bike_return` | the rider's tap, 25:00 of the block, the rider's tap | 0 |

## Regenerate

```bash
python3 docs/design/feedback/make_feedback.py
```

That command rewrites the sounds, haptics and `motion.json`. Then lay the sounds onto the clips again:

```bash
cd docs/design/feedback && swiftc -O media.swift -o /tmp/media && python3 -c "import json,subprocess; p=json.load(open('video/plan.json')); [subprocess.run(['/tmp/media','mux',f'video/raw/{c}.mp4',f'video/{c}.mp4',*[f'sounds/{n}.wav@{t}' for n,t in s.items()]]) for c,s in p.items() if c!='about']"
```

## The judge

The judges in `judge/` measure the files and never look at how they were made. Their latest output
is in `judge/sound_report.txt` and `judge/frame_report.txt`.

Sounds: `python3 docs/design/feedback/judge/sound_judge.py docs/design/feedback`. All 14 pass.
- Loudness: 0.0 dB apart within each tier.
- Peaks: −13.7 to −4.1 dBFS.
- Energy at 1–5 kHz: alerts keep 70–100% there.
- Sync: every buzz lands within 4 ms of its sound's onset.
- Distinctness: the four arrival sounds differ in 2–3 measured features.

Motion: run `media frames video/raw/<clip>.mp4 <dir>/<m1|m2a|m2b|m2c|m3>`, then
`python3 judge/frame_judge.py <dir> video/plan.json`. All checks pass at Figma's 30 fps export:
- Response to a finger: 33 ms.
- Each sound against the frame of its key moment: 3–33 ms (one frame is 33 ms).
- UI transitions: 167–367 ms.
- Whole sequences: 0.98 s and 0.57 s.
- Flashes: at most 0.5 per second.
- Text contrast in key frames: 4.9:1 or better.

**Not verified yet:**
- How the haptics feel on a real phone (iPhone, and the Xiaomi 14).
- Whether riders can tell the vehicles apart by ear, which needs a listening test.
- Loudness on a real bus or platform.

## In the app (Nov 25)

| Piece | Where |
|---|---|
| Native player (Core Haptics with the sound in the pattern; SoundPool and VibrationEffect) | `apps/mobile/modules/feedback` (assets synced by `make_feedback.py`) |
| `cue()`, `alertCue()` (on screen: the cue; in a pocket: a notification carrying the cue) | `apps/mobile/src/lib/feedback.ts` |
| "One stop away" and "here" from the live vehicle, else the departure time | `apps/mobile/src/lib/wait-cues.ts` (+ tests), wired in `components/journey-runner.tsx` |
| Fare blocks and the 25-minute nudge | `apps/mobile/src/lib/bike-ride.ts` (+ tests) |
| 1 · Tap in | `components/tap-in-button.tsx` (itinerary screen); route lights up leg by leg and the banner drops in (`app/journey.tsx`) |
| 2 · Here it comes | `components/line-strip.tsx` (vehicle physics), `wait-strip.tsx`, `hail-card.tsx`, `arrival-doors.tsx` |
| 3 · Click | `components/bike-ride.tsx`, `useJourney().bike` |
| Motion tokens | `apps/mobile/src/constants/motion.ts` |
| Settings: Sounds, Vibration, Hear them | `app/settings.tsx` |

## Building it

- **Triggers:** use the journey engine's existing events (`board`, `missed`, `getOffSoon`,
  `getOffNow`, `alight`, `arrived`). Add "one stop away" and "at your stop" from the vehicle's
  `next` and `atStops`. The YouBike rent and return come from the rider's taps; speed detection can
  come later. Today these events call `Vibration.vibrate`, which iOS plays as one fixed long buzz.
- **iOS:** play `<name>.ahap` with its `.caf` through Core Haptics from the journey-live Expo module.
  Respect the ringer switch (an ambient audio session) and a Settings toggle.
- **Android:** use `VibrationEffect.startComposition()` when `arePrimitivesSupported` is true,
  otherwise the fallback waveform. Start the sound on the same frame.
- **Motion:** `withSpring({ duration, dampingRatio: 1 - bounce })` and `Easing.bezier(...)` from
  `motion.json`, and honour `useReducedMotion`.
- **Springs:** they look arrived well before their duration ends; in Figma the first reach comes at
  about 37–45% of the segment. Trigger sounds on the first reach, not on the end of the animation.

## Sources

- Uber's sonic identity, amp (2024): https://ampsoundbranding.com/work/the-sound-of-uber
- Uber, "We're on our way" (2024): https://www.uber.com/newsroom/on-our-way
- Uber Base Web animation tokens: https://github.com/uber/baseweb/blob/main/src/themes/shared/animation.ts
- Duolingo, "Building character": https://blog.duolingo.com/building-character/
- Duolingo, Rive state machines for the characters: https://blog.duolingo.com/world-character-visemes
- Grab Tech, "Connecting the invisibles": https://engineering.grab.com/connecting-the-invisibles-to-design-seamless-experiences
- Grab's Duxton design system (Figma case study): https://www.figma.com/customers/how-grab-scales-hyperlocal-experiences-across-southeast-asia-with-figma-and-ai/
- Apple HIG, Playing haptics: https://developer.apple.com/design/human-interface-guidelines/playing-haptics
- Watkins et al. (2011), "Where Is My Bus?": https://ideas.repec.org/a/eee/transa/v45y2011i8p839-848.html
- Maister (1985), "The Psychology of Waiting Lines", and Harrison et al. (CHI 2010), "Faster Progress Bars"
- Taipei joint-operation bus rider notice, "提前招手示意":
  - https://www-ws.gov.taipei/001/Upload/458/relfile/18553/10725/41156835-3c5f-4eb3-8165-4ed168c52f02.pdf
  - https://www.laws.taipei.gov.tw/Law/File/0000255862
- YouBike bills in 30-minute blocks: https://www.money101.com.tw/blog/youbike-2-0-%E8%A9%A6%E7%87%9F%E9%81%8B%E4%B8%8A%E8%B7%AF-%E7%AB%99%E9%BB%9E%E5%9C%A8%E5%93%AA%E8%A3%A1%E8%B2%BB%E7%8E%87%E4%B8%80%E6%A8%A3%E5%97%8E%E5%B8%B8%E8%A6%8B%E5%95%8F
- HSR non-reserved cars vary by train since September 2025: https://www.bnext.com.tw/article/76576/taiwan-high-speed-rail-non-reserved-seat-
