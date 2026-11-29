import { type EventSubscription, requireOptionalNativeModule } from "expo-modules-core";

export interface LiveSegment {
  /** Share of the trip, any unit (meters). */
  weight: number;
  color: string;
}

/** What the trip notification (Android) says right now. */
export interface LiveContent {
  title: string;
  text: string;
  /** A few characters for the Android 16 status-bar chip: "3 min", "2 stops". */
  chip?: string;
  /** Share of the trip done, 0–1. */
  progress: number;
  segments: LiveSegment[];
  /** Transfers, as shares of the trip, 0–1. */
  points: number[];
  color: string;
  url: string;
  endLabel: string;
}

export interface LiveFix {
  lat: number;
  lon: number;
  accuracy: number;
  speed: number | null;
  time: number;
}

type Events = {
  onFix: (fix: LiveFix) => void;
  onAction: (e: { action: "end" }) => void;
};

interface JourneyLiveModule {
  start(content: LiveContent): void;
  update(content: LiveContent): void;
  stop(): void;
  /** `cue`: the feedback module plays that moment's sound; iOS uses it as the notification sound, Android posts quietly. */
  alert(title: string, text: string, cue?: string | null): void;
  isRunning(): boolean;
  canPostPromoted(): boolean;
  openPromotedSettings(): void;
  requestAlerts?(): Promise<boolean>;
  addListener<E extends keyof Events>(event: E, listener: Events[E]): EventSubscription;
}

/** Null in a build without the native module (Expo Go, an old dev build): the app then tracks on screen only. */
export default requireOptionalNativeModule<JourneyLiveModule>("JourneyLive");
