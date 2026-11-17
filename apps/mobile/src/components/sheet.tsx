import { type ReactNode, useEffect } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { Radii } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";

/**
 * A sheet over the map: drag its header (grabber, search, tabs) between peek, half and full
 * (motion.sheet: a velocity-aware spring); the body below it scrolls. `accessory` floats just above
 * the sheet's top edge and rides with it, like the locate button.
 */
export function BottomSheet({
  header,
  children,
  accessory,
  stops = [0.18, 0.52, 0.92],
  initial = 1,
  snap,
  onSnap,
}: {
  header: ReactNode;
  children: ReactNode;
  accessory?: ReactNode;
  stops?: number[];
  initial?: number;
  /** Move the sheet to this stop (an index into `stops`) when it changes. */
  snap?: number;
  /** The stop the sheet came to rest at after a drag. */
  onSnap?: (index: number) => void;
}) {
  const theme = useTheme();
  const reduced = useReducedMotion();
  const { height: screen } = useWindowDimensions();
  const heights = stops.map((s) => Math.round(s * screen));
  const lowest = heights[0] ?? 0;
  const highest = heights[heights.length - 1] ?? screen;
  const height = useSharedValue(heights[initial] ?? lowest);
  const start = useSharedValue(0);

  // Vertical drags only, so taps and sideways swipes reach the buttons in the header.
  const drag = Gesture.Pan()
    .activeOffsetY([-10, 10])
    .onBegin(() => {
      start.value = height.value;
    })
    .onUpdate((e) => {
      height.value = Math.min(highest, Math.max(lowest, start.value - e.translationY));
    })
    .onEnd((e) => {
      // Where the fling would carry the sheet, then the nearest stop to that.
      const projected = height.value - e.velocityY * 0.2;
      let best = heights[0] ?? lowest;
      let index = 0;
      heights.forEach((h, i) => {
        if (Math.abs(h - projected) < Math.abs(best - projected)) [best, index] = [h, i];
      });
      if (onSnap) scheduleOnRN(onSnap, index);
      height.value = withSpring(best, {
        damping: 26,
        stiffness: 260,
        mass: 1,
        velocity: -e.velocityY,
        overshootClamping: reduced,
      });
    });

  const target = snap === undefined ? undefined : heights[snap];
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a new stop should move the sheet.
  useEffect(() => {
    if (target !== undefined)
      height.value = withSpring(target, { damping: 26, stiffness: 260, overshootClamping: reduced });
  }, [target]);

  const animated = useAnimatedStyle(() => ({ height: height.value }));
  // A sibling, not a child: Android only delivers touches inside a parent's bounds.
  // It fades out as the sheet nears the top, where it would sit on the status bar.
  const above = useAnimatedStyle(() => ({
    bottom: height.value,
    opacity: interpolate(height.value, [highest - 120, highest - 40], [1, 0], Extrapolation.CLAMP),
  }));

  return (
    <>
      {accessory && (
        <Animated.View style={[styles.accessory, above]} pointerEvents="box-none">
          {accessory}
        </Animated.View>
      )}
      <Animated.View
        style={[
          styles.sheet,
          { backgroundColor: theme.sheet, borderColor: theme.cardEdge, shadowColor: theme.shadow },
          animated,
        ]}
      >
        <GestureDetector gesture={drag}>
          <View style={styles.header}>
            <View style={[styles.grabber, { backgroundColor: theme.textTertiary }]} />
            {header}
          </View>
        </GestureDetector>
        <View style={styles.body}>{children}</View>
      </Animated.View>
    </>
  );
}

const styles = StyleSheet.create({
  sheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    shadowOpacity: 0.1,
    shadowRadius: 32,
    shadowOffset: { width: 0, height: -10 },
    elevation: 16,
    borderTopLeftRadius: Radii.sheet,
    borderTopRightRadius: Radii.sheet,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  accessory: { position: "absolute", right: 16, left: 16, paddingBottom: 14, alignItems: "flex-end" },
  header: { paddingHorizontal: 16, paddingBottom: 12, gap: 12 },
  grabber: { alignSelf: "center", width: 36, height: 5, borderRadius: 3, marginTop: 8, opacity: 0.35 },
  body: { flex: 1 },
});
