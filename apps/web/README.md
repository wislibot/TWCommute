# twcommute.com

The app's website: one page in English (`/`) and Traditional Chinese (`/zh-tw/`), built from one
template (`src/index.html`) and a strings file per language (`src/strings/`). Plain HTML, CSS and
about 3 KB of JavaScript; no dependencies.

The page is drawn as a bus route: each section is a stop on a line down the left, and a bus rides
it as you scroll, turning yellow at each stop as buses do on the app's map. Each stop has one small
demonstration (a countdown, TPASS stamps, a YouBike count, a day drawn as a line, a question cycling
through eight languages). With reduced motion on, the bus is hidden and every demonstration shows
its end state.

## Build and preview

```bash
node build.mjs
```

```bash
cd dist && python3 -m http.server 8770 --bind 127.0.0.1
```

## Deploy

The built files are served from the home server (`~/TWCommute/data/site`) by the user service
`twcommute-site.service`, through the Cloudflare tunnel as `twcommute.com` and `www.twcommute.com`.
Cloudflare caches pages for an hour and compresses them.

```bash
rsync -az --delete -e "ssh -o ControlPath=$HOME/.ssh/cm-twc-%r@%h" dist/ wisli@192.168.0.101:TWCommute/data/site/
```

## Images

- App screens come from the Android emulator placed at Hsinchu Station (`adb emu geo fix 120.9718
  24.8016`), with a clean status bar from SystemUI demo mode, so nothing personal shows. Each is
  saved as WebP at 600 px and 320 px wide.
- `src/img/og.png`, the link preview, is rendered from `og.html`:

```bash
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --hide-scrollbars --allow-file-access-from-files --window-size=1200,630 --virtual-time-budget=3000 --screenshot=src/img/og.png "file://$PWD/og.html"
```

## Before release

- The store badges say "Coming soon": swap them for App Store and Google Play links once the app is
  listed.
- Coverage is stated as Keelung, Taipei, New Taipei, Taoyuan and Hsinchu (the server's North Taiwan region).
