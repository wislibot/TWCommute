import type { Itinerary, Leg, LegMode } from "@twc/contracts";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { Icon } from "@/components/icon";
import { ThemedText } from "@/components/themed-text";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useTheme } from "@/hooks/use-theme";
import { type DayStep, daySteps } from "@/lib/day";
import { durationMinutes, formatTime, routeName } from "@/lib/format";
import { useLocale } from "@/lib/hooks";
import { legColor } from "@/lib/modes";

const RAIL = 8;
export const BIKE = "#F5B400";

export type Stroke = { kind: "solid" | "dashed" | "dotted"; color: string };

/** How a leg is drawn: rides solid in their colour, YouBike yellow dashes, walks grey dots. */
export function useStroke() {
  const theme = useTheme();
  const dark = useColorScheme() === "dark";
  return (leg: Leg): Stroke =>
    leg.mode === "WALK"
      ? { kind: "dotted", color: theme.textTertiary }
      : leg.mode === "BICYCLE"
        ? { kind: "dashed", color: BIKE }
        : { kind: "solid", color: legColor(leg.mode, leg.route?.color, dark) };
}

/** A stretch of the line, filling its row: solid, dashed or dotted. */
function Rail({ stroke, grow = true }: { stroke?: Stroke; grow?: boolean }) {
  const size = grow ? styles.grow : styles.stub;
  if (!stroke) return <View style={size} />;
  if (stroke.kind === "solid") return <View style={[size, styles.solid, { backgroundColor: stroke.color }]} />;
  const dot = stroke.kind === "dotted";
  // The marks fill whatever height the row has; absolute, so they never set that height.
  return (
    <View style={[size, styles.clip]}>
      <View style={styles.pattern}>
        {Array.from({ length: 40 }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: identical marks, by position.
          <View key={i} style={[dot ? styles.dot : styles.dash, { backgroundColor: stroke.color }]} />
        ))}
      </View>
    </View>
  );
}

/**
 * A day with stops drawn as one line, like a metro map (Figma "Live Line — Day as a line"): rides in
 * their line's colour with the train or bus and its minutes, YouBike as yellow dashes, walks as
 * dots, each stay as an ink block with its time window, rings where the day starts and changes.
 */
