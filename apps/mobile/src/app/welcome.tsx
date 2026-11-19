import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  BackHandler,
  Image,
  type ImageSourcePropType,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  cancelAnimation,
  Easing,
  Extrapolation,
  interpolate,
  type SharedValue,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { PrimaryButton } from "@/components/form";
import { Icon } from "@/components/icon";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { pressed } from "@/components/ui";
import { useTheme } from "@/hooks/use-theme";
import { type HomeLayout, useSettings } from "@/lib/store";

/** The walkthrough screens are the Figma designs at 2x: 786 × 1704 px. */
const IMG_W = 786;
const IMG_H = 1704;
const IMAGES = {
  map: [require("@/assets/images/onboarding/map-1.jpg"), require("@/assets/images/onboarding/map-2.jpg")],
  commute: [require("@/assets/images/onboarding/commute-1.jpg")],
} satisfies Record<HomeLayout, ImageSourcePropType[]>;

/** A spot on the screenshot, in its pixels. */
type Point = { x: number; y: number };
type Rect = Point & { w: number; h: number; r: number };
/**
 * One step: the part of the screen to ring, and what the finger does there: a tap, or a drag
 * (that crossfades to the second screenshot) and then a tap.
 */
type Step = { ring: Rect; tap: Point; drag?: { from: Point; to: Point } };

const STEPS: Record<HomeLayout, Step[]> = {
  map: [
    { ring: { x: 420, y: 330, w: 180, h: 88, r: 44 }, tap: { x: 480, y: 378 } },
    { ring: { x: 30, y: 978, w: 702, h: 214, r: 32 }, tap: { x: 104, y: 1043 } },
    {
      ring: { x: 252, y: 1510, w: 284, h: 124, r: 62 },
      tap: { x: 394, y: 1572 },
      drag: { from: { x: 393, y: 840 }, to: { x: 393, y: 300 } },
    },
  ],
  commute: [
    { ring: { x: 24, y: 598, w: 738, h: 356, r: 48 }, tap: { x: 625, y: 860 } },
    { ring: { x: 22, y: 1498, w: 750, h: 144, r: 72 }, tap: { x: 702, y: 1572 } },
    { ring: { x: 24, y: 232, w: 738, h: 352, r: 34 }, tap: { x: 636, y: 516 } },
  ],
};

const RING = "#FFC21A";
/** Grey with 3:1 contrast on the page, for the other steps' dots. */
const OUTLINE = "#878F9C";
const FINGER = 44;
/** Swiping between steps: the caption leaves fast (ease-out) and the next one springs in from the far side. */
const LEAVE = { duration: 170, easing: Easing.bezier(0.23, 1, 0.32, 1) };
const ENTER = { damping: 22, stiffness: 260, mass: 0.9 };

/** Loop a track of [duration ms, value] moves forever; each track starts with a jump to its start. */
function loop(track: Array<[number, number]>) {
  return withRepeat(withSequence(...track.map(([duration, v]) => withTiming(v, { duration }))), -1);
}

/** The finger's moves for one step, in the screenshot's pixels, and the crossfade between screenshots. */
function play(step: Step, v: Record<"x" | "y" | "o" | "s" | "b" | "ro", SharedValue<number>>) {
  const { tap, drag } = step;
  if (!drag) {
    // Come in from below right, press, let go, rest: 3 s.
    const sx = tap.x + 70;
    const sy = tap.y + 160;
    v.x.value = loop([
      [0, sx],
      [250, sx],
      [600, tap.x],
      [2150, tap.x],
    ]);
    v.y.value = loop([
      [0, sy],
      [250, sy],
      [600, tap.y],
      [2150, tap.y],
    ]);
    v.o.value = loop([
      [0, 0],
      [250, 1],
      [1950, 1],
      [250, 0],
      [550, 0],
    ]);
    v.s.value = loop([
      [0, 1],
      [850, 1],
      [150, 0.8],
      [250, 1],
      [1750, 1],
    ]);
    v.b.value = 0;
    v.ro.value = withTiming(1, { duration: 300 });
    return;
  }
  // Press the sheet's handle, drag it up while the list screen fades in, then tap Map: 5.2 s.
  const { from, to } = drag;
  v.x.value = loop([
    [0, from.x],
    [1750, to.x],
    [600, tap.x],
    [2850, tap.x],
  ]);
  v.y.value = loop([
    [0, from.y],
    [500, from.y],
    [1000, to.y],
    [250, to.y],
    [600, tap.y],
    [2850, tap.y],
  ]);
  v.o.value = loop([
    [0, 0],
    [250, 1],
    [4350, 1],
    [250, 0],
    [350, 0],
  ]);
  v.s.value = loop([
    [0, 1],
    [250, 1],
    [250, 0.85],
    [1000, 0.85],
    [250, 1],
    [600, 1],
    [150, 0.8],
    [250, 1],
    [2450, 1],
  ]);
  v.b.value = loop([
    [0, 0],
    [500, 0],
    [1000, 1],
    [3350, 1],
    [350, 0],
  ]);
  v.ro.value = loop([
    [0, 0],
    [2350, 0],
    [200, 1],
    [2300, 1],
    [350, 0],
  ]);
}

