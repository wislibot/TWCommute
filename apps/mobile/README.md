# @twc/mobile

Expo SDK 57 app. Routes live in `src/app/` (Expo Router); pure logic lives in `src/lib/` and is unit-tested with Vitest.

```bash
pnpm --filter @twc/mobile typecheck
pnpm --filter @twc/mobile test
EXPO_PUBLIC_API_URL=http://<host>:3000 npx expo run:android
```

| Variable | Default | |
| --- | --- | --- |
| `EXPO_PUBLIC_API_URL` | `http://localhost:3000` in development, `https://api.twcommute.com` in release builds | Android emulator: `http://10.0.2.2:3000` |
| `EXPO_PUBLIC_MAP_STYLE_URL` | OpenFreeMap Positron (light), Dark (dark) | Any MapLibre style URL, for both modes |

## Design

Tokens (colours, radii) are in `src/constants/theme.ts` and the type scale in `src/components/themed-text.tsx`, both from the TWCommute Claude Design system. Countdowns, durations and counts use Archivo at 72% width (`assets/fonts/ArchivoCondensed-*.ttf`, a digits-and-Latin subset under the OFL, embedded by the `expo-font` plugin, so changing it needs a new native build).

**Pinyin.** `ThemedText` puts pinyin over Chinese characters when the setting is on (Settings → Display, or the 拼 button on the home screen; on by default unless the app is in Chinese). Readings come from `pinyin-pro`; Traditional text is read through `src/lib/t2s.ts`, a character table generated from OpenCC by `scripts/gen-t2s.mjs`, so words get their right reading (火車 huǒchē). Taiwan readings that differ from the mainland's (星期 xīngqí) are listed in `src/lib/pinyin.ts`.

## Building the APK

- **Windows:** `powershell -ExecutionPolicy Bypass -File apps\mobile\scripts\build-apk.ps1` writes `TWCommute-<version>.apk` at the repository root. It works around Windows' 260-character path limit; its header explains release signing (`TWC_KEYSTORE`, `TWC_KEY_ALIAS`, `TWC_KEYSTORE_PASS`).
- **Linux / macOS:** `npx expo prebuild -p android`, then `cd android && ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a`.
- **In the cloud:** `npx eas-cli@latest build -p android --profile preview` (free Expo account; EAS keeps the release key).

The default APK is signed with the debug key, fine for installing directly. Android won't install an update signed with a different key: uninstall the debug-signed app before installing a release-signed one.

See `AGENTS.md` for Expo-specific conventions.
