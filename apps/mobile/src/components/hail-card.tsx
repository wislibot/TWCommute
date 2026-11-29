import type { Leg } from "@twc/contracts";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, View } from "react-native";
import Animated, {
  type EntryAnimationsValues,
  type ExitAnimationsValues,
  FadeIn,
  FadeOut,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { SafeAreaView } from "react-native-safe-area-context";
import { Icon } from "@/components/icon";
import { ThemedText } from "@/components/themed-text";
import { Curve, spring } from "@/constants/motion";
import { Fonts, Radii } from "@/constants/theme";
import { routeName } from "@/lib/format";
import { useLocale } from "@/lib/hooks";
import { lineName } from "@/lib/journey-view";
import { legColor, textOn } from "@/lib/modes";

/** Rises on a spring with a 20% bounce: its first reach lands on the arrival sound's release note. */
const rise = (values: EntryAnimationsValues) => {
  "worklet";
  return {
    initialValues: { transform: [{ translateY: values.targetHeight }] },
    animations: { transform: [{ translateY: withSpring(0, spring(790, 0.2)) }] },
  };
};
/** Leaves upward as the rider boards, accelerating: it becomes the ride. */
const leave = (values: ExitAnimationsValues) => {
  "worklet";
  return {
    initialValues: { transform: [{ translateY: 0 }] },
    animations: {
      transform: [{ translateY: withTiming(-values.currentHeight, { duration: 300, easing: Curve.accelerate }) }],
    },
  };
};

/**
 * The bus is here (docs/design/feedback, idea 2): the whole screen becomes its route number, big
 * enough to hold up so the driver sees who is waiting, with the plate to check and a waving hand.
 * Taipei's bus rules ask riders to wave early. It goes when the rider boards, or on Hide.
 */
export function HailCard({ leg, plate, onHide }: { leg: Leg; plate?: string; onHide: () => void }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const reduce = useReducedMotion();
  const bg = legColor(leg.mode, leg.route?.color);
  const fg = textOn(bg);
  const number = routeName(leg.route?.shortName, leg.route?.shortNameEn, locale) ?? "";
  const zh = leg.headsign;
  const en = leg.headsignEn;
  const wave = useSharedValue(0);
  useEffect(() => {
    if (reduce) return;
    const swing = (to: number) => withTiming(to, { duration: 180, easing: Curve.standard });
    // Three rounds of waving, a pause between: a gesture, not a flashing alarm.
    wave.value = withDelay(
      500,
      withRepeat(
        withSequence(swing(16), swing(-16), swing(16), swing(-16), swing(0), withTiming(0, { duration: 1400 })),
        3,
      ),
    );
  }, [reduce, wave]);
  const hand = useAnimatedStyle(() => ({ transform: [{ rotate: `${wave.value}deg` }] }));

  return (
    <Animated.View
      entering={reduce ? FadeIn : rise}
      exiting={reduce ? FadeOut : leave}
      style={[StyleSheet.absoluteFill, styles.card, { backgroundColor: bg }]}
      accessibilityViewIsModal
      accessibilityLiveRegion="assertive"
    >
      <SafeAreaView style={styles.inner}>
        <View style={styles.top}>
          <ThemedText style={[styles.kicker, { color: fg }]} numberOfLines={1}>
            {t("journey.isHere", { line: lineName(t, leg, locale) }).toUpperCase()}
          </ThemedText>
          <Pressable
            onPress={onHide}
            accessibilityRole="button"
            hitSlop={12}
            style={[styles.hide, { borderColor: fg }]}
          >
            <ThemedText style={[styles.hideText, { color: fg }]}>{t("journey.hide")}</ThemedText>
          </Pressable>
        </View>
        <ThemedText style={[styles.number, { color: fg }]} numberOfLines={1} adjustsFontSizeToFit>
          {number}
        </ThemedText>
        {zh ? (
          <ThemedText lang="zh" style={[styles.headsign, { color: fg }]} numberOfLines={1}>
            {t("vehicle.towards", { place: zh })}
          </ThemedText>
        ) : null}
        {en && locale !== "zh-TW" ? (
          <ThemedText style={[styles.sub, { color: fg }]} numberOfLines={1}>
            {t("vehicle.towards", { place: en })}
          </ThemedText>
        ) : null}
        {plate ? (
          <View style={styles.plateWrap}>
            <ThemedText style={[styles.kicker, { color: fg }]}>{t("journey.checkPlate").toUpperCase()}</ThemedText>
            <View style={styles.plate}>
              <ThemedText style={styles.plateText}>{plate}</ThemedText>
            </View>
          </View>
        ) : null}
        <View style={styles.flex} />
        <Animated.View style={[styles.hand, hand]}>
          <Icon name="hand" size={72} color={fg} />
        </Animated.View>
        <ThemedText style={[styles.wave, { color: fg }]}>{t("journey.waveItDown")}</ThemedText>
        <ThemedText style={[styles.hint, { color: fg }]}>{t("journey.waveHint")}</ThemedText>
      </SafeAreaView>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: { zIndex: 20, elevation: 20 },
  inner: { flex: 1, alignItems: "center", paddingHorizontal: 24, paddingBottom: 24 },
  top: {
    alignSelf: "stretch",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 12,
  },
  kicker: { fontSize: 13, lineHeight: 18, fontWeight: 700, letterSpacing: 1, opacity: 0.9 },
  hide: { borderWidth: 1.5, borderRadius: Radii.chip, paddingHorizontal: 12, paddingVertical: 5 },
  hideText: { fontSize: 14, fontWeight: 700 },
  number: {
    fontFamily: Fonts.numbers,
    fontSize: 200,
    lineHeight: 220,
    fontWeight: 800,
    marginTop: 8,
    alignSelf: "stretch",
    textAlign: "center",
  },
  headsign: { fontSize: 26, lineHeight: 34, fontWeight: 700 },
  sub: { fontSize: 17, lineHeight: 22, fontWeight: 500, opacity: 0.9 },
  plateWrap: { alignItems: "center", gap: 6, marginTop: 24 },
  plate: { backgroundColor: "#FFFFFF", borderRadius: 8, paddingHorizontal: 18, paddingVertical: 6 },
  plateText: { color: "#111827", fontSize: 24, lineHeight: 30, fontWeight: 800, letterSpacing: 1 },
  flex: { flex: 1 },
  hand: { marginBottom: 8 },
  wave: { fontSize: 28, lineHeight: 34, fontWeight: 800, textAlign: "center" },
  hint: { fontSize: 15, lineHeight: 21, fontWeight: 500, textAlign: "center", opacity: 0.9, marginTop: 8 },
});
