import { createContext, type ReactNode, type Ref, useContext, useEffect, useState } from "react";
import { type ScrollView, type ScrollViewProps, StyleSheet, useWindowDimensions, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  Extrapolation,
  interpolate,
  type SharedValue,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { Radii } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";

type Sheet = {
  scrollY: SharedValue<number>;
  native: ReturnType<typeof Gesture.Native>;
  /** The list scrolls only with the sheet all the way up; below that, a drag moves the sheet. */
  scrolls: boolean;
};
const SheetContext = createContext<Sheet | null>(null);

/**
 * A sheet over the map: drag it anywhere between peek, half and full (motion.sheet: a velocity-aware
 * spring). All the way up, its SheetScrollView scrolls, and a drag down on the list's top pulls the
 * sheet back down, as Apple and Google Maps do. `accessory` floats just above the sheet's top edge.
 */
export function BottomSheet({
  header,
  children,
  accessory,
  divider,
  stops = [0.18, 0.52, 0.92],
  initial = 1,
  snap,
  onSnap,
  scrollY: sharedScrollY,
  onDrag,
  onHeaderHeight,
  fadeBody,
}: {
  header: ReactNode;
  children: ReactNode;
  accessory?: ReactNode;
  /** A line under the header, between what stays put and what scrolls. */
  divider?: boolean;
  stops?: number[];
  initial?: number;
  /** Move the sheet to this stop (an index into `stops`) when it changes. */
  snap?: number;
  /** The stop the sheet came to rest at after a drag. */
  onSnap?: (index: number) => void;
  /** Receives how far the sheet's list is scrolled, for things outside the sheet that react to it. */
  scrollY?: SharedValue<number>;
  /** A drag of the sheet started (true) or let go (false). */
  onDrag?: (dragging: boolean) => void;
  /** The header's height once it is laid out, for a lowest stop that ends right under it. */
  onHeaderHeight?: (height: number) => void;
  /** Fade the list out as the sheet comes down to its lowest stop, where only the header shows. */
  fadeBody?: boolean;
}) {
  const theme = useTheme();
  const reduced = useReducedMotion();
  const { height: screen } = useWindowDimensions();
  const heights = stops.map((s) => Math.round(s * screen));
  const lowest = heights[0] ?? 0;
  const highest = heights[heights.length - 1] ?? screen;
  const height = useSharedValue(heights[initial] ?? lowest);
  const ownScrollY = useSharedValue(0);
  const scrollY = sharedScrollY ?? ownScrollY;
  const [at, setAt] = useState(initial);
  const scrolls = at === heights.length - 1;
  const listScrolls = useSharedValue(scrolls);
  useEffect(() => {
    listScrolls.value = scrolls;
  }, [scrolls, listScrolls]);
  // Whether this drag has moved the sheet, so a fling that only scrolled the list leaves it put.
  const moved = useSharedValue(false);
  const native = Gesture.Native();

  const settle = (index: number) => {
    setAt(index);
    onSnap?.(index);
  };

  // Vertical drags only, so taps and sideways swipes reach the buttons and rows.
  const drag = Gesture.Pan()
    .activeOffsetY([-10, 10])
    .simultaneousWithExternalGesture(native)
    .onBegin(() => {
      moved.value = false;
    })
    .onStart(() => {
      if (onDrag) scheduleOnRN(onDrag, true);
    })
    .onFinalize(() => {
      if (onDrag) scheduleOnRN(onDrag, false);
    })
    .onChange((e) => {
      // At the top the list goes first: it scrolls up, and scrolls back to its start before the sheet comes down.
      if (listScrolls.value && height.value >= highest - 1 && (e.changeY < 0 || scrollY.value > 0)) return;
      height.value = Math.min(highest, Math.max(lowest, height.value - e.changeY));
      moved.value = true;
      // Leaving the top, the list stops scrolling, so it does not scroll along as the sheet moves.
      if (listScrolls.value && height.value < highest - 1) {
        listScrolls.value = false;
        scheduleOnRN(setAt, -1);
      }
    })
    .onEnd((e) => {
      if (!moved.value) return;
      // Where the fling would carry the sheet, then the nearest stop to that.
      const projected = height.value - e.velocityY * 0.2;
      let best = heights[0] ?? lowest;
      let index = 0;
      heights.forEach((h, i) => {
        if (Math.abs(h - projected) < Math.abs(best - projected)) [best, index] = [h, i];
      });
      scheduleOnRN(settle, index);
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
    if (target === undefined || snap === undefined) return;
    setAt(snap);
    height.value = withSpring(target, { damping: 26, stiffness: 260, overshootClamping: reduced });
  }, [target]);

  const animated = useAnimatedStyle(() => ({ height: height.value }));
  // A sibling, not a child: Android only delivers touches inside a parent's bounds.
  // It fades out as the sheet nears the top, where it would sit on the status bar.
  const above = useAnimatedStyle(() => ({
    bottom: height.value,
    opacity: interpolate(height.value, [highest - 120, highest - 40], [1, 0], Extrapolation.CLAMP),
  }));
  const fade = useAnimatedStyle(() => ({
    opacity: fadeBody ? interpolate(height.value, [lowest, lowest + 48], [0, 1], Extrapolation.CLAMP) : 1,
  }));

  return (
    <>
      {accessory && (
        <Animated.View style={[styles.accessory, above]} pointerEvents="box-none">
          {accessory}
        </Animated.View>
      )}
      <GestureDetector gesture={drag}>
        <Animated.View
          style={[
            styles.sheet,
            { backgroundColor: theme.sheet, borderColor: theme.cardEdge, shadowColor: theme.shadow },
            animated,
          ]}
        >
          <View onLayout={onHeaderHeight && ((e) => onHeaderHeight(e.nativeEvent.layout.height))} style={styles.header}>
            <View style={[styles.grabber, { backgroundColor: theme.textTertiary }]} />
            {header}
          </View>
          <SheetContext.Provider value={{ scrollY, native, scrolls }}>
            {/* The line is the list's top edge, so it fades with the list. */}
            <Animated.View
              style={[
                styles.body,
                divider && { borderTopColor: theme.border, borderTopWidth: StyleSheet.hairlineWidth },
                fade,
              ]}
            >
              {children}
            </Animated.View>
          </SheetContext.Provider>
        </Animated.View>
      </GestureDetector>
    </>
  );
}

/** The sheet's list: use it for the body, so dragging the list moves the sheet until it is all the way up. */
export function SheetScrollView({ ref, ...props }: ScrollViewProps & { ref?: Ref<ScrollView> }) {
  const sheet = useContext(SheetContext);
  // Only the shared value goes into the worklet: a gesture object cannot be copied to the UI thread.
  const scrollY = sheet?.scrollY;
  const onScroll = useAnimatedScrollHandler((e) => {
    if (scrollY) scrollY.value = e.contentOffset.y;
  });
  if (!sheet) return <Animated.ScrollView ref={ref} {...props} />;
  return (
    <GestureDetector gesture={sheet.native}>
      <Animated.ScrollView
        ref={ref}
        {...props}
        scrollEnabled={sheet.scrolls}
        onScroll={onScroll}
        scrollEventThrottle={16}
        bounces={false}
        overScrollMode="never"
      />
    </GestureDetector>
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