export function DayLine({ itinerary, viaNames }: { itinerary: Itinerary; viaNames: (string | undefined)[] }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const locale = useLocale();
  const stroke = useStroke();
  const steps = daySteps(itinerary, viaNames);
  const time = (s: { scheduled: string; estimated?: string }) => formatTime(s.estimated ?? s.scheduled, locale);
  const legOf = (s: DayStep | undefined) => (s?.kind === "leg" ? s.leg : undefined);
  const modes = new Set<LegMode>(itinerary.legs.map((l) => l.mode));

  const label = (leg: Leg) => {
    const minutes = t("common.minutes", { count: durationMinutes(leg.durationSeconds) });
    const route =
      leg.mode === "BICYCLE"
        ? "YouBike"
        : leg.mode === "WALK"
          ? t("leg.WALK")
          : [
              leg.route?.trainClass ? t(`train.${leg.route.trainClass}`) : t(`leg.${leg.mode}`),
              routeName(leg.route?.shortName, leg.route?.shortNameEn, locale),
            ]
              .filter(Boolean)
              .join(" ");
    return `${route} · ${minutes}`;
  };

  return (
    <View style={styles.wrap}>
      {steps.map((step, i) => {
        const above = legOf(steps[i - 1]);
        const below = legOf(steps[i + 1]);
        if (step.kind === "leg") {
          const s = stroke(step.leg);
          const risk = step.leg.dockRisk && step.leg.dockRisk.level !== "low";
          const color = s.kind === "dashed" ? theme.cautionBody : s.kind === "dotted" ? theme.textSecondary : s.color;
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: steps of one trip in order.
            <View key={i} style={styles.row}>
              <View style={styles.railCol}>
                <Rail stroke={s} />
              </View>
              <View style={styles.legBody}>
                <ThemedText type="smallBold" lang="zh" style={{ color }} numberOfLines={2}>
                  {label(step.leg)}
                </ThemedText>
                {risk && (
                  <View style={[styles.risk, { backgroundColor: theme.cautionBg }]}>
                    <Icon name="warning" size={12} color={theme.notice} />
                    <ThemedText type="caption" style={[styles.bold, { color: theme.cautionBody }]}>
                      {t(`risk.${step.leg.dockRisk?.level ?? "medium"}`)}
                    </ThemedText>
                  </View>
                )}
              </View>
            </View>
          );
        }
        if (step.kind === "stay") {
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: as above.
            <View key={i} style={styles.stayRow}>
              <View style={[styles.stay, { backgroundColor: theme.tint }]}>
                <ThemedText type="headline" lang="zh" style={[styles.onInk, styles.stayName]} numberOfLines={2}>
                  {step.name}
                </ThemedText>
                <ThemedText type="headline" style={styles.onInk}>
                  {` · ${t("day.stayFor", { minutes: step.minutes })}`}
                </ThemedText>
              </View>
              <ThemedText type="footnote" themeColor="textSecondary" style={[styles.window, styles.bold]}>
                {`${time(step.from)} – ${time(step.to)}`}
              </ThemedText>
            </View>
          );
        }
        const node =
          step.role === "start" ? (
            <View style={[styles.ring, { borderColor: theme.text, backgroundColor: theme.surface }]} />
          ) : step.role === "end" ? (
            <View style={[styles.end, { backgroundColor: theme.text, borderColor: theme.surface }]}>
              <View style={[styles.endDot, { backgroundColor: theme.surface }]} />
            </View>
          ) : (
            <View style={[styles.station, { borderColor: theme.text, backgroundColor: theme.surface }]} />
          );
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: as above.
          <View key={i} style={styles.row}>
            <View style={styles.railCol}>
              <Rail stroke={above && stroke(above)} grow={false} />
              {node}
              <Rail stroke={below && stroke(below)} />
            </View>
            <View style={styles.placeBody}>
              <ThemedText type="headline" lang="zh" numberOfLines={2}>
                {step.name}
              </ThemedText>
              <ThemedText type="footnote" themeColor="textSecondary" style={styles.bold}>
                {time(step.time)}
              </ThemedText>
            </View>
          </View>
        );
      })}
      <View style={[styles.legend, { borderTopColor: theme.border }]}>
        {[...modes]
          .filter((m) => m !== "WALK" && m !== "BICYCLE")
          .map((m) => (
            <Key key={m} label={t(`leg.${m}`)}>
              <View style={[styles.keyLine, { backgroundColor: legColor(m) }]} />
            </Key>
          ))}
        {modes.has("BICYCLE") && (
          <Key label="YouBike">
            <View style={styles.keyDashes}>
              {[0, 1, 2].map((k) => (
                <View key={k} style={[styles.keyDash, { backgroundColor: BIKE }]} />
              ))}
            </View>
          </Key>
        )}
        {modes.has("WALK") && (
          <Key label={t("leg.WALK")}>
            <View style={styles.keyDashes}>
              {[0, 1, 2, 3].map((k) => (
                <View key={k} style={[styles.keyDot, { backgroundColor: theme.textTertiary }]} />
              ))}
            </View>
          </Key>
        )}
        <Key label={t("day.stayKey")}>
          <View style={[styles.keyStay, { backgroundColor: theme.tint }]} />
        </Key>
      </View>
    </View>
  );
}

function Key({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={styles.key}>
      {children}
      <ThemedText type="caption" themeColor="textSecondary" style={styles.bold}>
        {label}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  bold: { fontWeight: 700 },
  onInk: { color: "#FFFFFF" },
  wrap: { paddingVertical: 4 },
  row: { flexDirection: "row", gap: 12, minHeight: 52 },
  railCol: { width: 30, alignItems: "center" },
  grow: { flex: 1, width: RAIL, minHeight: 8 },
  stub: { height: 10, width: RAIL },
  solid: {},
  clip: { overflow: "hidden", alignItems: "center" },
  pattern: { position: "absolute", top: 3, alignItems: "center", gap: 5 },
  dash: { width: RAIL, height: 9, borderRadius: 1 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  legBody: { flex: 1, justifyContent: "center", gap: 6, paddingVertical: 12 },
  risk: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 5,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  placeBody: { flex: 1, paddingTop: 4, paddingBottom: 6 },
  ring: { width: 24, height: 24, borderRadius: 12, borderWidth: 4 },
  station: { width: 30, height: 22, borderRadius: 11, borderWidth: 3.5 },
  end: { width: 26, height: 26, borderRadius: 13, borderWidth: 3, alignItems: "center", justifyContent: "center" },
  endDot: { width: 8, height: 8, borderRadius: 4 },
  stayRow: { gap: 4, paddingVertical: 4 },
  stay: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 28,
    minHeight: 56,
    paddingHorizontal: 20,
    paddingVertical: 10,
  },
  stayName: { flexShrink: 1 },
  window: { paddingLeft: 20 },
  legend: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 14,
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  key: { flexDirection: "row", alignItems: "center", gap: 6 },
  keyLine: { width: 22, height: 6, borderRadius: 2 },
  keyDashes: { flexDirection: "row", gap: 3, alignItems: "center" },
  keyDash: { width: 6, height: 6, borderRadius: 1 },
  keyDot: { width: 4, height: 4, borderRadius: 2 },
  keyStay: { width: 22, height: 12, borderRadius: 6 },
});
