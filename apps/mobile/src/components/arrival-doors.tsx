import { useEffect, useLayoutEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { ThemedText } from "@/components/themed-text";
import { Curve } from "@/constants/motion";
import { useTheme } from "@/hooks/use-theme";

/** As long as the MRT chime from its first note to its last: the doors are open on the last one. */
const PART_MS = 360;

/**
 * The MRT is here (docs/design/feedback, idea 2): the screen parts like the platform screen doors,
 * on the chime, then gets out of the way. Mounted only when motion is allowed; `onDone` unmounts it.
 */
export function ArrivalDoors({ color, onDone }: { color: string; onDone: () => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const open = useSharedValue(0);
  // Once, on mount: the screen re-renders while the doors part, and must not restart them.
  const done = useRef(onDone);
  useLayoutEffect(() => {
    done.current = onDone;
  });
  useEffect(() => {
    const finish = () => done.current();
    open.value = withTiming(1, { duration: PART_MS, easing: Curve.standard }, (finished) => {
      if (finished) runOnJS(finish)();
    });
  }, [open]);
  const left = useAnimatedStyle(() => ({ transform: [{ translateX: (-width / 2) * open.value }] }));
  const right = useAnimatedStyle(() => ({ transform: [{ translateX: (width / 2) * open.value }] }));
  const door = [styles.door, { backgroundColor: theme.surface, borderColor: theme.border }];
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.wrap]}>
      <Animated.View style={[door, styles.left, left]}>
        <View style={[styles.stripe, { backgroundColor: color }]} />
        <ThemedText style={[styles.word, styles.alignRight]}>{t("journey.doorsLeft")}</ThemedText>
        <View style={[styles.glass, { backgroundColor: theme.fill }]} />
      </Animated.View>
      <Animated.View style={[door, styles.right, right]}>
        <View style={[styles.stripe, { backgroundColor: color }]} />
        <ThemedText style={styles.word}>{t("journey.doorsRight")}</ThemedText>
        <View style={[styles.glass, { backgroundColor: theme.fill }]} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: "row", zIndex: 20, elevation: 20 },
  door: { flex: 1, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 16 },
  left: { alignItems: "flex-end" },
  right: { alignItems: "flex-start" },
  stripe: { position: "absolute", top: 0, left: 0, right: 0, height: 12 },
  word: { marginTop: 120, fontSize: 28, lineHeight: 34, fontWeight: 800 },
  alignRight: { textAlign: "right" },
  // The doors' glass panes, with their rounded corners.
  glass: { alignSelf: "stretch", flex: 1, marginTop: 24, marginBottom: 140, borderRadius: 8 },
});
