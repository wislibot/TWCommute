import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AccessibilityInfo, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  cancelAnimation,
  Easing,
  FadeIn,
  FadeInDown,
  FadeInUp,
  FadeOut,
  type SharedValue,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { PrimaryButton } from "@/components/form";
import { CommuteHome } from "@/components/home/commute-home";
import { MapHome } from "@/components/home/map-home";
import { Icon } from "@/components/icon";
import { ThemedText } from "@/components/themed-text";
import { pressed } from "@/components/ui";
import { useTheme } from "@/hooks/use-theme";
import { finderFor, keepLook, type Mission, missionDone, type Spot, showLook, skipIntro, useIntro } from "@/lib/intro";
import type { HomeLayout } from "@/lib/store";

const SCRIM = "rgba(11,18,32,0.6)";
const RING = "#FFC21A";
const INK = "#14284B";
/** White on it is 5.4:1. */
const WIN = "#0A7A3D";
/** The two looks sliding past each other. */
const SLIDE = { damping: 24, stiffness: 220, mass: 0.9 };
/** Without a tap for this long, a finger shows what to do (it waits for you first, as Mario 1-1 does). */
const IDLE_MS = 3000;
/** After a win, the spotlight steps away this long, so the rider sees what their tap did. */
const REST_MS = 900;
const WIN_MS = 1800;
const FINGER = 44;

/**
 * Home, with the intro (lib/intro) over it while it runs. While picking, both looks are live side by
 * side: swipe from the edge or tap the switch to try the other, then keep one. Then that look's
 * missions run on it with a spotlight. Only the kept look stays mounted, so the intro hands over to
 * Home without reloading its map.
 */
export function IntroHome({ layout }: { layout: HomeLayout }) {
  const phase = useIntro((s) => s.phase);
  const look = useIntro((s) => s.look);
  const picking = phase === "pick";
  const shown = picking ? look : layout;
  const { width } = useWindowDimensions();
  const reduced = useReducedMotion();
  // 0: Map first on screen, 1: My commute first.
  const p = useSharedValue(shown === "commute" ? 1 : 0);
  useEffect(() => {
    const to = shown === "commute" ? 1 : 0;
    p.value = reduced ? to : withSpring(to, SLIDE);
  }, [shown, reduced, p]);
  const mapStyle = useAnimatedStyle(() => ({ transform: [{ translateX: -p.value * width }] }));
  const commuteStyle = useAnimatedStyle(() => ({ transform: [{ translateX: (1 - p.value) * width }] }));

  return (
    <View style={styles.flex}>
      {(picking || layout === "map") && (
        <Animated.View style={[StyleSheet.absoluteFill, mapStyle]} {...offScreen(shown !== "map")}>
          <MapHome />
        </Animated.View>
      )}
      {(picking || layout === "commute") && (
        <Animated.View style={[StyleSheet.absoluteFill, commuteStyle]} {...offScreen(shown !== "commute")}>
          <CommuteHome />
        </Animated.View>
      )}
      {picking && <LookPicker look={look} p={p} />}
      {phase === "missions" && <Coach />}
      <WinChip />
    </View>
  );
}

/** The look waiting off to the side, hidden from screen readers. */
const offScreen = (off: boolean) => ({
  accessibilityElementsHidden: off,
  importantForAccessibility: off ? ("no-hide-descendants" as const) : ("auto" as const),
});

/** True once `key` has stayed the same for IDLE_MS. */
function useIdle(key: unknown) {
  const [idle, setIdle] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: start over whenever key changes.
  useEffect(() => {
    setIdle(false);
    const id = setTimeout(() => setIdle(true), IDLE_MS);
    return () => clearTimeout(id);
  }, [key]);
  return idle;
}

