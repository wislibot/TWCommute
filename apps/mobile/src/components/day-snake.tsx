import type { Itinerary, Leg, LegTime } from "@twc/contracts";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { type Stroke, useStroke } from "@/components/day-line";
import { Icon } from "@/components/icon";
import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { daySteps, type SnakeNode, snakeRows } from "@/lib/day";
import { durationMinutes, formatTime, routeName } from "@/lib/format";
import { useLocale } from "@/lib/hooks";

/** Room at each side for the bends, the leg label above the line, the line's own row, and row spacing. */
const SIDE = 26;
const LABEL = 22;
// Tall enough for a stop's name on two lines: a shorter row would make iOS cut the name to one.
const TRACK = 42;
const CENTER = LABEL + TRACK / 2;
const GAP = 8;
const LINE = 7;

/** A leg along a row: solid, or dashes / dots that fill whatever length the row gives it. */
function Stretch({ stroke }: { stroke: Stroke }) {
  if (stroke.kind === "solid") return <View style={[styles.stretch, { backgroundColor: stroke.color }]} />;
  const dot = stroke.kind === "dotted";
  return (
    <View style={[styles.stretch, styles.clip]}>
      <View style={styles.marks}>
        {Array.from({ length: 60 }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: identical marks, by position.
          <View key={i} style={[dot ? styles.dot : styles.dash, { backgroundColor: stroke.color }]} />
        ))}
      </View>
    </View>
  );
}

/**
 * The day drawn like a metro map (Figma "Live Line — Day as a line", option B): every leg is a row
 * with its train or bus and minutes on the line, a walk between two rows is the bend that joins
 * them, rows run left and right in turn, each station shows its name and time at its end of the
 * row, and each stay is an ink pill with its time window. Each row reads aloud as one sentence.
 */
