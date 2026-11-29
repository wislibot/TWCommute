import type { Leg } from "@twc/contracts";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import Animated, {
  FadeIn,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import Svg, { Circle, Line, Path } from "react-native-svg";
import { PrimaryButton } from "@/components/form";
import { ThemedText } from "@/components/themed-text";
import { Curve, spring } from "@/constants/motion";
import { useTheme } from "@/hooks/use-theme";
import { BLOCK_MS, fareBlocks, NUDGE_MS, rideClock } from "@/lib/bike-ride";
import { cue } from "@/lib/feedback";
import { useNow } from "@/lib/hooks";
import { useJourney } from "@/lib/store";

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

const SIZE = 150;
const R = 64;
const C = 2 * Math.PI * R;
const YOUBIKE = "#F5B400";
const DONE = "#16A34A";

/**
 * A rented YouBike leg (docs/design/feedback, idea 3). "I've got a bike": the lock's shackle snaps
 * open with the dock's click and two bell rings, and the wheel spins up. The ring is one 30-minute
 * fare block, filling as the rider rides; 25 minutes in, the runner nudges (bike_nudge). "I've
 * docked it": the latch clicks, the ring closes green and the summary says what the ride cost in
 * blocks, then the trip moves on. The app cannot see the dock's lock, and says so.
 */
export function BikeRide({ leg, index, onReturned }: { leg: Leg; index: number; onReturned: () => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const reduce = useReducedMotion();
  const bike = useJourney((s) => (s.bike?.leg === index ? s.bike : null));
  const now = useNow(1000);
  const [returned, setReturned] = useState<number | null>(null);
  const elapsed = bike ? (returned ?? now) - bike.at : 0;
  const { blocks, share } = fareBlocks(elapsed);

  const shackle = useSharedValue(bike ? -7 : 0);
  const spokes = useSharedValue(0);
  const fill = useSharedValue(bike ? share : 0);
  const pulse = useSharedValue(1);
  const nudge = !!bike && !returned && elapsed % BLOCK_MS >= NUDGE_MS;
  useEffect(() => {
    fill.value = returned ? withTiming(1, { duration: 200, easing: Curve.decelerate }) : share;
  }, [share, returned, fill]);
  // The ring pulses twice when the nudge comes.
  useEffect(() => {
    if (!nudge || reduce) return;
    const beat = (to: number) => withTiming(to, { duration: 150, easing: Curve.standard });
    pulse.value = withSequence(beat(1.05), beat(1), beat(1.05), beat(1));
  }, [nudge, reduce, pulse]);

  const rent = () => {
    cue("bike_rent");
    useJourney.getState().rentBike(index, Date.now());
    if (reduce) {
      shackle.value = -7;
      return;
    }
    shackle.value = withSpring(-7, spring(180, 0.5));
    spokes.value = withTiming(-540, { duration: 900, easing: Curve.decelerate });
  };
  const dock = () => {
    cue("bike_return");
    setReturned(Date.now());
    shackle.value = reduce ? 0 : withSpring(0, spring(180, 0.5));
    setTimeout(onReturned, 2600);
  };

  const ring = useAnimatedProps(() => ({ strokeDashoffset: C * (1 - fill.value) }));
  const lock = useAnimatedStyle(() => ({ transform: [{ translateY: shackle.value }] }));
  const wheel = useAnimatedStyle(() => ({ transform: [{ rotate: `${spokes.value}deg` }] }));
  const dial = useAnimatedStyle(() => ({ transform: [{ scale: pulse.value }] }));
  const ink = theme.text;

  return (
    <View style={styles.wrap}>
      <ThemedText type="smallBold">{bike ? t("bike.riding", { place: leg.to.name }) : leg.from.name}</ThemedText>
      {!bike && leg.from.bikeStation?.bikesAvailable != null && (
        <ThemedText type="caption" themeColor="textSecondary">
          {`${t("bike.bikes")} ${leg.from.bikeStation.bikesAvailable}`}
        </ThemedText>
      )}
      <Animated.View style={[styles.dial, dial]}>
        <Animated.View style={[StyleSheet.absoluteFill, wheel]}>
          <Svg width={SIZE} height={SIZE}>
            {[0, 60, 120].map((a) => (
              <Line
                key={a}
                x1={SIZE / 2 + 50 * Math.cos((a * Math.PI) / 180)}
                y1={SIZE / 2 + 50 * Math.sin((a * Math.PI) / 180)}
                x2={SIZE / 2 - 50 * Math.cos((a * Math.PI) / 180)}
                y2={SIZE / 2 - 50 * Math.sin((a * Math.PI) / 180)}
                stroke={theme.lineAhead}
                strokeWidth={3}
                strokeLinecap="round"
              />
            ))}
          </Svg>
        </Animated.View>
        <Svg width={SIZE} height={SIZE} style={StyleSheet.absoluteFill}>
          <Circle cx={SIZE / 2} cy={SIZE / 2} r={R} stroke={theme.fill} strokeWidth={10} fill="none" />
          <AnimatedCircle
            cx={SIZE / 2}
            cy={SIZE / 2}
            r={R}
            stroke={returned ? DONE : YOUBIKE}
            strokeWidth={10}
            strokeLinecap="round"
            fill="none"
            strokeDasharray={[C, C]}
            animatedProps={ring}
            // From the top, clockwise.
            transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
          />
          <Circle cx={SIZE / 2} cy={SIZE / 2} r={26} fill={theme.surface} />
        </Svg>
        {/* The lock: its shackle lifts 7 pt when the bike comes free, and drops back when docked. */}
        <View style={styles.lock} pointerEvents="none">
          <Animated.View style={lock}>
            <Svg width={22} height={16}>
              <Path d="M2 16 V9 A9 9 0 0 1 20 9 V16" stroke={ink} strokeWidth={4} strokeLinecap="round" fill="none" />
            </Svg>
          </Animated.View>
          <View style={[styles.body, { backgroundColor: ink }]} />
        </View>
      </Animated.View>
      {bike && (
        <ThemedText type="numDuration" style={styles.center}>
          {rideClock(elapsed)}
        </ThemedText>
      )}
      <ThemedText type="caption" themeColor="textSecondary" style={styles.center}>
        {t("bike.fareBlock")}
      </ThemedText>
      {nudge && (
        <Animated.View
          entering={reduce ? undefined : FadeIn}
          style={[styles.nudge, { backgroundColor: theme.cautionBg }]}
        >
          <ThemedText type="small" style={{ color: theme.cautionText }}>
            {t("bike.nudgeTitle")} · {t("bike.nudgeText", { place: leg.to.name })}
          </ThemedText>
        </Animated.View>
      )}
      {leg.dockRisk?.backup && leg.dockRisk.level !== "low" && !returned && (
        <ThemedText type="caption" themeColor="textSecondary">
          {t("bike.backupDock", { place: leg.to.name, backup: leg.dockRisk.backup.name })}
        </ThemedText>
      )}
      {returned ? (
        <Animated.View entering={reduce ? undefined : FadeIn.duration(250)} style={styles.summary}>
          <ThemedText type="headline">✓ {t("bike.returned")}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {t("bike.returnedDetail", { minutes: Math.max(1, Math.round(elapsed / 60_000)), count: blocks })}
          </ThemedText>
          <ThemedText type="caption" themeColor="textSecondary">
            {t("bike.dockCheck")}
          </ThemedText>
        </Animated.View>
      ) : bike ? (
        <PrimaryButton title={t("bike.docked")} kind="tint" large={false} onPress={dock} />
      ) : (
        <PrimaryButton title={t("bike.gotBike")} large={false} onPress={rent} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8, paddingHorizontal: 16 },
  dial: { width: SIZE, height: SIZE, alignSelf: "center" },
  lock: { position: "absolute", left: SIZE / 2 - 14, top: SIZE / 2 - 16, width: 28, alignItems: "center" },
  body: { width: 28, height: 20, borderRadius: 5, marginTop: -2 },
  center: { textAlign: "center" },
  nudge: { borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8 },
  summary: { gap: 4, alignItems: "center", paddingVertical: 4 },
});
