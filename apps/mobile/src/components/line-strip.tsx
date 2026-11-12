import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Icon, type IconName } from "@/components/icon";
import { useTheme } from "@/hooks/use-theme";

/** A vehicle on the strip: where (a fractional stop index) and its label, e.g. "2 min". */
export interface StripVehicle {
  at: number;
  label: string;
  /** The next one, leaving within 2 minutes: a red label. */
  urgent?: boolean;
  /** A later one of the same route: a quiet label. */
  later?: boolean;
}

const PAD = 18;
const BUBBLE = 52;
const LINE_Y = 40;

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
  const [width, setWidth] = useState(0);
  const n = stops.length;
  const gap = n > 1 ? (width - PAD * 2) / (n - 1) : 0;
  const x = (i: number) => (n > 1 ? PAD + i * gap : width / 2);
  const labelWidth = Math.min(110, Math.max(44, gap + 4));
  // A label centred under its stop, pulled back inside the strip at either end.
  const labelAt = (i: number) => {
    const left = Math.min(width - labelWidth, Math.max(0, x(i) - labelWidth / 2));
    const align = left === 0 && i === 0 ? "left" : left === width - labelWidth && i === n - 1 ? "right" : "center";
    return { left, width: labelWidth, textAlign: align } as const;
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
                      backgroundColor: mine ? theme.tint : theme.surface,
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
          {vehicles.map((v) => {
            const left = Math.max(PAD - 4, x(Math.max(v.at, -0.45)));
            const bubbleLeft = Math.min(width - BUBBLE, Math.max(0, left - BUBBLE / 2));
            const bubble = v.urgent
              ? { bg: theme.urgent, fg: "#FFFFFF" }
              : v.later
                ? { bg: theme.border, fg: theme.textSecondary }
                : { bg: theme.text, fg: theme.background };
            return (
              <View key={`${v.at}-${v.label}`} pointerEvents="none">
                <View style={[styles.bubble, { left: bubbleLeft, backgroundColor: bubble.bg }]}>
                  <Text style={[styles.bubbleText, { color: bubble.fg }]} numberOfLines={1}>
                    {v.label}
                  </Text>
                </View>
                <View style={[styles.vehicle, { left: left - 12, backgroundColor: color, borderColor: theme.surface }]}>
                  <Icon name={icon} size={11} color="#FFFFFF" />
                </View>
              </View>
            );
          })}
        </>
      )}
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
    top: 4,
    width: BUBBLE,
    height: 18,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  bubbleText: { fontSize: 11, fontWeight: 700 },
  vehicle: {
    position: "absolute",
    top: LINE_Y - 9,
    width: 24,
    height: 18,
    borderRadius: 5,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
});
