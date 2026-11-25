import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet } from "react-native";
import Animated, {
  Easing,
  type SharedValue,
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { Icon } from "@/components/icon";
import { ThemedText } from "@/components/themed-text";
import { pressed } from "@/components/ui";
import { useTheme } from "@/hooks/use-theme";

/** A floating control rides the list like a ball: a little hop, then it drops out; it springs back up with a bounce. */
const HOP = { duration: 110, easing: Easing.out(Easing.quad) };
const DROP = { duration: 230, easing: Easing.in(Easing.quad) };
// Measured on the simulator: about 24% overshoot, a smaller rebound, settled in about half a second.
const BOUNCE = { damping: 12, stiffness: 260, mass: 0.8 };
/** Scrolled this far in one direction before the controls react, so a jittery thumb does not flicker them. */
const SLACK = 12;

/**
 * Whether the rider is reading back up (true) or on down (false): true at the top, false after
 * scrolling SLACK points down, true again after SLACK points up. `reset` makes it true from here.
 */
export function useReading(scrollY: SharedValue<number>) {
  const reading = useSharedValue(true);
  // Where the last direction change happened.
  const anchor = useSharedValue(0);
  useAnimatedReaction(
    () => scrollY.value,
    (at) => {
      if (at <= 0) {
        anchor.value = at;
        reading.value = true;
        return;
      }
      if ((reading.value && at < anchor.value) || (!reading.value && at > anchor.value)) anchor.value = at;
      if (reading.value && at - anchor.value > SLACK) {
        reading.value = false;
        anchor.value = at;
      } else if (!reading.value && anchor.value - at > SLACK) {
        reading.value = true;
        anchor.value = at;
      }
    },
  );
  const reset = useCallback(() => {
    anchor.value = scrollY.value;
    reading.value = true;
  }, [anchor, reading, scrollY]);
  return { reading, reset };
}

/**
 * A control that leaves and comes back with a bounce whenever `show` changes; `away` is how far it
 * goes to be out of sight (down, or up when negative), `initial` whether it starts shown. With
 * reduced motion it only fades.
 */
export function useRise(show: SharedValue<boolean>, away: number, initial: boolean) {
  const reduced = useReducedMotion();
  const y = useSharedValue(initial ? 0 : away);
  const fade = useSharedValue(initial ? 1 : 0);
  const [shown, setShown] = useState(initial);
  useAnimatedReaction(
    () => show.value,
    (next, before) => {
      if (before === null || next === before) return;
      scheduleOnRN(setShown, next);
      if (reduced) {
        y.value = 0;
        fade.value = withTiming(next ? 1 : 0, { duration: 160 });
      } else if (next) {
        fade.value = withTiming(1, { duration: 120 });
        y.value = withSpring(0, BOUNCE);
      } else {
        // The hop goes the other way first: up before dropping out below, down before rising out above.
        y.value = withSequence(withTiming(away < 0 ? 10 : -10, HOP), withTiming(away, DROP));
        fade.value = withSequence(withTiming(1, HOP), withTiming(0, DROP));
      }
    },
    [reduced, away],
  );
  const style = useAnimatedStyle(() => ({ opacity: fade.value, transform: [{ translateY: y.value }] }));
  return { style, shown };
}

/** The ink Map pill both Homes float at the bottom, riding the list with useRise. */
export function MapPill({
  rise,
  bottom,
  onPress,
}: {
  rise: ReturnType<typeof useRise>;
  bottom: number;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  return (
    <Animated.View
      style={[styles.pillRow, { bottom }, rise.style]}
      pointerEvents={rise.shown ? "box-none" : "none"}
      accessibilityElementsHidden={!rise.shown}
      importantForAccessibility={rise.shown ? "auto" : "no-hide-descendants"}
    >
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        style={({ pressed: down }) => [
          styles.pill,
          { backgroundColor: theme.tint, shadowColor: theme.shadow },
          down && pressed,
        ]}
      >
        <Icon name="map" size={20} color="#FFFFFF" />
        <ThemedText type="headline" style={styles.onInk}>
          {t("home.map")}
        </ThemedText>
      </Pressable>
    </Animated.View>
  );
}

/** The pill's height, to send it out of sight. */
export const PILL_H = 52;

const styles = StyleSheet.create({
  onInk: { color: "#FFFFFF" },
  pillRow: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: PILL_H,
    borderRadius: PILL_H / 2,
    paddingHorizontal: 26,
    shadowOpacity: 0.3,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
});
