#!/usr/bin/env bash
# Run TWCommute on the iOS simulator and the Android emulator from the same code, side by side.
#
#   apps/mobile/scripts/both.sh [--build] [--no-sync] [deep link ...]
#   apps/mobile/scripts/both.sh twcommute://stop/tw:THSR_1000
#
# 1. Rebuilds a platform's native app only when its native code (modules/, plugins/, package.json,
#    app.json) is newer than the installed app, or always with --build. JS needs no rebuild: both
#    apps load it from the same Metro on port 8082. Port 8081 is another project's Metro: never use it.
# 2. Starts that Metro if nothing answers on 8082.
# 3. Copies the simulator's saved settings (Home look, saved places, pinyin) to the emulator, after
#    backing up the emulator's storage, so both start from the same state. --no-sync skips this.
# 4. Launches both, opens each deep link on both at the same moment, and saves paired screenshots
#    with an index.html in apps/mobile/.parity/<time>/.
#
# Needs a booted simulator (IOS_DEVICE=<udid> picks one) and one emulator on adb (ANDROID_SERIAL
# picks one), plus what a normal build needs: Xcode, JDK 17 (openjdk@17), the Android SDK, and the
# generated ios/ and android/ folders (npx expo prebuild). WAIT=<seconds> sets the pause before each
# screenshot (default 8).
set -euo pipefail
cd "$(dirname "$0")/.."

APP=app.twcommute
PORT=8082
WAIT=${WAIT:-8}
export ANDROID_HOME=${ANDROID_HOME:-$HOME/Library/Android/sdk}
export JAVA_HOME=${JAVA_HOME:-/opt/homebrew/opt/openjdk@17}
adb() { "$ANDROID_HOME/platform-tools/adb" "$@"; }

build=0 sync=1 links=()
for arg in "$@"; do
  case $arg in
    --build) build=1 ;;
    --no-sync) sync=0 ;;
    -*) echo "Unknown option: $arg" >&2; exit 2 ;;
    *) links+=("$arg") ;;
  esac
done

UDID=${IOS_DEVICE:-$(xcrun simctl list devices booted | grep -Eo '[0-9A-F-]{36}' | head -1 || true)}
[ -n "$UDID" ] || { echo "No booted simulator: boot one, or set IOS_DEVICE." >&2; exit 1; }
adb get-state >/dev/null 2>&1 || { echo "No single Android device on adb: start the emulator, or set ANDROID_SERIAL." >&2; exit 1; }

OUT=.parity/$(date +%Y%m%d-%H%M%S)
mkdir -p "$OUT"

# Newest native input for a platform (ios or android), in epoch seconds.
newest_native() {
  { find modules \( -name build -o -name .gradle -o -name .cxx \) -prune -o -type f \
      \( -path "modules/*/$1/*" -o -name expo-module.config.json \) -print
    find plugins -type f 2>/dev/null || true
    ls package.json app.json app.config.* 2>/dev/null || true
  } | xargs stat -f %m | sort -n | tail -1
}
ios_installed() {
  local app
  app=$(xcrun simctl get_app_container "$UDID" "$APP" app 2>/dev/null) && stat -f %m "$app" || echo 0
}
android_installed() {
  local apk
  apk=$(adb shell pm path "$APP" 2>/dev/null | sed -n 's/^package://p' | tr -d '\r')
  [ -n "$apk" ] && adb shell stat -c %Y "$apk" | tr -d '\r' || echo 0
}

if [ -f app.json ] && [ -n "$(find app.json plugins -newer ios/Podfile 2>/dev/null)" ]; then
  echo "Note: app.json or plugins/ changed since the last prebuild; run npx expo prebuild if a build fails."
fi

if [ $build = 1 ] || [ "$(newest_native ios)" -gt "$(ios_installed)" ]; then
  echo "Building iOS (a few minutes)..."
  (cd ios && xcodebuild -workspace TWCommute.xcworkspace -scheme TWCommute -configuration Debug \
    -destination "id=$UDID" -derivedDataPath build RCT_METRO_PORT=$PORT build -quiet)
  xcrun simctl install "$UDID" ios/build/Build/Products/Debug-iphonesimulator/TWCommute.app
else
  echo "iOS app is current: no native change since it was installed."
fi
if [ $build = 1 ] || [ "$(newest_native android)" -gt "$(android_installed)" ]; then
  echo "Building Android (a few minutes)..."
  # Not expo run:android: it opens the app on Metro 8081, the other project's port.
  abi=$(adb shell getprop ro.product.cpu.abi | tr -d '\r')
  (cd android && ./gradlew -q app:installDebug -PreactNativeArchitectures="$abi")
else
  echo "Android app is current: no native change since it was installed."
fi

