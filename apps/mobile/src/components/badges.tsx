import type { DockRisk, LegMode, Realtime, TpassCoverage } from "@twc/contracts";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { PixelRatio, StyleSheet, Text, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { Icon, modeIcon } from "@/components/icon";
import { ThemedText } from "@/components/themed-text";
import { Radii } from "@/constants/theme";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useTheme } from "@/hooks/use-theme";
import { legColor, textOn } from "@/lib/modes";

const CHIP = {
  28: { radius: 8, font: 12, icon: 13, minWidth: 0 },
  36: { radius: 9, font: 13, icon: 16, minWidth: 0 },
  40: { radius: Radii.chip, font: 15, icon: 16, minWidth: 54 },
} as const;

/**
 * A route chip in the mode's (or the route's own) colour. Route names are never shortened. Inline
 * chips (28) and timeline chips (36) carry the mode icon; row chips (40) are the route alone.
 */
export function ModeChip({
  mode,
  id,
  label,
  color,
  size = 28,
  icon = size !== 40,
}: {
  mode: LegMode;
  /** The route's id, which tells HSR from TRA. */
  id?: string;
  label?: string;
  color?: string;
  size?: 28 | 36 | 40;
  icon?: boolean;
}) {
  const { t } = useTranslation();
  const dark = useColorScheme() === "dark";
  const bg = legColor(mode, color, dark);
  const fg = textOn(bg);
  const spec = CHIP[size];
  return (
    <View
      style={[
        styles.chip,
        { minHeight: size, borderRadius: spec.radius, minWidth: spec.minWidth, backgroundColor: bg },
        // Larger text gets a wider chip, so a line's name is not cut where it fitted at the usual size.
        { maxWidth: 170 * Math.max(1, PixelRatio.getFontScale()) },
      ]}
    >
      {icon && <Icon name={modeIcon(mode, id)} size={spec.icon} color={fg} />}
      <ThemedText
        lang={label ? "zh" : undefined}
        style={[styles.chipText, { fontSize: spec.font, color: fg }, size === 28 && styles.heavy]}
        numberOfLines={1}
      >
        {label ?? t(`leg.${mode}`)}
      </ThemedText>
    </View>
  );
}

/**
 * The live dot: it pulses twice when it appears and each time `beat` changes (pass the live value
 * or its fetch time), then rests; solid when motion is reduced. A forever pulse kept a 120 Hz phone
 * redrawing the whole screen: 67–87% of a core on an idle Home (Xiaomi 14, 2026-11-27).
 */
export function LiveDot({ size = 7, beat }: { size?: number; beat?: unknown }) {
  const theme = useTheme();
  const reduced = useReducedMotion();
  const t = useSharedValue(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new beat restarts the pulse.
  useEffect(() => {
    if (reduced) return;
    t.value = 0;
    t.value = withRepeat(withTiming(1, { duration: 1800 }), 2, false);
  }, [reduced, t, beat]);
  const halo = useAnimatedStyle(() => ({
    opacity: 0.55 * (1 - t.value),
    transform: [{ scale: 1 + t.value * 1.7 }],
  }));
  const dot = { width: size, height: size, borderRadius: size / 2, backgroundColor: theme.liveDot };
  return <View style={dot}>{!reduced && <Animated.View style={[StyleSheet.absoluteFill, dot, halo]} />}</View>;
}

/** A status pill: 30 pt, always a word (and an icon or dot), so it survives greyscale. */
function Pill({
  text,
  bg,
  fg,
  icon,
  live,
}: {
  text: string;
  bg: string;
  fg: string;
  icon?: "warning";
  live?: boolean;
}) {
  return (
    <View style={[styles.pill, { backgroundColor: bg }]}>
      {live && <LiveDot beat={text} />}
      {icon && <Icon name={icon} size={13} color={fg} />}
      <ThemedText type="caption" style={[styles.pillText, { color: fg }]} numberOfLines={1}>
        {text}
      </ThemedText>
    </View>
  );
}

/** Every time shown in the app says whether it is live (green, pulsing) or from the timetable. */
export function RealtimeBadge({ realtime, text }: { realtime: Realtime; text?: string }) {
  const { t } = useTranslation();
  const theme = useTheme();
  return realtime === "live" ? (
    <Pill text={text ?? t("realtime.live")} bg={theme.liveTint} fg={theme.liveOnTint} live />
  ) : (
    <Pill text={text ?? t("realtime.scheduled")} bg={theme.fill} fg={theme.onFill} />
  );
}

/** The timetable lists this bus, but live data says it may not run (see ServiceAlert). */
export function ServiceAlertBadge() {
  const { t } = useTranslation();
  const theme = useTheme();
  return <Pill text={t("alert.mayNotRun")} bg={theme.cautionBg} fg={theme.cautionBody} icon="warning" />;
}

export function DockRiskBadge({ risk }: { risk: DockRisk }) {
  const { t } = useTranslation();
  const theme = useTheme();
  if (risk.level === "low") return null;
  return <Pill text={t(`risk.${risk.level}`)} bg={theme.cautionBg} fg={theme.cautionBody} icon="warning" />;
}

/**
 * TPASS coverage on a light plate (it stays light in dark mode): the wordmark alone when covered, a
 * half disc when partly, "?" when it may be, faded and struck through when not covered.
 */
export function TpassBadge({ tpass }: { tpass: TpassCoverage }) {
  const { t } = useTranslation();
  const { coverage } = tpass;
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={t(`tpass.${coverage}`)} style={styles.plate}>
      <Text style={[styles.wordmark, coverage === "not_covered" && styles.faded]}>TPASS</Text>
      {coverage === "partial" && (
        <View style={styles.halfRing}>
          <View style={styles.halfFill} />
        </View>
      )}
      {coverage === "unknown" && (
        <View style={styles.maybe}>
          <Text style={styles.maybeText}>?</Text>
        </View>
      )}
      {coverage === "not_covered" && <View style={styles.strike} />}
    </View>
  );
}

const ink = "#3C4455";

const styles = StyleSheet.create({
  chip: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingHorizontal: 8,
    maxWidth: 170,
    alignSelf: "flex-start",
  },
  chipText: { fontWeight: 700, lineHeight: 18 },
  heavy: { fontWeight: 800 },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 30,
    borderRadius: Radii.badge,
    paddingHorizontal: 9,
    alignSelf: "flex-start",
  },
  pillText: { fontWeight: 700 },
  plate: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    height: 30,
    borderRadius: Radii.badge,
    paddingHorizontal: 7,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#D9DEE5",
    alignSelf: "flex-start",
  },
  wordmark: { fontSize: 12, fontWeight: 900, fontStyle: "italic", letterSpacing: 0.3, color: "#0E1424" },
  faded: { opacity: 0.35 },
  halfRing: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 1.6,
    borderColor: ink,
    overflow: "hidden",
    alignItems: "flex-end",
  },
  halfFill: { width: 5.5, height: "100%", backgroundColor: ink },
  maybe: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: "#EEF0F4",
    alignItems: "center",
    justifyContent: "center",
  },
  maybeText: { fontSize: 11, fontWeight: 800, color: ink },
  strike: {
    position: "absolute",
    left: 5,
    right: 5,
    top: 13,
    height: 2,
    borderRadius: 1,
    backgroundColor: "#5D6577",
    transform: [{ rotate: "-16deg" }],
  },
});