/** The switch between the looks, swipeable, with a hint until both were seen; then Keep. */
function LookPicker({ look, p }: { look: HomeLayout; p: SharedValue<number> }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const both = useIntro((s) => s.seen.length > 1);
  const other = look === "map" ? "commute" : "map";
  const idle = useIdle(look);

  // The map takes sideways drags for itself, and Android keeps both screen edges for Back: the
  // swipe starts on the switch and the hint under it.
  const start = useSharedValue(0);
  const swipe = Gesture.Pan()
    .activeOffsetX([-8, 8])
    .onBegin(() => {
      start.value = p.value;
    })
    .onChange((e) => {
      p.value = Math.min(1, Math.max(0, start.value - e.translationX / width));
    })
    .onEnd((e) => {
      const to = p.value - (e.velocityX / width) * 0.25 > 0.5 ? 1 : 0;
      p.value = withSpring(to, { ...SLIDE, velocity: -e.velocityX / width });
      scheduleOnRN(showLook, to === 1 ? "commute" : "map");
    });
  const [hintY, setHintY] = useState(insets.top + 160);

  return (
    <>
      <View style={[styles.bar, { top: insets.top + 8 }]} pointerEvents="box-none">
        <View style={styles.flex} />
        <SkipButton />
      </View>
      <GestureDetector gesture={swipe}>
        <View collapsable={false} style={[styles.swipeZone, { top: insets.top + 52 }]}>
          <View
            style={[styles.looks, { backgroundColor: theme.sheet, shadowColor: theme.shadow }]}
            accessibilityRole="tablist"
            accessibilityLabel={t("intro.looks")}
          >
            {(["map", "commute"] as const).map((l) => (
              <Pressable
                key={l}
                onPress={() => showLook(l)}
                accessibilityRole="tab"
                accessibilityState={{ selected: look === l }}
                style={[styles.lookTab, look === l && { backgroundColor: theme.tint }]}
              >
                <ThemedText type="smallBold" numberOfLines={1} style={{ color: look === l ? "#FFFFFF" : theme.text }}>
                  {t(`intro.${l}.title`)}
                </ThemedText>
              </Pressable>
            ))}
          </View>
          {!both && (
            <Animated.View
              entering={FadeIn.duration(250)}
              onLayout={(e) => setHintY(insets.top + 52 + e.nativeEvent.layout.y + e.nativeEvent.layout.height / 2)}
            >
              <Bubble title={t(`intro.try.${other}`)} body={t("intro.try.body")} />
            </Animated.View>
          )}
        </View>
      </GestureDetector>
      {!both && idle && (
        <SwipeFinger from={look === "map" ? width - 70 : 70} to={look === "map" ? 110 : width - 110} y={hintY} />
      )}
      {both && <KeepCard look={look} />}
    </>
  );
}

/** Keep the look on screen, or (both tried) the other one, in one tap either way. */
function KeepCard({ look }: { look: HomeLayout }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const other = look === "map" ? "commute" : "map";
  const keep = (l: HomeLayout) => {
    showLook(l);
    AccessibilityInfo.isScreenReaderEnabled().then(keepLook);
  };
  return (
    <Animated.View
      entering={FadeInDown.duration(260)}
      style={[
        styles.keep,
        { backgroundColor: theme.sheet, shadowColor: theme.shadow, paddingBottom: insets.bottom + 16 },
      ]}
    >
      <ThemedText type="title3" accessibilityRole="header">
        {t("intro.keepTitle")}
      </ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {t("intro.keepBody")}
      </ThemedText>
      <View style={styles.keepButtons}>
        <PrimaryButton title={t("intro.keep", { look: t(`intro.${look}.title`) })} onPress={() => keep(look)} />
        <PrimaryButton
          kind="secondary"
          title={t("intro.keep", { look: t(`intro.${other}.title`) })}
          onPress={() => keep(other)}
        />
      </View>
    </Animated.View>
  );
}

function SkipButton() {
  const { t } = useTranslation();
  return (
    <Pressable
      onPress={skipIntro}
      accessibilityRole="button"
      hitSlop={6}
      style={({ pressed: down }) => [styles.skip, down && pressed]}
    >
      <ThemedText type="smallBold" style={{ color: INK }}>
        {t("intro.skip")}
      </ThemedText>
    </Pressable>
  );
}