/**
 * First launch: ask how the rider rides (exploring, or the same trips most days), show the Home that
 * fits in a short animated walkthrough, and remember it. Settings opens it again with `?layout=` to
 * replay one walkthrough.
 */
export default function WelcomeScreen() {
  const params = useLocalSearchParams<{ layout?: string }>();
  const replay = params.layout === "map" || params.layout === "commute" ? params.layout : null;
  const [layout, setLayout] = useState<HomeLayout | null>(replay);

  // Android's back button returns from a walkthrough to the question.
  useEffect(() => {
    if (!layout || replay) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      setLayout(null);
      return true;
    });
    return () => sub.remove();
  }, [layout, replay]);

  if (!layout) return <Chooser onChoose={setLayout} />;
  return <Walkthrough layout={layout} onBack={() => (replay ? router.back() : setLayout(null))} />;
}

/** Keep the choice and open Home, dropping the welcome (and Settings, on a replay) from the stack. */
function finish(layout: HomeLayout) {
  useSettings.getState().setHomeLayout(layout);
  if (router.canDismiss()) router.dismissTo("/");
  else router.replace("/");
}

function Chooser({ onChoose }: { onChoose: (layout: HomeLayout) => void }) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const cardWidth = Math.min((width - 16 * 2 - 12) / 2, 220);
  return (
    <ThemedView style={styles.flex}>
      <ScrollView
        contentContainerStyle={[styles.chooser, { paddingTop: insets.top + 32, paddingBottom: insets.bottom + 24 }]}
      >
        <View style={styles.intro}>
          <ThemedText type="title" accessibilityRole="header">
            {t("welcome.title")}
          </ThemedText>
          <ThemedText type="default" themeColor="textSecondary">
            {t("welcome.subtitle")}
          </ThemedText>
        </View>
        <View style={styles.cards}>
          {(["map", "commute"] as const).map((l) => (
            <Choice key={l} layout={l} width={cardWidth} onPress={() => onChoose(l)} />
          ))}
        </View>
      </ScrollView>
    </ThemedView>
  );
}

