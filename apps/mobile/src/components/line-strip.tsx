import { useEffect, useRef, useState } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import type { IconName } from "@/components/icon";
import { BUS_TILT, Curve, spring, TRA_BOB, VEHICLE_MOVE } from "@/constants/motion";
import { useTheme } from "@/hooks/use-theme";
import type { VehicleKind } from "@/lib/modes";

/** A vehicle on the strip: where (a fractional stop index) and its label, e.g. "2 min". */
export interface StripVehicle {
  at: number;
  label: string;
  /** The next one, leaving within 2 minutes: a red label. */
  urgent?: boolean;
  /** A later one of the same route: a quiet label. */
  later?: boolean;
  /** Stable across refreshes (its trip, its plate), so the vehicle moves along the line instead of jumping. */
  id?: string;
}

const PAD = 18;
const BUBBLE = 52;
const LINE_Y = 40;
/** The map's vehicle sprites (scripts/gen-vehicle-sprites.mjs), drawn here this many points square. */
const SPRITE = 38;
const SPRITES = {
  bus: { body: require("../../assets/images/bus-body.png"), details: require("../../assets/images/bus-details.png") },
  train: {
    body: require("../../assets/images/train-body.png"),
    details: require("../../assets/images/train-details.png"),
  },
  metro: {
    body: require("../../assets/images/metro-body.png"),
    details: require("../../assets/images/metro-details.png"),
  },
  hsr: {
    body: require("../../assets/images/hsr-body.png"),
    details: require("../../assets/images/hsr-details.png"),
  },
};
const KIND_OF_SPRITE: Record<keyof typeof SPRITES, VehicleKind> = {
  bus: "bus",
  train: "train",
  metro: "metro",
  hsr: "hsr",
};
const SPRITE_OF: Partial<Record<IconName, keyof typeof SPRITES>> = {
  bus: "bus",
  coach: "bus",
  subway: "metro",
  tram: "metro",
  hsr: "hsr",
};

/**
 * A route as a horizontal line of stops, like the LED strip inside Taiwanese buses and trains: the
 * stops it comes from in the route's colour, "You" as a big ink dot, the stops after it greyed out,
 * and each approaching vehicle as a small plate with its minutes above it.
 */
export function LineStrip({
  stops,
  you,
  color,
  vehicles = [],
  icon,
  youLabel,
  accessibilityLabel,
}: {
  stops: string[];
  you: number;
  color: string;
  vehicles?: StripVehicle[];
  icon: IconName;
  youLabel: string;
  accessibilityLabel?: string;
}) {
  const theme = useTheme();
  const spriteKey = SPRITE_OF[icon] ?? "train";
  const sprite = SPRITES[spriteKey];
  const hsr = sprite === SPRITES.hsr;
  const [width, setWidth] = useState(0);
  const n = stops.length;
  const gap = n > 1 ? (width - PAD * 2) / (n - 1) : 0;
  const x = (i: number) => (n > 1 ? PAD + i * gap : width / 2);
  const labelWidth = Math.min(110, Math.max(30, gap - 6));
  // A vehicle's centre (one not yet on the strip waits at its left end), and its minutes bubble.
  const vehicleX = (at: number) => Math.max(PAD - 4, x(Math.max(at, -0.45)));
  const bubbleX = (at: number) => Math.min(width - BUBBLE, Math.max(0, vehicleX(at) - BUBBLE / 2));
  // A label centred under its stop. At either end it is pulled back inside the strip and starts at
  // the edge, so it may only reach halfway to the next stop: at full width it ran into its neighbour
  // ("Taishan StatiXinzhuang…" on the Airport MRT's five stops).
  const labelAt = (i: number) => {
    const reach = gap / 2 - 3;
    if (n > 1 && i === 0 && x(0) < labelWidth / 2)
      return { left: 0, width: Math.min(labelWidth, x(0) + reach), textAlign: "left" } as const;
    if (n > 1 && i === n - 1 && width - x(i) < labelWidth / 2) {
      const left = Math.max(width - labelWidth, x(i) - reach);
      return { left, width: width - left, textAlign: "right" } as const;
    }
    return { left: x(i) - labelWidth / 2, width: labelWidth, textAlign: "center" } as const;
  };

  return (
    <View
      style={styles.strip}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      accessible
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
    >
      {width > 0 && (
        <>
          <View style={[styles.line, { left: x(0), width: x(you) - x(0), backgroundColor: color }]} />
          <View style={[styles.line, { left: x(you), width: x(n - 1) - x(you), backgroundColor: theme.lineAhead }]} />
          {stops.map((label, i) => {
            const mine = i === you;
            const ahead = i > you;
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: stops of one trip in order; a loop can repeat a name.
              <View key={i} pointerEvents="none">
                <View
                  style={[
                    mine ? styles.you : styles.node,
                    {
                      left: x(i) - (mine ? 10 : 5),
                      backgroundColor: mine ? theme.tint : theme.stopNode,
                      borderColor: mine ? theme.surface : ahead ? theme.lineAhead : color,
                    },
                    mine && { shadowColor: theme.tint },
                  ]}
                />
                <Text
                  numberOfLines={1}
                  style={[
                    styles.label,
                    labelAt(i),
                    mine
                      ? [styles.youLabel, { color: theme.brandOnTint }]
                      : { color: ahead ? theme.icon : theme.textTertiary },
                  ]}
                >
                  {mine ? youLabel : label}
                </Text>
              </View>
            );
          })}
          {vehicles.map((v, i) => {
            const left = vehicleX(v.at);
            const bubbleLeft = bubbleX(v.at);
            // Two vehicles close together would stack their minutes: the next one keeps its label.
            const crowded = i > 0 && Math.abs(bubbleX(vehicles[0]?.at ?? v.at) - bubbleLeft) < BUBBLE + 4;
            const bubble = v.urgent
              ? { bg: theme.urgent, fg: "#FFFFFF" }
              : v.later
                ? { bg: theme.border, fg: theme.textSecondary }
                : { bg: theme.text, fg: theme.background };
            return (
              <MovingVehicle
                // Without an id, the strip's order is the vehicle's.
                key={v.id ?? `i${i}`}
                kind={KIND_OF_SPRITE[spriteKey]}
                left={left}
                bubbleLeft={bubbleLeft}
                label={crowded ? null : v.label}
                bubble={bubble}
              >
                {/* The map's own bus or train, seen from above, heading along the line toward you. */}
                <Image source={sprite.body} style={[styles.sprite, styles.outline, { tintColor: theme.surface }]} />
                {/* The HSR's livery is all in its details, over a white body. */}
                <Image source={sprite.body} style={[styles.sprite, { tintColor: hsr ? "#FFFFFF" : color }]} />
                <Image source={sprite.details} style={styles.sprite} />
              </MovingVehicle>
            );
          })}
        </>
      )}
    </View>
  );
}

