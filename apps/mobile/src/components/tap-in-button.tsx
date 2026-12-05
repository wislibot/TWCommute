import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Animated, {
  interpolateColor,
  runOnJS,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import Svg, { Rect } from "react-native-svg";
import { Icon } from "@/components/icon";
import { ThemedText } from "@/components/themed-text";
import { Curve, spring } from "@/constants/motion";
import { Radii } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { cue, prepareCues } from "@/lib/feedback";

const AnimatedRect = Animated.createAnimatedComponent(Rect);
/** The ring runs this far outside the button. */
const OUT = 5;
const STROKE = 3;
/** The reader's ring takes 160 ms; the green "Tapped in" holds 260 ms before the trip screen opens. */
const RING_MS = 160;
const HOLD_MS = 260;
/** Green stays at 5:1 under white text in light and dark. */
const TAPPED = "#0A7A3D";

/**
 * Start, as tapping an EasyCard at the gate (docs/design/feedback, idea 1). Pressing sinks the button,
 * a light runs round it like the card reader's ring, and when the ring closes the 嗶 and a double tap
 * play and the button turns green: Tapped in. The trip starts right after the 嗶 (`onStart`): starting
 * it (location, Live Activity) holds the JS thread, so doing it on the tap made the 嗶 land 150 ms
 * after the ring closed. The trip screen opens 0.26 s later (`onDone`). Reduce Motion: no ring, the
 * same sound.
 */
export function TapInButton({
  title,
  detail,
  done,
  onStart,
  onDone,
}: {
  title: string;
  /** Quieter text after the title: when to leave. */
  detail?: string;
  done: string;
  onStart: () => void;
  onDone: () => void;
}) {
  const theme = useTheme();
  const reduce = useReducedMotion();
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [tapped, setTapped] = useState(false);
  const busy = useRef(false);
  const press = useSharedValue(1);
  const ring = useSharedValue(0);
  const green = useSharedValue(0);
  const check = useSharedValue(0);

  // Load the sounds and wake the haptic engine now, so the 嗶 lands on the ring's last frame.
  useEffect(() => {
    prepareCues();
  }, []);
  // Back on this screen (the trip ended), the button is Start again.
  useFocusEffect(
    useCallback(() => {
      busy.current = false;
      setTapped(false);
      ring.value = 0;
      green.value = 0;
      check.value = 0;
      press.value = 1;
    }, [ring, green, check, press]),
  );

  const closed = () => {
    cue("tapin");
    setTapped(true);
    onStart();
    setTimeout(onDone, HOLD_MS);
  };
  const tap = () => {
    if (busy.current) return;
    busy.current = true;
    if (reduce) {
      green.value = 1;
      check.value = 1;
      closed();
      return;
    }
    ring.value = withTiming(1, { duration: RING_MS, easing: Curve.standard }, (finished) => {
      if (finished) runOnJS(closed)();
    });
    green.value = withDelay(RING_MS, withTiming(1, { duration: 60 }));
    check.value = withDelay(RING_MS + 80, withSpring(1, spring(300, 0.4)));
  };

  // The ring: a rounded rectangle just outside the button, drawn from 0 to all of it.
  const w = size.w + OUT * 2 - STROKE;
  const h = size.h + OUT * 2 - STROKE;
  const r = Radii.card + OUT - STROKE / 2;
  const perimeter = 2 * (w + h) - 8 * r + 2 * Math.PI * r;
  const ringProps = useAnimatedProps(() => ({
    strokeDashoffset: perimeter * (1 - ring.value),
    strokeOpacity: ring.value > 0 ? 1 - Math.max(0, check.value - 0.6) * 2.5 : 0,
  }));
  const body = useAnimatedStyle(() => ({
    transform: [{ scale: press.value }],
    backgroundColor: interpolateColor(green.value, [0, 1], [theme.tint, TAPPED]),
  }));
  const startLabel = useAnimatedStyle(() => ({ opacity: 1 - green.value }));
  const doneLabel = useAnimatedStyle(() => ({
    opacity: check.value > 0 ? Math.min(1, check.value * 2) : 0,
    transform: [{ scale: 0.7 + 0.3 * check.value }],
  }));

  return (
    <View onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
      {size.w > 0 && (
        <Svg
          pointerEvents="none"
          width={size.w + OUT * 2}
          height={size.h + OUT * 2}
          style={[styles.ring, { left: -OUT, top: -OUT }]}
        >
          <AnimatedRect
            x={STROKE / 2}
            y={STROKE / 2}
            width={w}
            height={h}
            rx={r}
            fill="none"
            stroke={theme.liveDot}
            strokeWidth={STROKE}
            strokeLinecap="round"
            strokeDasharray={[perimeter, perimeter]}
            animatedProps={ringProps}
          />
        </Svg>
      )}
      <Pressable
        onPress={tap}
        onPressIn={() => {
          if (!busy.current) press.value = withTiming(0.96, { duration: 100, easing: Curve.press });
        }}
        onPressOut={() => {
          press.value = withSpring(1, spring(250, 0.3));
        }}
        accessibilityRole="button"
        accessibilityLabel={tapped ? done : detail ? `${title}, ${detail}` : title}
      >
        <Animated.View style={[styles.button, styles.shadow, { shadowColor: theme.tint }, body]}>
          <Animated.View style={[styles.label, startLabel]}>
            <Icon name="navigate" size={20} color="#FFFFFF" />
            <ThemedText style={styles.text}>{title}</ThemedText>
            {detail && (
              <ThemedText style={styles.detail} numberOfLines={1}>
                {detail}
              </ThemedText>
            )}
          </Animated.View>
          <Animated.View style={[styles.label, styles.over, doneLabel]}>
            <Icon name="check" size={20} color="#FFFFFF" />
            <ThemedText style={styles.text}>{done}</ThemedText>
          </Animated.View>
        </Animated.View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  ring: { position: "absolute" },
  button: { minHeight: 56, borderRadius: Radii.card, alignItems: "center", justifyContent: "center" },
  shadow: { shadowOpacity: 0.28, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 6 },
  label: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16 },
  over: { position: "absolute" },
  text: { color: "#FFFFFF", fontSize: 17, lineHeight: 22, fontWeight: 700 },
  detail: { color: "#FFFFFF", fontSize: 15, lineHeight: 20, fontWeight: 500, opacity: 0.92, flexShrink: 1 },
});