if ! curl -sf "http://localhost:$PORT/status" >/dev/null; then
  echo "Starting Metro on $PORT (log: $OUT/metro.log)..."
  EXPO_PUBLIC_API_URL=${EXPO_PUBLIC_API_URL:-https://api.twcommute.com} \
    nohup npx expo start --port $PORT >"$OUT/metro.log" 2>&1 &
  for _ in $(seq 60); do curl -sf "http://localhost:$PORT/status" >/dev/null && break; sleep 2; done
  curl -sf "http://localhost:$PORT/status" >/dev/null || { echo "Metro did not start: see $OUT/metro.log" >&2; exit 1; }
fi

# The Android debug build asks Metro at the Mac's LAN address on 8081 unless told otherwise.
adb reverse tcp:$PORT tcp:$PORT >/dev/null
adb shell am force-stop "$APP"
if ! adb shell run-as "$APP" cat "shared_prefs/${APP}_preferences.xml" 2>/dev/null | grep -q "localhost:$PORT"; then
  # shortcut: replaces the whole dev-settings file, which only holds this host in practice.
  printf '%s\n' "<?xml version='1.0' encoding='utf-8' standalone='yes' ?>" '<map>' \
    "    <string name=\"debug_http_host\">localhost:$PORT</string>" '</map>' >"$OUT/prefs.xml"
  adb push "$OUT/prefs.xml" /data/local/tmp/twc-prefs.xml >/dev/null
  adb shell "run-as $APP sh -c 'mkdir -p shared_prefs && cat > shared_prefs/${APP}_preferences.xml' < /data/local/tmp/twc-prefs.xml; rm /data/local/tmp/twc-prefs.xml"
fi

if [ $sync = 1 ]; then
  store="$(xcrun simctl get_app_container "$UDID" "$APP" data 2>/dev/null || true)/Library/Application Support/$APP/RCTAsyncLocalStorage_V1"
  if [ -f "$store/manifest.json" ]; then
    python3 - "$store" >"$OUT/sync.sql" <<'EOF'
import hashlib, json, os, sys
d = sys.argv[1]
m = json.load(open(os.path.join(d, "manifest.json")))
v = m.get("twc-settings")
if v is None and "twc-settings" in m:  # long values live in a file named after the key's md5
    v = open(os.path.join(d, hashlib.md5(b"twc-settings").hexdigest())).read()
if v:
    print("create table if not exists catalystLocalStorage (key TEXT PRIMARY KEY, value TEXT NOT NULL);")
    print("insert or replace into catalystLocalStorage (key, value) values ('twc-settings', '%s');" % v.replace("'", "''"))
EOF
  fi
  if [ -s "$OUT/sync.sql" ]; then
    adb exec-out run-as "$APP" cat databases/RKStorage >"$OUT/android-RKStorage.backup" 2>/dev/null || true
    adb push "$OUT/sync.sql" /data/local/tmp/twc-sync.sql >/dev/null
    if adb shell "run-as $APP sqlite3 databases/RKStorage < /data/local/tmp/twc-sync.sql; s=\$?; rm /data/local/tmp/twc-sync.sql; exit \$s"; then
      echo "Copied the simulator's settings to Android (backup: $OUT/android-RKStorage.backup)."
    else
      echo "Could not copy settings to Android (needs run-as and sqlite3, as on the emulator)."
    fi
  else
    echo "No saved settings on the simulator to copy."
  fi
fi

xcrun simctl terminate "$UDID" "$APP" 2>/dev/null || true
xcrun simctl launch "$UDID" "$APP" >/dev/null
adb logcat -c
adb shell am start -n "$APP/.MainActivity" >/dev/null
echo "Waiting for the apps to load their JS..."
# shortcut: the simulator logs nothing when JS starts, so Android's start stands in for both
# (they bundle in parallel from the same Metro); raise WAIT if iOS shots show the splash.
for _ in $(seq 60); do adb logcat -d -s ReactNativeJS:I 2>/dev/null | grep -q 'Running "main"' && break; sleep 2; done

shot() { # $1 = name
  xcrun simctl io "$UDID" screenshot "$OUT/$1-ios.png" >/dev/null 2>&1
  adb exec-out screencap -p >"$OUT/$1-android.png"
  rows+=("$1|${2:-Launch}")
}
rows=()
sleep "$WAIT"
shot 00-launch
i=0
for link in "${links[@]+"${links[@]}"}"; do
  i=$((i + 1))
  xcrun simctl openurl "$UDID" "$link" &
  adb shell am start -a android.intent.action.VIEW -d "'$link'" "$APP" >/dev/null 2>&1
  wait
  sleep "$WAIT"
  shot "$(printf %02d $i)-$(echo "${link#*://}" | tr -c 'A-Za-z0-9\n' _ | cut -c1-40)" "$link"
done

{
  echo "<!doctype html><meta charset=utf-8><title>TWCommute parity</title>"
  echo "<style>body{font:14px system-ui;margin:16px;background:#fff;color:#111}"
  echo ".pair{display:flex;gap:16px;margin:8px 0 32px}.pair img{height:80vh;border:1px solid #ccc;border-radius:12px}</style>"
  echo "<h1>iOS and Android, $(date '+%Y-%m-%d %H:%M')</h1>"
  echo "<p>Code: $(git rev-parse --short HEAD), $(git status --porcelain | wc -l | tr -d ' ') uncommitted files. JS from Metro on $PORT."
  echo "iOS app installed $(date -r "$(ios_installed)" '+%m-%d %H:%M'), Android $(date -r "$(android_installed)" '+%m-%d %H:%M').</p>"
  for row in "${rows[@]}"; do
    echo "<h2>${row#*|}</h2><div class=pair><img src='${row%%|*}-ios.png' alt=iOS><img src='${row%%|*}-android.png' alt=Android></div>"
  done
} >"$OUT/index.html"
echo "Done: $PWD/$OUT/index.html"
