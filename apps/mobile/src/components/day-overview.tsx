import type { Itinerary, Leg } from "@twc/contracts";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { type Stroke, useStroke } from "@/components/day-line";
import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { type DayAnchor, dayRows, daySteps } from "@/lib/day";
import { durationMinutes, formatTime } from "@/lib/format";
import { useLocale } from "@/lib/hooks";

const ROW = 44;
const GAP = 18;
const TURN = 22;
const LINE = 6;

/** A run of one mode along a row, as long as its minutes: solid, dashed or dotted. */
function Piece({ stroke, minutes }: { stroke: Stroke; minutes: number }) {
  const flex = Math.max(2, minutes);
  if (stroke.kind === "solid") return <View style={[styles.piece, { flex, backgroundColor: stroke.color }]} />;
  const dot = stroke.kind === "dotted";
  return (
    <View style={[styles.piece, styles.clip, { flex }]}>
      <View style={styles.marks}>
        {Array.from({ length: 30 }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: identical marks, by position.
          <View key={i} style={[dot ? styles.dot : styles.dash, { backgroundColor: stroke.color }]} />
        ))}
      </View>
    </View>
  );
}

/**
 * The day at a glance, folded like a metro map (Figma "Live Line — Day as a line"): one row per
 * stretch between the places the rider chose, turning back at each end like a snake, each mode in
 * its colour and as long as its minutes, stays as ink pills. Names and details are in the line
 * below it, which screen readers read; this picture is hidden from them.
 */
export function DayOverview({ itinerary, viaNames }: { itinerary: Itinerary; viaNames: (string | undefined)[] }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const locale = useLocale();
  const stroke = useStroke();
  const [width, setWidth] = useState(0);
  const rows = dayRows(daySteps(itinerary, viaNames));
  if (rows.length < 2) return null;

  const anchor = (a: DayAnchor) =>
    a.kind === "stay" ? (
      <View style={[styles.pill, { backgroundColor: theme.tint }]}>
        <ThemedText type="smallBold" lang="zh" plain style={styles.onInk} numberOfLines={1}>
          {t("day.stay", { place: a.name, minutes: a.minutes ?? 0 })}
        </ThemedText>
      </View>
    ) : (
      <View style={[styles.place, a.kind === "end" && styles.placeEnd]}>
        {a.kind === "start" ? (
          <View style={[styles.ring, { borderColor: theme.text, backgroundColor: theme.surface }]} />
        ) : (
          <View style={[styles.end, { backgroundColor: theme.text, borderColor: theme.surface }]}>
            <View style={[styles.endDot, { backgroundColor: theme.surface }]} />
          </View>
        )}
        <ThemedText type="caption" style={styles.bold}>
          {formatTime(a.time.estimated ?? a.time.scheduled, locale)}
        </ThemedText>
      </View>
    );

  return (
    <View
      style={[styles.wrap, { height: rows.length * ROW + (rows.length - 1) * GAP }]}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {width > 0 &&
        rows.map((row, i) => {
          const reverse = i % 2 === 1;
          const last = row.legs.at(-1);
          const turn = last && i < rows.length - 1 ? stroke(last) : null;
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: rows of one day in order.
            <View key={i}>
              <View style={[styles.row, { top: i * (ROW + GAP), flexDirection: reverse ? "row-reverse" : "row" }]}>
                {anchor(row.from)}
                <View style={[styles.strip, { flexDirection: reverse ? "row-reverse" : "row" }]}>
                  {row.legs.map((leg: Leg, k) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: legs of one row in order.
                    <Piece key={k} stroke={stroke(leg)} minutes={durationMinutes(leg.durationSeconds)} />
                  ))}
                  {row.legs.length === 0 && (
                    <View style={[styles.piece, styles.flex, { backgroundColor: theme.lineAhead }]} />
                  )}
                </View>
                {row.to && anchor(row.to)}
              </View>
              {turn && (
                <View
                  style={[
                    styles.turn,
                    {
                      top: i * (ROW + GAP) + ROW / 2 - LINE / 2,
                      borderColor: turn.color,
                      borderStyle: turn.kind,
                    },
                    reverse ? styles.turnLeft : styles.turnRight,
                  ]}
                />
              )}
            </View>
          );
        })}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bold: { fontWeight: 700 },
  onInk: { color: "#FFFFFF" },
  wrap: { marginHorizontal: 0 },
  row: { position: "absolute", left: TURN, right: TURN, height: ROW, alignItems: "center" },
  strip: { flex: 1, height: LINE, alignItems: "center" },
  piece: { height: LINE },
  clip: { overflow: "hidden", justifyContent: "center" },
  marks: { position: "absolute", left: 0, flexDirection: "row", alignItems: "center", gap: 4 },
  dash: { width: 9, height: LINE, borderRadius: 1 },
  dot: { width: 5, height: 5, borderRadius: 2.5 },
  pill: { height: 36, borderRadius: 18, paddingHorizontal: 14, justifyContent: "center", maxWidth: "62%" },
  place: { flexDirection: "row", alignItems: "center", gap: 6, paddingRight: 6 },
  placeEnd: { flexDirection: "row-reverse", paddingRight: 0, paddingLeft: 6 },
  ring: { width: 20, height: 20, borderRadius: 10, borderWidth: 4 },
  end: { width: 22, height: 22, borderRadius: 11, borderWidth: 3, alignItems: "center", justifyContent: "center" },
  endDot: { width: 7, height: 7, borderRadius: 3.5 },
  turn: { position: "absolute", width: TURN + LINE / 2, height: ROW + GAP + LINE, borderWidth: LINE },
  turnRight: { right: 0, borderLeftWidth: 0, borderTopRightRadius: 20, borderBottomRightRadius: 20 },
  turnLeft: { left: 0, borderRightWidth: 0, borderTopLeftRadius: 20, borderBottomLeftRadius: 20 },
});