function Bubble({ title, body }: { title: string; body: string }) {
  return (
    <View style={styles.bubble} accessible accessibilityLabel={`${title}. ${body}`} accessibilityLiveRegion="polite">
      <ThemedText type="headline" style={styles.onInk}>
        {title}
      </ThemedText>
      <ThemedText type="small" style={styles.bubbleBody}>
        {body}
      </ThemedText>
    </View>
  );
}

const same = (a: Spot | null, b: Spot | null) =>
  a === b ||
  (!!a &&
    !!b &&
    a.variant === b.variant &&
    Math.abs(a.x - b.x) < 2 &&
    Math.abs(a.y - b.y) < 2 &&
    Math.abs(a.w - b.w) < 2 &&
    Math.abs(a.h - b.h) < 2);

/**
 * The mission's target, followed as it moves (a bus drives on, the sheet slides). A target that never
 * shows (no stop near, no next trip) is skipped rather than leaving the rider stuck.
 */
function useSpot(mission: Mission, rest: boolean): Spot | null {
  const [spot, setSpot] = useState<Spot | null>(null);
  useEffect(() => {
    setSpot(null);
    const began = Date.now() + (rest ? REST_MS : 0);
    let alive = true;
    const tick = async () => {
      const waited = Date.now() - began;
      if (waited < 0) return;
      const find = finderFor(mission);
      const found = find ? await find(waited) : null;
      if (!alive) return;
      setSpot((prev) => (same(prev, found) ? prev : found));
      if (!found && waited > (mission === "vehicle" ? 8000 : 2500)) missionDone(mission);
    };
    tick();
    const id = setInterval(tick, 400);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [mission, rest]);
  return spot;
}

/** The missions: progress and Skip on top, a spotlight on what to touch, its words, and a finger when idle. */
function Coach() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const step = useIntro((s) => s.step);
  const total = useIntro((s) => s.missions.length);
  const mission = useIntro((s) => s.missions[s.step]) as Mission;
  const spot = useSpot(mission, step > 0);
  const idle = useIdle(`${mission}${!!spot}`);
  const [poked, setPoked] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: each mission starts without the finger.
  useEffect(() => setPoked(false), [mission]);
  const words = `intro.${spot?.variant ?? mission}`;
  const below = !!spot && spot.y + spot.h / 2 < height / 2;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {spot && (
        <>
          <Hole spot={spot} />
          <Blockers spot={spot} onPress={() => setPoked(true)} />
          <Animated.View
            key={mission}
            entering={FadeIn.duration(220)}
            pointerEvents="none"
            style={[styles.captionWrap, below ? { top: spot.y + spot.h + 14 } : { bottom: height - spot.y + 14 }]}
          >
            <Bubble title={t(`${words}.title`)} body={t(`${words}.body`)} />
          </Animated.View>
          {(idle || poked) && <Finger spot={spot} drag={mission === "sheetUp"} />}
        </>
      )}
      <View style={[styles.bar, { top: insets.top + 8 }]} pointerEvents="box-none">
        <View
          style={styles.track}
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={t("intro.progress", { step: step + 1, total })}
        >
          <View style={[styles.fill, { width: `${(step / total) * 100}%` }]} />
        </View>
        <SkipButton />
      </View>
    </View>
  );
}

/**
 * The dimmed screen with a rounded hole: a view with a border as thick as the screen, so its inner
 * edge is the hole. It moves smoothly to each new target.
 */
