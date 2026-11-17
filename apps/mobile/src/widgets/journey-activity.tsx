import type { ImageProps } from "@expo/ui/swift-ui";
import { HStack, Image, ProgressView, Spacer, Text, VStack } from "@expo/ui/swift-ui";
import {
  activityBackgroundTint,
  bold,
  font,
  foregroundStyle,
  lineLimit,
  monospacedDigit,
  padding,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { createLiveActivity } from "expo-widgets";

type SFSymbol = NonNullable<ImageProps["systemName"]>;

export interface JourneyActivityProps {
  /** The next thing to do: "Turn left onto Datong Road", "Get off at Zhubei". */
  title: string;
  text: string;
  /** A few characters for the Dynamic Island: "3 min", "2 stops", "120 m". */
  chip: string;
  /** Share of the trip done, 0–1. */
  progress: number;
  color: string;
  symbol: SFSymbol;
}

/**
 * The trip on the lock screen and in the Dynamic Island. Runs in the widget's own runtime: no
 * hooks, no values from this file's scope, only Expo UI's SwiftUI views (see expo-widgets).
 */
function JourneyActivity(props: JourneyActivityProps) {
  "widget";
  return {
    banner: (
      <VStack alignment="leading" spacing={8} modifiers={[padding({ all: 16 }), activityBackgroundTint("#13294B")]}>
        <HStack spacing={12}>
          <Image systemName={props.symbol} size={30} color={props.color} />
          <VStack alignment="leading" spacing={2}>
            <Text modifiers={[font({ size: 17, weight: "bold" }), foregroundStyle("#FFFFFF"), lineLimit(2)]}>
              {props.title}
            </Text>
            <Text modifiers={[font({ size: 14 }), foregroundStyle("#C9D4E5"), lineLimit(2)]}>{props.text}</Text>
          </VStack>
          <Spacer />
          <Text modifiers={[font({ size: 20, weight: "heavy" }), foregroundStyle("#FFFFFF"), monospacedDigit()]}>
            {props.chip}
          </Text>
        </HStack>
        <ProgressView value={props.progress} modifiers={[tint(props.color)]} />
      </VStack>
    ),
    compactLeading: <Image systemName={props.symbol} size={16} color={props.color} />,
    compactTrailing: <Text modifiers={[bold(), monospacedDigit()]}>{props.chip}</Text>,
    minimal: <Image systemName={props.symbol} size={14} color={props.color} />,
    expandedLeading: <Image systemName={props.symbol} size={30} color={props.color} />,
    expandedTrailing: <Text modifiers={[font({ size: 20, weight: "heavy" }), monospacedDigit()]}>{props.chip}</Text>,
    expandedCenter: <Text modifiers={[font({ size: 16, weight: "bold" }), lineLimit(2)]}>{props.title}</Text>,
    expandedBottom: (
      <VStack alignment="leading" spacing={6}>
        <Text modifiers={[font({ size: 14 }), lineLimit(1)]}>{props.text}</Text>
        <ProgressView value={props.progress} modifiers={[tint(props.color)]} />
      </VStack>
    ),
  };
}

export const JourneyLiveActivity = createLiveActivity<JourneyActivityProps>("JourneyActivity", JourneyActivity);
