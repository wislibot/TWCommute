import { requireOptionalNativeModule } from "expo";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

type Speech = typeof import("expo-speech-recognition");

// shortcut: builds made before expo-speech-recognition was added have no native module, and the
// package throws on import there; until every build has it, load it only when it is present.
const speech: Speech | null =
  requireOptionalNativeModule("ExpoSpeechRecognition") !== null ? (require("expo-speech-recognition") as Speech) : null;

/** Speech recognition languages for the app's languages. */
const LANGS: Record<string, string> = { "zh-TW": "zh-TW", en: "en-US", ja: "ja-JP", ko: "ko-KR" };

/**
 * Hold to talk: `start` listens in the app's language, `stop` ends it, and `onDone` gets what was
 * said. `heard` is the words so far, shown while the rider talks. `available` is false on builds
 * without speech recognition, where the keyboard's own dictation still works.
 */
export function useVoice(locale: string, onDone: (text: string) => void) {
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState("");
  const [error, setError] = useState<string | null>(null);
  const latest = useRef("");
  const done = useRef(onDone);
  useLayoutEffect(() => {
    done.current = onDone;
  });

  useEffect(() => {
    if (!speech) return;
    const m = speech.ExpoSpeechRecognitionModule;
    const subs = [
      m.addListener("start", () => setListening(true)),
      m.addListener("result", (e) => {
        latest.current = e.results[0]?.transcript ?? "";
        setHeard(latest.current);
      }),
      m.addListener("error", (e) => {
        if (e.error !== "aborted" && e.error !== "no-speech") setError(e.error);
      }),
      m.addListener("end", () => {
        setListening(false);
        const text = latest.current.trim();
        latest.current = "";
        setHeard("");
        if (text) done.current(text);
      }),
    ];
    return () => {
      for (const s of subs) s.remove();
    };
  }, []);

  const start = useCallback(async () => {
    if (!speech) return;
    setError(null);
    const { granted } = await speech.ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!granted) return setError("not-allowed");
    speech.ExpoSpeechRecognitionModule.start({ lang: LANGS[locale] ?? "en-US", interimResults: true });
  }, [locale]);

  const stop = useCallback(() => speech?.ExpoSpeechRecognitionModule.stop(), []);

  return { available: speech !== null, listening, heard, error, start, stop };
}