function Hole({ spot }: { spot: Spot }) {
  const { width, height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const B = Math.max(width, height);
  const x = useSharedValue(spot.x);
  const y = useSharedValue(spot.y);
  const w = useSharedValue(spot.w);
  const h = useSharedValue(spot.h);
  const r = useSharedValue(spot.r);
  useEffect(() => {
    const to = (sv: SharedValue<number>, v: number) => {
      sv.value = reduced ? v : withTiming(v, { duration: 260, easing: Easing.out(Easing.cubic) });
    };
    to(x, spot.x);
    to(y, spot.y);
    to(w, spot.w);
    to(h, spot.h);
    to(r, spot.r);
  }, [spot, reduced, x, y, w, h, r]);
  const scrim = useAnimatedStyle(() => ({
    left: x.value - B,
    top: y.value - B,
    width: w.value + 2 * B,
    height: h.value + 2 * B,
    borderRadius: r.value + B,
  }));
  const ring = useAnimatedStyle(() => ({
    left: x.value - 3,
    top: y.value - 3,
    width: w.value + 6,
    height: h.value + 6,
    borderRadius: r.value + 3,
  }));
  return (
    <Animated.View entering={FadeIn.duration(200)} style={StyleSheet.absoluteFill} pointerEvents="none">
      <Animated.View style={[styles.scrim, { borderWidth: B }, scrim]} />
      <Animated.View style={[styles.ring, ring]} />
    </Animated.View>
  );
}

/** Four clear blocks around the hole: touches outside it show the finger instead of doing something else. */
function Blockers({ spot, onPress }: { spot: Spot; onPress: () => void }) {
  const rects = [
    { left: 0, right: 0, top: 0, height: Math.max(0, spot.y) },
    { left: 0, right: 0, top: spot.y + spot.h, bottom: 0 },
    { left: 0, width: Math.max(0, spot.x), top: spot.y, height: spot.h },
    { left: spot.x + spot.w, right: 0, top: spot.y, height: spot.h },
  ];
  return rects.map((rect, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: always the same four sides.
    <Pressable key={i} style={[styles.abs, rect]} onPress={onPress} accessible={false} />
  ));
}

/** A finger that taps the target, or for the sheet, pushes it up. */
function Finger({ spot, drag }: { spot: Spot; drag: boolean }) {
  const reduced = useReducedMotion();
  const o = useSharedValue(reduced ? 1 : 0);
  const dy = useSharedValue(0);
  const s = useSharedValue(1);
  useEffect(() => {
    if (reduced) return;
    if (drag) {
      // 1.8 s: show, push up 170 pt, fade, rest.
      o.value = withRepeat(
        withSequence(
          withTiming(1, { duration: 200 }),
          withDelay(900, withTiming(0, { duration: 200 })),
          withTiming(0, { duration: 500 }),
        ),
        -1,
      );
      dy.value = withRepeat(
        withSequence(
          withTiming(0, { duration: 200 }),
          withTiming(-170, { duration: 900, easing: Easing.inOut(Easing.cubic) }),
          withTiming(-170, { duration: 200 }),
          withTiming(0, { duration: 500 }),
        ),
        -1,
      );
    } else {
      o.value = withTiming(1, { duration: 200 });
      s.value = withRepeat(
        withSequence(
          withTiming(0.8, { duration: 180 }),
          withTiming(1, { duration: 260 }),
          withTiming(1, { duration: 900 }),
        ),
        -1,
      );
    }
    return () => {
      cancelAnimation(o);
      cancelAnimation(dy);
      cancelAnimation(s);
    };
  }, [drag, reduced, o, dy, s]);
  const style = useAnimatedStyle(() => ({
    opacity: o.value,
    transform: [{ translateY: dy.value }, { scale: s.value }],
  }));
  // A tap lands a little below and right of its point, so the finger does not hide what it points at.
  const at = spot.finger ?? { x: spot.x + spot.w / 2, y: spot.y + spot.h / 2 };
  const nudge = drag ? 0 : Math.min(14, spot.w / 4);
  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.finger, { left: at.x - FINGER / 2 + nudge, top: at.y - FINGER / 2 + nudge }, style]}
    />
  );
}

