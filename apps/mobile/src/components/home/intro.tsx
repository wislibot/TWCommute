import { requireOptionalNativeModule } from "expo";
import { GlassView, isGlassEffectAPIAvailable } from "expo-glass-effect";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AccessibilityInfo,
  Platform,
  Pressable,
  type StyleProp,
  StyleSheet,
  useWindowDimensions,
  View,
  type ViewStyle,
} from "react-native";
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
import { PrimaryButton } from "@/components/form";
import { CommuteHome } from "@/components/home/commute-home";
import { MapHome } from "@/components/home/map-home";
import { useRise } from "@/components/home/rise";
import { measureSpot } from "@/components/home/spot";
import { Icon } from "@/components/icon";
import { ThemedText } from "@/components/themed-text";
import { pressed } from "@/components/ui";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useTheme } from "@/hooks/use-theme";
import {
  finderFor,
  keepLook,
  type Mission,
  missionDone,
  type Spot,
  showLook,
  skipIntro,
  stir,
  useIntro,
} from "@/lib/intro";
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
  // A finger on Home stirs the picker; one on the picker's own controls does not (they mark their
  // touches first: touch events bubble from the view touched up to here).
  const owner = useRef<"chrome" | "home" | null>(null);
  const lift = () => {
    if (owner.current === "home") stir("touch", false);
    owner.current = null;
  };

  return (
    <View
      style={styles.flex}
      onTouchStart={() => {
        if (owner.current === "chrome") return;
        owner.current = "home";
        stir("touch", true);
      }}
      onTouchEnd={(e) => e.nativeEvent.touches.length === 0 && lift()}
      onTouchCancel={lift}
    >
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
      {picking && (
        <LookPicker
          look={look}
          onChromeTouch={() => {
            owner.current = "chrome";
          }}
        />
      )}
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

/**
 * Real glass where the platform can: iOS, when this build has it. Android cannot blur the map
 * (MapLibre draws into a SurfaceView, which view-based blur cannot read), so there it is solid.
 */
const GLASS = Platform.OS === "ios" && !!requireOptionalNativeModule("ExpoGlassEffect") && isGlassEffectAPIAvailable();
/** Dark glass alone is thin over a lit map; the sheet colour tints it so labels keep 4.5:1. */
const DARK_GLASS_TINT = "#151B2999";
/**
 * Without glass (Android), a shadow cannot show on a dark Home, so in dark the surface steps up in
 * tone instead, as Material's dark elevation does. The switch stops where its chosen tab keeps 3:1;
 * the Keep card goes higher, where its grey line still reads 5.25:1 and the second button stands out
 * as much as in light.
 */
const LIFT_DARK = { track: "#232B3C", card: "#2C3549" };

/**
 * What the picker's controls float on: no outline, as Google Maps, Uber and Apple float theirs.
 * iOS gets Liquid Glass ("regular": compared on the simulator, "clear" let the text behind show
 * through the labels); Android gets white on a soft shadow, as Google Maps there.
 */
function Surface({
  radius,
  card,
  style,
  children,
}: {
  radius: number;
  card?: boolean;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const theme = useTheme();
  const dark = useColorScheme() === "dark";
  if (GLASS)
    return (
      <GlassView
        glassEffectStyle="regular"
        colorScheme={dark ? "dark" : "light"}
        tintColor={dark ? DARK_GLASS_TINT : undefined}
        style={[{ borderRadius: radius }, style]}
      >
        {children}
      </GlassView>
    );
  return (
    <View
      style={[
        styles.lift,
        {
          borderRadius: radius,
          backgroundColor: dark ? LIFT_DARK[card ? "card" : "track"] : theme.sheet,
          shadowColor: "#000000",
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

/** Hidden from screen readers while stepped aside. */
const a11yHidden = (hidden: boolean) => ({
  accessibilityElementsHidden: hidden,
  importantForAccessibility: hidden ? ("no-hide-descendants" as const) : ("auto" as const),
});

/**
 * The switch between the looks floating at the top, and Keep floating at the bottom once both were
 * seen. Both step aside while anything on Home is touched or moving, and come back after a quiet
 * moment (lib/intro: stir), as the Map pill does on scroll. A screen reader keeps them in place.
 */
function LookPicker({ look, onChromeTouch }: { look: HomeLayout; onChromeTouch: () => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const both = useIntro((s) => s.seen.length > 1);
  const calm = useIntro((s) => s.calm);
  const other = look === "map" ? "commute" : "map";
  const idle = useIdle(`${look}${calm}`);
  const [reader, setReader] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isScreenReaderEnabled().then(setReader);
    const sub = AccessibilityInfo.addEventListener("screenReaderChanged", setReader);
    return () => sub.remove();
  }, []);
  const show = useSharedValue(true);
  useEffect(() => {
    show.value = calm || reader;
  }, [calm, reader, show]);
  const [topH, setTopH] = useState(60);
  const [keepH, setKeepH] = useState(240);
  const top = useRise(show, -(insets.top + topH + 16), true);
  const bottom = useRise(show, keepH + insets.bottom + 24, true);

  // Until the other look was tried, a finger taps it after a quiet while; no words needed.
  const otherTab = useRef<View>(null);
  const [hint, setHint] = useState<Spot | null>(null);
  useEffect(() => {
    if (both || !idle || !calm) {
      setHint(null);
      return;
    }
    measureSpot(otherTab.current, 0, 18).then(setHint);
  }, [both, idle, calm]);

  return (
    <>
      <Animated.View
        style={[styles.topChrome, { top: insets.top + 8 }, top.style]}
        pointerEvents={top.shown ? "box-none" : "none"}
        onTouchStart={onChromeTouch}
        onLayout={(e) => setTopH(e.nativeEvent.layout.height)}
        {...a11yHidden(!top.shown)}
      >
        <View style={styles.topRow}>
          <Surface radius={24} style={styles.looks}>
            <View style={styles.lookTabs} accessibilityRole="tablist" accessibilityLabel={t("intro.looks")}>
              {(["map", "commute"] as const).map((l) => (
                <Pressable
                  key={l}
                  ref={l === other ? otherTab : undefined}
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
          </Surface>
          <Surface radius={24}>
            <SkipButton floating />
          </Surface>
        </View>
      </Animated.View>
      {hint && <Finger spot={hint} drag={false} />}
      {both && (
        <Animated.View
          style={[styles.keepWrap, { bottom: insets.bottom + 10 }, bottom.style]}
          pointerEvents={bottom.shown ? "box-none" : "none"}
          onTouchStart={onChromeTouch}
          onLayout={(e) => setKeepH(e.nativeEvent.layout.height)}
          {...a11yHidden(!bottom.shown)}
        >
          <Surface radius={28} card>
            <KeepCard look={look} />
          </Surface>
        </Animated.View>
      )}
    </>
  );
}

/** Keep the look on screen, or (both tried) the other one, in one tap either way. */
function KeepCard({ look }: { look: HomeLayout }) {
  const { t } = useTranslation();
  const other = look === "map" ? "commute" : "map";
  const keep = (l: HomeLayout) => {
    showLook(l);
    AccessibilityInfo.isScreenReaderEnabled().then(keepLook);
  };
  return (
    <Animated.View entering={FadeInDown.duration(260)} style={styles.keep}>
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

/** Skip: on the picker it sits on a Surface; over the missions' dim, a plain white pill. */
function SkipButton({ floating }: { floating?: boolean }) {
  const { t } = useTranslation();
  const theme = useTheme();
  return (
    <Pressable
      onPress={skipIntro}
      accessibilityRole="button"
      hitSlop={6}
      style={({ pressed: down }) => [floating ? styles.skipOnSurface : styles.skip, down && pressed]}
    >
      <ThemedText type="smallBold" style={{ color: floating ? theme.text : INK }}>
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
  topChrome: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  topRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  looks: { flexShrink: 1, padding: 4 },
  lookTabs: { flexDirection: "row", gap: 4 },
  // A soft, two-depth shadow instead of an outline, as Google Maps lifts its floating buttons.
  lift: { shadowOpacity: 0.2, shadowRadius: 14, shadowOffset: { width: 0, height: 5 }, elevation: 8 },
  skipOnSurface: { minHeight: 48, minWidth: 64, paddingHorizontal: 18, alignItems: "center", justifyContent: "center" },
  lookTab: { minHeight: 36, borderRadius: 18, paddingHorizontal: 14, justifyContent: "center", flexShrink: 1 },
  captionWrap: { position: "absolute", left: 24, right: 24, alignItems: "center" },
  bubble: { backgroundColor: INK, borderRadius: 20, paddingHorizontal: 18, paddingVertical: 12, gap: 2, maxWidth: 360 },
  bubbleBody: { color: "#FFFFFF", opacity: 0.8 },
  keepWrap: { position: "absolute", left: 10, right: 10 },
  keep: { paddingHorizontal: 18, paddingTop: 18, paddingBottom: 14, gap: 4 },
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