export function DaySnake({ itinerary, viaNames }: { itinerary: Itinerary; viaNames: (string | undefined)[] }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const locale = useLocale();
  const stroke = useStroke();
  const [heights, setHeights] = useState<number[]>([]);
  const [width, setWidth] = useState(0);
  const rows = snakeRows(daySteps(itinerary, viaNames));
  const time = (s: LegTime) => formatTime(s.estimated ?? s.scheduled, locale);
  const minutes = (l: Leg) => t("common.minutes", { count: durationMinutes(l.durationSeconds) });

  const legLabel = (leg: Leg) => {
    if (leg.mode === "WALK") return `${t("leg.WALK")} ${minutes(leg)}`;
    if (leg.mode === "BICYCLE") return `YouBike · ${minutes(leg)}`;
    const route = [
      leg.route?.trainClass ? t(`train.${leg.route.trainClass}`) : t(`leg.${leg.mode}`),
      routeName(leg.route?.shortName, leg.route?.shortNameEn, locale),
    ]
      .filter(Boolean)
      .join(" ");
    return `${route} · ${minutes(leg)}`;
  };
  const nodeText = (n: SnakeNode) =>
    n.kind === "stay"
      ? `${t("day.stay", { place: n.name, minutes: n.minutes })}, ${time(n.from)} – ${time(n.to)}`
      : `${n.name} ${time(n.time)}`;

  const mark = (n: SnakeNode) => {
    if (n.kind === "stay")
      return (
        <View style={styles.stayMark}>
          <View
            style={[styles.pill, { backgroundColor: theme.tint }, width > 0 && { maxWidth: (width - SIDE * 2) * 0.68 }]}
          >
            <ThemedText type="smallBold" lang="zh" plain numberOfLines={2} style={[styles.onInk, styles.pillName]}>
              {n.name}
            </ThemedText>
            <ThemedText type="smallBold" plain style={[styles.onInk, styles.pillMinutes]}>
              {` · ${t("day.stayFor", { minutes: n.minutes })}`}
            </ThemedText>
          </View>
          <ThemedText type="caption" themeColor="textSecondary" style={[styles.bold, styles.window]}>
            {`${time(n.from)} – ${time(n.to)}`}
          </ThemedText>
        </View>
      );
    if (n.kind === "start")
      return <View style={[styles.ring, { borderColor: theme.text, backgroundColor: theme.surface }]} />;
    if (n.kind === "end")
      return (
        <View style={[styles.end, { backgroundColor: theme.text, borderColor: theme.surface }]}>
          <View style={[styles.endDot, { backgroundColor: theme.surface }]} />
        </View>
      );
    return <View style={[styles.station, { borderColor: theme.text, backgroundColor: theme.surface }]} />;
  };

  const label = (n: SnakeNode | undefined, align: "left" | "right", extra?: string) => (
    <View style={[styles.label, { alignItems: align === "left" ? "flex-start" : "flex-end" }]}>
      {n && n.kind !== "stay" && (
        <>
          <ThemedText type="smallBold" lang="zh" numberOfLines={2} style={{ textAlign: align }}>
            {n.name}
          </ThemedText>
          <ThemedText type="caption" themeColor="textSecondary" style={styles.bold}>
            {time(n.time)}
          </ThemedText>
        </>
      )}
      {n?.kind === "stay" && (
        <ThemedText type="caption" style={[styles.bold, styles.hidden]}>
          {`${time(n.from)} – ${time(n.to)}`}
        </ThemedText>
      )}
      {extra && (
        <View style={[styles.walk, styles.walkGap]}>
          <Icon name="walk" size={12} color={theme.textSecondary} />
          <ThemedText type="caption" themeColor="textSecondary">
            {extra}
          </ThemedText>
        </View>
      )}
    </View>
  );

  return (
    <View style={styles.wrap} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {rows.map((row, i) => {
        const ltr = i % 2 === 0;
        const dir = ltr ? "row" : "row-reverse";
        const [near, far] = ltr ? (["left", "right"] as const) : (["right", "left"] as const);
        const next = rows[i + 1];
        const bend = next && (row.turn ? stroke(row.turn) : next.leg ? stroke(next.leg) : null);
        const s = row.leg && stroke(row.leg);
        const legColor = !s
          ? undefined
          : s.kind === "dashed"
            ? theme.cautionBody
            : s.kind === "dotted"
              ? theme.textSecondary
              : s.color;
        const risk = row.leg?.dockRisk && row.leg.dockRisk.level !== "low";
        const spoken = [
          row.shared ? null : nodeText(row.start),
          row.leg && legLabel(row.leg),
          row.end && nodeText(row.end),
          row.turn && legLabel(row.turn),
        ]
          .filter(Boolean)
          .join(", ");
        return (
          <View
            // biome-ignore lint/suspicious/noArrayIndexKey: rows of one day in order.
            key={i}
            style={styles.row}
            accessible
            accessibilityLabel={spoken}
            onLayout={(e) => {
              const h = e.nativeEvent.layout.height;
              setHeights((prev) => (prev[i] === h ? prev : Object.assign([...prev], { [i]: h })));
            }}
          >
            <View style={styles.legLabel} />
            <View style={[styles.track, { flexDirection: dir }]}>
              {!row.shared && mark(row.start)}
              <View style={styles.segment}>
                {s && <Stretch stroke={s} />}
                {row.leg && (
                  <View style={styles.onLine} pointerEvents="none">
                    {risk && <Icon name="warning" size={13} color={theme.notice} />}
                    <ThemedText type="footnote" lang="zh" numberOfLines={1} style={[styles.bold, { color: legColor }]}>
                      {legLabel(row.leg)}
                    </ThemedText>
                  </View>
                )}
              </View>
              {row.end && mark(row.end)}
            </View>
            <View style={[styles.labels, { flexDirection: dir }]}>
              {label(row.shared ? undefined : row.start, near)}
              {label(row.end, far, row.turn && legLabel(row.turn))}
            </View>
            {bend && heights[i] !== undefined && (
              <View
                style={[
                  styles.bend,
                  {
                    height: (heights[i] ?? 0) + GAP + LINE,
                    borderColor: bend.color,
                    borderStyle: bend.kind,
                    borderWidth: bend.kind === "solid" ? LINE : LINE - 2,
                  },
                  ltr ? styles.bendRight : styles.bendLeft,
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
  wrap: { paddingHorizontal: SIDE, paddingTop: 2 },
  row: { marginBottom: GAP },
  legLabel: { height: LABEL },
  segment: { flex: 1, alignSelf: "stretch", justifyContent: "center" },
  onLine: {
    position: "absolute",
    bottom: TRACK + 2,
    left: -60,
    right: -60,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  track: { height: TRACK, alignItems: "center" },
  stretch: { alignSelf: "stretch", height: LINE },
  clip: { overflow: "hidden", justifyContent: "center" },
  marks: { position: "absolute", left: 0, flexDirection: "row", alignItems: "center", gap: 5 },
  dash: { width: 10, height: LINE, borderRadius: 1 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  labels: { justifyContent: "space-between", gap: 12, paddingTop: 2 },
  label: { maxWidth: "50%", flexShrink: 1, gap: 1 },
  walk: { flexDirection: "row", alignItems: "center", gap: 4 },
  walkGap: { marginTop: 4 },
  ring: { width: 22, height: 22, borderRadius: 11, borderWidth: 5 },
  station: { width: 32, height: 22, borderRadius: 11, borderWidth: 4 },
  end: { width: 26, height: 26, borderRadius: 13, borderWidth: 3, alignItems: "center", justifyContent: "center" },
  endDot: { width: 8, height: 8, borderRadius: 4 },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 36,
    borderRadius: 19,
    paddingHorizontal: 14,
    paddingVertical: 4,
    justifyContent: "center",
  },
  stayMark: { flexShrink: 1 },
  pillName: { flexShrink: 1, fontSize: 14, lineHeight: 16, textAlign: "center" },
  pillMinutes: { fontSize: 14, lineHeight: 16 },
  window: { position: "absolute", top: "100%", left: -24, right: -24, marginTop: 4, textAlign: "center" },
  hidden: { opacity: 0 },
  bend: { position: "absolute", top: CENTER - LINE / 2, width: SIDE + 2 },
  bendRight: { right: -SIDE, borderLeftWidth: 0, borderTopRightRadius: 18, borderBottomRightRadius: 18 },
  bendLeft: { left: -SIDE, borderRightWidth: 0, borderTopLeftRadius: 18, borderBottomLeftRadius: 18 },
});