/** The finger showing the swipe to the other look: in from the edge, across, and gone. */
function SwipeFinger({ from, to, y }: { from: number; to: number; y: number }) {
  const reduced = useReducedMotion();
  const x = useSharedValue(from);
  const o = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (reduced) return;
    x.value = withRepeat(
      withSequence(
        withTiming(from, { duration: 250 }),
        withTiming(to, { duration: 800, easing: Easing.inOut(Easing.cubic) }),
        withTiming(to, { duration: 950 }),
      ),
      -1,
    );
    o.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 250 }),
        withDelay(800, withTiming(0, { duration: 250 })),
        withTiming(0, { duration: 700 }),
      ),
      -1,
    );
    return () => {
      cancelAnimation(x);
      cancelAnimation(o);
    };
  }, [from, to, reduced, x, o]);
  const style = useAnimatedStyle(() => ({ opacity: o.value, transform: [{ translateX: x.value - FINGER / 2 }] }));
  return <Animated.View pointerEvents="none" style={[styles.finger, { left: 0, top: y - FINGER / 2 }, style]} />;
}

/** A green "done" for a moment after each mission, also read out by screen readers. */
function WinChip() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const win = useIntro((s) => s.win);
  const [shown, setShown] = useState<typeof win>(null);
  useEffect(() => {
    if (!win || Date.now() - win.at > WIN_MS) return;
    setShown(win);
    AccessibilityInfo.announceForAccessibility(t(win.key, win.values));
    const id = setTimeout(() => setShown(null), WIN_MS);
    return () => clearTimeout(id);
  }, [win, t]);
  if (!shown) return null;
  return (
    <Animated.View
      entering={FadeInUp.duration(220)}
      exiting={FadeOut.duration(200)}
      pointerEvents="none"
      style={[styles.winWrap, { top: insets.top + 50 }]}
    >
      <View style={styles.win}>
        <Icon name="check" size={16} color="#FFFFFF" />
        <ThemedText type="smallBold" style={[styles.onInk, styles.shrink]} numberOfLines={2}>
          {t(shown.key, shown.values)}
        </ThemedText>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  shrink: { flexShrink: 1 },
  abs: { position: "absolute" },
  onInk: { color: "#FFFFFF" },
  bar: { position: "absolute", left: 20, right: 16, flexDirection: "row", alignItems: "center", gap: 14 },
  skip: {
    minWidth: 44,
    minHeight: 36,
    paddingHorizontal: 16,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.94)",
  },
  track: { flex: 1, height: 8, borderRadius: 4, backgroundColor: "rgba(255,255,255,0.3)", overflow: "hidden" },
  fill: { height: 8, borderRadius: 4, backgroundColor: RING },
  // Clear of both screen edges, where Android's Back gesture starts.
  swipeZone: { position: "absolute", left: 32, right: 32, alignItems: "center", gap: 14, paddingBottom: 12 },
  looks: {
    flexDirection: "row",
    borderRadius: 22,
    padding: 4,
    gap: 4,
    shadowOpacity: 0.18,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 6,
  },
  lookTab: { minHeight: 36, borderRadius: 18, paddingHorizontal: 14, justifyContent: "center" },
  captionWrap: { position: "absolute", left: 24, right: 24, alignItems: "center" },
  bubble: { backgroundColor: INK, borderRadius: 20, paddingHorizontal: 18, paddingVertical: 12, gap: 2, maxWidth: 360 },
  bubbleBody: { color: "#FFFFFF", opacity: 0.8 },
  keep: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 20,
    paddingTop: 22,
    gap: 6,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    shadowOpacity: 0.16,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: -6 },
    elevation: 20,
  },
  keepButtons: { marginTop: 10, gap: 8 },
  scrim: { position: "absolute", borderColor: SCRIM },
  ring: { position: "absolute", borderWidth: 3, borderColor: RING },
  finger: {
    position: "absolute",
    width: FINGER,
    height: FINGER,
    borderRadius: FINGER / 2,
    backgroundColor: "rgba(255,255,255,0.9)",
    borderWidth: 2,
    borderColor: "rgba(18,32,58,0.55)",
    shadowColor: "#000000",
    shadowOpacity: 0.3,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
    elevation: 6,
  },
  winWrap: { position: "absolute", left: 24, right: 24, alignItems: "center" },
  win: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: WIN,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 8,
    maxWidth: 360,
  },
});