function Choice({ layout, width, onPress }: { layout: HomeLayout; width: number; onPress: () => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const title = t(`welcome.${layout}.title`);
  const body = t(`welcome.${layout}.body`);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${body}`}
      accessibilityHint={t("welcome.showMe")}
      style={({ pressed: down }) => [
        styles.choice,
        { width, backgroundColor: theme.surface, borderColor: theme.cardEdge, shadowColor: theme.shadow },
        down && pressed,
      ]}
    >
      <Image
        source={IMAGES[layout][0]}
        style={[styles.thumb, { height: ((width - 16) * IMG_H) / IMG_W, borderColor: theme.cardEdge }]}
        accessibilityIgnoresInvertColors
      />
      <View style={styles.choiceText}>
        <ThemedText type="headline">{title}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {body}
        </ThemedText>
        <View style={styles.showMe}>
          <ThemedText type="footnote" style={[styles.bold, styles.shrink]}>
            {t("welcome.showMe")}
          </ThemedText>
          <Icon name="chevron" size={14} color={theme.text} />
        </View>
      </View>
    </Pressable>
  );
}

function Walkthrough({ layout, onBack }: { layout: HomeLayout; onBack: () => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const steps = STEPS[layout];
  const [index, setIndex] = useState(0);
  const step = steps[index] as Step;
  const last = index === steps.length - 1;

  // The caption is a pager: it follows a sideways drag and turns the page on distance or a flick.
  const dx = useSharedValue(0);
  const entering = useRef(0);
  const turn = (dir: 1 | -1) => {
    if (index + dir < 0) return onBack();
    entering.current = dir;
    setIndex(index + dir);
  };
  // The new caption first renders off to the side the old one left by, then springs in from the other.
  // biome-ignore lint/correctness/useExhaustiveDependencies: dx is stable; run once per page turn.
  useEffect(() => {
    const dir = entering.current;
    entering.current = 0;
    if (!dir) return;
    if (reduced) {
      dx.value = 0;
      return;
    }
    dx.value = dir * width * 0.4;
    dx.value = withSpring(0, ENTER);
  }, [index]);
  const leave = (dir: 1 | -1) => {
    if (reduced || index + dir < 0) return turn(dir);
    dx.value = withTiming(-dir * width, LEAVE, (done) => {
      if (done) scheduleOnRN(turn, dir);
    });
  };
  const lastIndex = steps.length - 1;
  const swipe = Gesture.Pan()
    .activeOffsetX([-12, 12])
    .failOffsetY([-14, 14])
    .onChange((e) => {
      // Past the last step there is no page: the caption gives a little, with more resistance the further it goes.
      const t = e.translationX;
      dx.value = index === lastIndex && t < 0 ? -width * 0.12 * (1 - Math.exp(t / (width * 0.4))) : t;
    })
    .onEnd((e) => {
      const t = e.translationX;
      const dir = t < 0 ? 1 : -1;
      const far = Math.abs(t) > width * 0.22;
      // A flick: a short, fast drag the right way also turns the page.
      const flick = Math.abs(e.velocityX) > 450 && Math.abs(t) > 24 && Math.sign(e.velocityX) === Math.sign(t);
      if ((far || flick) && !(dir === 1 && index === lastIndex)) {
        if (reduced || index + dir < 0) {
          dx.value = withSpring(0, ENTER);
          scheduleOnRN(turn, dir);
          return;
        }
        dx.value = withTiming(-dir * width, LEAVE, (done) => {
          if (done) scheduleOnRN(turn, dir);
        });
        return;
      }
      dx.value = withSpring(0, { ...ENTER, velocity: e.velocityX });
    });
  const captionStyle = useAnimatedStyle(() => ({
    opacity: interpolate(Math.abs(dx.value), [0, width * 0.5], [1, 0], Extrapolation.CLAMP),
    transform: [{ translateX: dx.value }],
  }));

  // The phone fills what the caption leaves; k turns screenshot pixels into points.
  const phoneH = Math.min(height - insets.top - insets.bottom - 300, ((width - 96) * IMG_H) / IMG_W);
  const phoneW = (phoneH * IMG_W) / IMG_H;
  const k = phoneW / IMG_W;

  const v = {
    x: useSharedValue(step.tap.x),
    y: useSharedValue(step.tap.y),
    o: useSharedValue(0),
    s: useSharedValue(1),
    b: useSharedValue(0),
    ro: useSharedValue(1),
  };
  const ring = {
    x: useSharedValue(step.ring.x),
    y: useSharedValue(step.ring.y),
    w: useSharedValue(step.ring.w),
    h: useSharedValue(step.ring.h),
    r: useSharedValue(step.ring.r),
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: shared values are stable; replay on a new step.
  useEffect(() => {
    for (const sv of Object.values(v)) cancelAnimation(sv);
    for (const key of ["x", "y", "w", "h", "r"] as const)
      ring[key].value = reduced ? step.ring[key] : withTiming(step.ring[key], { duration: 400 });
    if (reduced) {
      // Still pictures: the screen the step ends on, with its ring.
      v.o.value = 0;
      v.b.value = step.drag ? 1 : 0;
      v.ro.value = 1;
      return;
    }
    play(step, v);
  }, [step, reduced]);

  const fingerStyle = useAnimatedStyle(() => ({
    opacity: v.o.value,
    transform: [
      { translateX: v.x.value * k - FINGER / 2 },
      { translateY: v.y.value * k - FINGER / 2 },
      { scale: v.s.value },
    ],
  }));
  const secondStyle = useAnimatedStyle(() => ({ opacity: v.b.value }));
  const ringStyle = useAnimatedStyle(() => ({
    opacity: v.ro.value,
    left: ring.x.value * k,
    top: ring.y.value * k,
    width: ring.w.value * k,
    height: ring.h.value * k,
    borderRadius: ring.r.value * k,
  }));

  const images = IMAGES[layout];
  const title = t(`welcome.${layout}.s${index + 1}.title`);
  const body = t(`welcome.${layout}.s${index + 1}.body`);

  return (
    <ThemedView style={[styles.flex, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 12 }]}>
      <View style={styles.topBar}>
        <Pressable
          onPress={() => leave(-1)}
          accessibilityRole="button"
          accessibilityLabel={t("common.back")}
          hitSlop={4}
          style={({ pressed: down }) => [styles.round, { backgroundColor: theme.fill }, down && pressed]}
        >
          <Icon name="back" size={20} color={theme.text} />
        </Pressable>
        <ThemedText type="smallBold" themeColor="textSecondary">
          {t(`welcome.${layout}.title`)}
        </ThemedText>
        <Pressable
          onPress={() => finish(layout)}
          accessibilityRole="button"
          hitSlop={4}
          style={({ pressed: down }) => [styles.skip, down && pressed]}
        >
          <ThemedText type="smallBold" style={{ color: theme.text }}>
            {t("welcome.skip")}
          </ThemedText>
        </Pressable>
      </View>

      <GestureDetector gesture={swipe}>
        <View style={styles.flex}>
          {/* The picture says nothing a screen reader needs: the caption below carries it. */}
          <View
            style={[
              styles.phone,
              { width: phoneW, height: phoneH, borderRadius: 34 * k * 2, shadowColor: theme.shadow },
            ]}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <Image source={images[0]} style={styles.fill} accessibilityIgnoresInvertColors />
            {images[1] && (
              <Animated.Image source={images[1]} style={[styles.fill, secondStyle]} accessibilityIgnoresInvertColors />
            )}
            <Animated.View pointerEvents="none" style={[styles.ring, ringStyle]} />
            <Animated.View pointerEvents="none" style={[styles.finger, fingerStyle]} />
          </View>

          <View style={styles.caption}>
            <Animated.View style={[styles.captionText, captionStyle]}>
              <ThemedText type="caption" themeColor="textSecondary" style={styles.bold}>
                {t("welcome.stepOf", { step: index + 1, total: steps.length })}
              </ThemedText>
              <ThemedText type="title3" accessibilityRole="header" accessibilityLiveRegion="polite">
                {title}
              </ThemedText>
              <ThemedText type="default" themeColor="textSecondary" style={styles.body}>
                {body}
              </ThemedText>
            </Animated.View>
            <View style={styles.dots}>
              {steps.map((_, i) => (
                <View
                  // biome-ignore lint/suspicious/noArrayIndexKey: one dot per step, in order.
                  key={i}
                  style={[
                    styles.dot,
                    { backgroundColor: i === index ? theme.tint : OUTLINE },
                    i === index && styles.dotOn,
                  ]}
                />
              ))}
            </View>
            <PrimaryButton
              title={last ? t("welcome.start") : t("welcome.next")}
              onPress={() => (last ? finish(layout) : leave(1))}
            />
          </View>
        </View>
      </GestureDetector>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  fill: { position: "absolute", top: 0, left: 0, width: "100%", height: "100%" },
  bold: { fontWeight: 600 },
  shrink: { flexShrink: 1 },
  chooser: { paddingHorizontal: 16, gap: 28 },
  intro: { gap: 8 },
  cards: { flexDirection: "row", justifyContent: "center", gap: 12 },
  choice: {
    borderRadius: 24,
    borderWidth: 1,
    padding: 8,
    gap: 12,
    shadowOpacity: 0.1,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  thumb: { width: "100%", borderRadius: 18, borderWidth: StyleSheet.hairlineWidth },
  choiceText: { gap: 4, paddingHorizontal: 6, paddingBottom: 8 },
  showMe: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 6, minHeight: 24 },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    minHeight: 44,
  },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  skip: { minWidth: 44, minHeight: 44, alignItems: "flex-end", justifyContent: "center" },
  phone: {
    alignSelf: "center",
    marginTop: 12,
    overflow: "hidden",
    backgroundColor: "#E9ECF0",
    shadowOpacity: 0.22,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  ring: {
    position: "absolute",
    borderWidth: 4,
    borderColor: RING,
    shadowColor: RING,
    shadowOpacity: 0.7,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 0 },
  },
  finger: {
    position: "absolute",
    top: 0,
    left: 0,
    width: FINGER,
    height: FINGER,
    borderRadius: FINGER / 2,
    backgroundColor: "rgba(255,255,255,0.85)",
    borderWidth: 2,
    borderColor: "rgba(18,32,58,0.55)",
    shadowColor: "#000000",
    shadowOpacity: 0.3,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
    elevation: 6,
  },
  caption: { flex: 1, justifyContent: "flex-end", paddingHorizontal: 24, gap: 8 },
  captionText: { gap: 8 },
  body: { minHeight: 48 },
  dots: { flexDirection: "row", gap: 6, alignSelf: "center", marginVertical: 8 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  dotOn: { width: 22 },
});
