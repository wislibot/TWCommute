import { requireOptionalNativeModule } from "expo-modules-core";

interface FeedbackModule {
  /** Loads the sounds and starts the haptic engine ahead of the first cue. */
  prepare(): void;
  /** A cue's sound and haptic, together (see docs/design/feedback). */
  play(cue: string, sound: boolean, haptics: boolean): void;
}

/** Absent in Expo Go, on the web and in tests. */
export default requireOptionalNativeModule<FeedbackModule>("Feedback");