/**
 * A vehicle that moves to its new place the way the real one does (constants/motion): a bus springs
 * and tilts back pulling away, then dips braking; the MRT decelerates exactly; a TRA train bounces on
 * the rail joints; the HSR glides in. It moves only when the data moves it. Reduce Motion: it jumps.
 */
function MovingVehicle({
  kind,
  left,
  bubbleLeft,
  label,
  bubble,
  children,
}: {
  kind: VehicleKind;
  left: number;
  bubbleLeft: number;
  label: string | null;
  bubble: { bg: string; fg: string };
  children: React.ReactNode;
}) {
  const reduce = useReducedMotion();
  const x = useSharedValue(left);
  const bx = useSharedValue(bubbleLeft);
  const tilt = useSharedValue(0);
  const bob = useSharedValue(0);
  const was = useRef(left);
  useEffect(() => {
    const moved = Math.abs(left - was.current) >= 2;
    was.current = left;
    if (!moved || reduce) {
      x.value = left;
      bx.value = bubbleLeft;
      return;
    }
    const move = VEHICLE_MOVE[kind];
    const to = (v: number) => ("spring" in move ? withSpring(v, move.spring) : withTiming(v, move));
    x.value = to(left);
    bx.value = to(bubbleLeft);
    if (kind === "bus")
      tilt.value = withSequence(
        withTiming(-BUS_TILT, { duration: 100, easing: Curve.press }),
        withTiming(2.5, { duration: 220, easing: Curve.standard }),
        withSpring(0, spring(260, 0.3)),
      );
    if (kind === "train")
      bob.value = withSequence(
        ...[150, 150, 180, 230].map((duration, k) =>
          withTiming(k % 2 === 0 ? -TRA_BOB : 0, { duration, easing: Curve.standard }),
        ),
      );
  }, [left, bubbleLeft, kind, reduce, x, bx, tilt, bob]);
  const vehicle = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value - SPRITE / 2 }, { translateY: bob.value }, { rotate: `${90 + tilt.value}deg` }],
  }));
  const tag = useAnimatedStyle(() => ({ transform: [{ translateX: bx.value }] }));
  return (
    <View pointerEvents="none">
      {label !== null && (
        <Animated.View style={[styles.bubble, tag, { backgroundColor: bubble.bg }]}>
          <Text style={[styles.bubbleText, { color: bubble.fg }]} numberOfLines={1}>
            {label}
          </Text>
        </Animated.View>
      )}
      <Animated.View style={[styles.vehicle, vehicle]}>{children}</Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  strip: { height: 66 },
  line: { position: "absolute", top: LINE_Y - 2, height: 4, borderRadius: 2 },
  node: { position: "absolute", top: LINE_Y - 5, width: 10, height: 10, borderRadius: 5, borderWidth: 2.5 },
  you: {
    position: "absolute",
    top: LINE_Y - 10,
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 3,
    shadowOpacity: 0.35,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  label: { position: "absolute", top: LINE_Y + 12, fontSize: 10, lineHeight: 13, textAlign: "center" },
  youLabel: { fontSize: 11, fontWeight: 700 },
  bubble: {
    position: "absolute",
    left: 0,
    top: 4,
    width: BUBBLE,
    height: 18,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  bubbleText: { fontSize: 11, fontWeight: 700 },
  // The sprites face up; the strip runs left to right (MovingVehicle turns them 90°).
  vehicle: { position: "absolute", left: 0, top: LINE_Y - SPRITE / 2, width: SPRITE, height: SPRITE },
  sprite: { position: "absolute", width: SPRITE, height: SPRITE },
  // The white ring the map gives its vehicles: the body a little larger, behind.
  outline: { transform: [{ scale: 1.14 }] },
});
