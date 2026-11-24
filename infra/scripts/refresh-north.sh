#!/bin/bash
# Refresh North Taiwan's timetable and route graph, run from the Mac by launchd on the 1st and 15th.
# TDX timetables cover only about 4 weeks (THSR's ran out 3 days after a build), so the graph must be
# rebuilt from a fresh download well before then. The server (7.5 GB) cannot build the graph while it
# serves, so:
#   1. the server downloads the GTFS (its .env has the TDX keys) into data/fresh-next;
#   2. this Mac builds the graph from the server's deployed commit;
#   3. the graph goes back to data/otp-north-next and data/run/swap-north-fresh.sh swaps it in (~3 min down);
#   4. if the API or tomorrow's HSR and Wenhu departures are missing, data/run/rollback-north.sh restores
#      the previous graph.
# Needs: TWC_SERVER (user@host) and a passwordless key for it (TWC_SSH_KEY), Homebrew openjdk, pnpm.
set -euo pipefail
: "${TWC_SERVER:?set TWC_SERVER to user@host}"
BOX=${GTFS_BBOX:-120.85,24.67,121.80,25.30}
W=${TWC_BUILD_DIR:-$HOME/Library/Caches/TWCommute/graph}
JAVA=${JAVA:-/opt/homebrew/opt/openjdk/bin/java}
R=TWCommute # the repo on the server, under its home
export PATH="$HOME/.local/node/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
SSH="ssh -o BatchMode=yes -o ServerAliveInterval=30 ${TWC_SSH_KEY:+-i $TWC_SSH_KEY}"
export GIT_SSH_COMMAND=$SSH
remote() { $SSH "$TWC_SERVER" "$@"; }
say() { echo "$(date '+%F %T') $*"; }
notify() { osascript -e "display notification \"$1\" with title \"TWCommute timetable refresh\"" 2>/dev/null || true; }
trap 'notify "Failed at line $LINENO, see $W/refresh.log"' ERR
mkdir -p "$W"
[ -x "$JAVA" ] || { say "no Java at $JAVA (brew install openjdk)"; exit 1; }

say "downloading GTFS on the server"
remote "cd ~/$R && export PATH=\$HOME/.nvm/versions/node/v22.23.4/bin:\$PATH && set -a && . ./.env && set +a \
  && rm -rf data/fresh-next && mkdir -p data/fresh-next && DATA_DIR=\$PWD/data/fresh-next pnpm -s --filter @twc/ingest fetch-gtfs \
  && [ \$(stat -c %s data/fresh-next/gtfs/tdx-national.gtfs.zip) -gt 300000000 ]"

say "checking out the server's commit"
[ -d "$W/src/.git" ] || git clone -q "$TWC_SERVER:$R" "$W/src"
git -C "$W/src" fetch -q origin HEAD
git -C "$W/src" checkout -q --detach -f FETCH_HEAD
say "at $(git -C "$W/src" log --oneline -1)"
(cd "$W/src" && pnpm install -s --frozen-lockfile --filter "@twc/ingest...")

say "copying inputs"
mkdir -p "$W/data/gtfs" "$W/next/osm"
[ -s "$W/otp.jar" ] || scp -q -o BatchMode=yes ${TWC_SSH_KEY:+-i "$TWC_SSH_KEY"} "$TWC_SERVER:$R/data/tools/otp-shaded-2.10.0.jar" "$W/otp.jar"
rsync -a --delete -e "$SSH" "$TWC_SERVER:$R/data/fresh-next/gtfs/" "$W/data/gtfs/"
rsync -a -e "$SSH" "$TWC_SERVER:$R/data/otp-north/osm/" "$W/next/osm/" # already clipped to the region and its reach
find "$W/next" -mindepth 1 -maxdepth 1 ! -name osm -exec rm -rf {} +

say "preparing feeds"
(cd "$W/src" && NODE_OPTIONS=--max-old-space-size=12000 DATA_DIR="$W/data" OTP_DIR="$W/next" INFRA_DIR="$W/src/infra/otp" \
  GTFS_BBOX="$BOX" OTP_INGEST_URL=http://127.0.0.1:8081 pnpm -s --filter @twc/ingest prepare-otp) > "$W/prepare.log" 2>&1
grep -v "^  tw: \(stops\|pathways\)" "$W/prepare.log" | tail -8

say "building the graph"
(cd "$W" && "$JAVA" -Xmx12g -jar otp.jar --build --save next) > "$W/build.log" 2>&1
size=$(stat -f %z "$W/next/graph.obj")
[ "$size" -gt 800000000 ] || { say "graph.obj is only $size bytes"; false; }
say "graph.obj $((size / 1000000)) MB"

say "copying the graph to the server"
remote "rm -rf ~/$R/data/otp-north-next"
rsync -a --exclude osm -e "$SSH" "$W/next/" "$TWC_SERVER:$R/data/otp-north-next/"
remote "cd ~/$R/data && cp -a otp-north/osm otp-north/places.json otp-north-next/"

say "swapping it in"
remote "cd ~/$R/data && rm -rf fresh-prev && { [ ! -d fresh ] || mv fresh fresh-prev; } && mv fresh-next fresh \
  && cd .. && (nohup data/run/swap-north-fresh.sh > data/run/swap-fresh.log 2>&1 < /dev/null &)"

# Up, and tomorrow 10:00 (Taipei) has HSR at Taipei and Wenhu at Songshan Airport.
check() { # $1: days after tomorrow
  remote 'for i in $(seq 1 90); do grep -q "READY\|did not answer" ~/'$R'/data/run/swap-fresh.log 2>/dev/null && break; sleep 5; done
    grep -q READY ~/'$R'/data/run/swap-fresh.log && curl -fs http://127.0.0.1:3000/v1/health > /dev/null || exit 1
    at=$(( $(TZ=Asia/Taipei date -d "tomorrow 10:00" +%s) + '"${1:-0}"' * 86400 ))
    for s in tw:THSR_1000 trtc:BR13_DN; do
      n=$(curl -fs http://127.0.0.1:8080/otp/gtfs/v1 -H "Content-Type: application/json" \
        -d "{\"query\":\"{stop(id:\\\"$s\\\"){stoptimesWithoutPatterns(startTime:$at,timeRange:7200,numberOfDepartures:5){scheduledDeparture}}}\"}" \
        | grep -o scheduledDeparture | wc -l)
      echo "$s: $n departures"; [ "$n" -gt 0 ] || exit 1
    done'
}
if ! check; then
  say "new graph failed its check, rolling back"
  remote "cd ~/$R && (nohup data/run/rollback-north.sh > data/run/rollback.log 2>&1 < /dev/null &)"
  notify "New timetable failed its check and was rolled back, see $W/refresh.log"
  exit 1
fi
# The timetable should reach two weeks ahead, past the next run.
if ! check 14; then notify "Timetable is live but has no HSR or Wenhu in 2 weeks: check TDX's feed"; fi
say "done: $(remote "cat ~/$R/data/otp-north/built")"
notify "Timetable refreshed"
