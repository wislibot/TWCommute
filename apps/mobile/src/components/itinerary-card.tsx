import type { Itinerary, Leg } from "@twc/contracts";
import { Fragment } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, View } from "react-native";
import { Icon, modeIcon } from "@/components/icon";
import { ThemedText } from "@/components/themed-text";
import { pressed, Tag } from "@/components/ui";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useTheme } from "@/hooks/use-theme";
import { durationMinutes, formatDistance, formatTime, routeName, splitDuration } from "@/lib/format";
import { useLocale } from "@/lib/hooks";
import { legKey } from "@/lib/keys";
import { legColor } from "@/lib/modes";
import { LiveDot, ModeChip, TpassBadge } from "./badges";

const isRide = (l: Leg) => l.mode !== "WALK";

/** The total time as big condensed digits and a small unit ("23 分", "1 h 5 min"). */
export function DurationText({ seconds }: { seconds: number }) {
  const { t } = useTranslation();
  const { hours, minutes } = splitDuration(seconds);
  return (
    <View style={styles.duration}>
      {hours > 0 && (
        <>
          <ThemedText type="numDuration">{hours}</ThemedText>
          <ThemedText type="small" style={styles.bold}>
            {t("common.hourUnit")}
          </ThemedText>
        </>
      )}
      <ThemedText type="numDuration">{minutes}</ThemedText>
      <ThemedText type="small" style={styles.bold}>
        {t("common.minUnit")}
      </ThemedText>
    </View>
  );
}

/** The trip as a chain of steps: walking minutes, then route chips, joined by chevrons. */
export function LegSequence({ itinerary }: { itinerary: Itinerary }) {
  const theme = useTheme();
  const locale = useLocale();
  const steps = itinerary.legs.filter((l) => l.mode !== "WALK" || l.durationSeconds >= 60);
  return (
    <View style={styles.sequence}>
      {steps.map((leg, i) => (
        <Fragment key={legKey(leg)}>
          {i > 0 && <Icon name="chevron" size={12} color={theme.icon} />}
          {leg.mode === "WALK" ? (
            <View style={styles.walk}>
              <Icon name="walk" size={16} color={theme.textSecondary} />
              <ThemedText type="footnote" themeColor="textSecondary" style={styles.semibold}>
                {durationMinutes(leg.durationSeconds)}
              </ThemedText>
            </View>
          ) : (
            <ModeChip
              mode={leg.mode}
              id={leg.route?.id}
              label={routeName(leg.route?.shortName, leg.route?.shortNameEn, locale)}
              color={leg.route?.color}
            />
          )}
        </Fragment>
      ))}
    </View>
  );
}

/** "Direct · walk 320 m" or "1 transfer · walk 320 m". */
export function TripFacts({ itinerary }: { itinerary: Itinerary }) {
  const { t } = useTranslation();
  const walked = itinerary.walkDistanceMeters;
  const facts = [
    itinerary.transfers === 0 ? t("results.direct") : t("results.transfers", { count: itinerary.transfers }),
    walked >= 50 ? t("results.walk", { distance: formatDistance(walked) }) : null,
  ].filter(Boolean);
  return <Tag label={facts.join(" · ")} />;
}

/** Warnings an option carries: may not run, dock risk with its backup station. */
export function Warnings({ itinerary }: { itinerary: Itinerary }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const risk = itinerary.legs.find((l) => l.dockRisk && l.dockRisk.level !== "low")?.dockRisk;
  const alert = itinerary.legs.some((l) => l.serviceAlert);
  const lines = [
    alert ? t("alert.mayNotRun") : null,
    risk
      ? [t(`risk.${risk.level}`), risk.backup ? t("risk.backup", { station: risk.backup.name }) : null]
          .filter(Boolean)
          .join(" · ")
      : null,
  ].filter((l): l is string => !!l);
  return (
    <>
      {lines.map((line) => (
        <View key={line} style={styles.warning}>
          <Icon name="warning" size={14} color={theme.notice} />
          <ThemedText type="caption" style={[styles.flexShrink, styles.bold, { color: theme.cautionBody }]}>
            {line}
          </ThemedText>
        </View>
      ))}
    </>
  );
}

/**
 * The best option you can still catch: which ride to board and where, a big countdown to it (green
 * and pulsing when live), the total time in the right rail, a bar of the legs, then TPASS and facts.
 * With a walk before boarding it also says how soon to leave. A YouBike trip has no departure time,
 * so it shows the bikes waiting at the pickup station instead.
 */
export function HeroCard({ itinerary, now, onPress }: { itinerary: Itinerary; now: number; onPress: () => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const locale = useLocale();
  const transit = itinerary.legs.find((l) => isRide(l) && l.mode !== "BICYCLE");
  const bike = itinerary.legs.find((l) => l.mode === "BICYCLE");
  const board = transit ?? bike;
  const bikesNow = transit ? null : (bike?.from.bikeStation?.bikesAvailable ?? null);
  const leaves = Date.parse(transit ? (transit.start.estimated ?? transit.start.scheduled) : itinerary.start);
  const minutes = Math.max(0, Math.round((leaves - now) / 60_000));
  const live = transit ? transit.realtime === "live" : bikesNow !== null;
  const walkFirst =
    transit && itinerary.legs[0]?.mode === "WALK" ? durationMinutes(itinerary.legs[0].durationSeconds) : 0;
  const slack = minutes - walkFirst;
  const color = live ? theme.success : theme.text;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed: down }) => [
        styles.hero,
        {
          backgroundColor: theme.surface,
          borderColor: slack <= 0 && walkFirst > 0 ? theme.notice : theme.cardEdge,
          shadowColor: theme.shadow,
        },
        slack <= 0 && walkFirst > 0 && styles.lastCall,
        down && pressed,
      ]}
    >
      {board && (
        <View style={styles.board}>
          <ModeChip
            mode={board.mode}
            id={board.route?.id}
            label={routeName(board.route?.shortName, board.route?.shortNameEn, locale)}
            color={board.route?.color}
            size={40}
            icon
          />
          <ThemedText type="small" lang="zh" style={[styles.flex, styles.bold]} numberOfLines={2}>
            {board.from.bikeStation?.name ?? board.from.name}
          </ThemedText>
        </View>
      )}
      <View style={styles.heroMiddle}>
        <View style={styles.flexShrink}>
          <View style={styles.inline}>
            {live && <LiveDot size={8} beat={transit?.start.estimated ?? bikesNow} />}
            <ThemedText type="footnote" style={[styles.bold, { color: live ? theme.success : theme.textSecondary }]}>
              {live ? t("realtime.live") : t("realtime.scheduled")}
            </ThemedText>
          </View>
          {bikesNow !== null ? (
            <View style={styles.countdown}>
              <ThemedText type="numHero" style={{ color }}>
                {bikesNow}
              </ThemedText>
              <ThemedText type="headline" style={[styles.heavy, { color }]}>
                {t("bike.toRent", { count: bikesNow })}
              </ThemedText>
            </View>
          ) : minutes <= 99 ? (
            <View style={styles.countdown}>
              <ThemedText type="numHero" style={{ color }}>
                {minutes}
              </ThemedText>
              <ThemedText type="headline" style={[styles.heavy, { color }]}>
                {t("results.untilDeparture")}
              </ThemedText>
            </View>
          ) : (
            <View style={styles.countdown}>
              <ThemedText type="numHero" style={[styles.heroClock, { color }]}>
                {formatTime(new Date(leaves).toISOString(), locale)}
              </ThemedText>
              <ThemedText type="headline" style={[styles.heavy, { color }]}>
                {t("results.departsAt")}
              </ThemedText>
            </View>
          )}
        </View>
        <View style={styles.total}>
          <ThemedText type="caption" themeColor="textSecondary" style={styles.semibold}>
            {t("results.total")}
          </ThemedText>
          <DurationText seconds={itinerary.durationSeconds} />
          <ThemedText type="small" themeColor="textSecondary" style={styles.semibold}>
            {formatTime(itinerary.start, locale)} – {formatTime(itinerary.end, locale)}
          </ThemedText>
        </View>
      </View>
      {walkFirst > 0 && (
        <View style={styles.inline}>
          {slack <= 0 && <Icon name="warning" size={14} color={theme.notice} />}
          <ThemedText
            type="footnote"
            style={[styles.bold, { color: slack <= 0 ? theme.cautionBody : theme.textSecondary }]}
          >
            {slack <= 0 ? t("results.leaveNow") : t("results.leaveWithin", { minutes: slack })}
          </ThemedText>
        </View>
      )}
      <LegBar itinerary={itinerary} />
      <Warnings itinerary={itinerary} />
      <View style={styles.badges}>
        {itinerary.tpass && <TpassBadge tpass={itinerary.tpass} />}
        <TripFacts itinerary={itinerary} />
      </View>
    </Pressable>
  );
}

/**
 * The trip as a Live Line, each leg in proportion to its time: rides solid in the mode's colour,
 * walks dotted, a ring where you board or change, the ink stop where you arrive.
 */
export function LegBar({ itinerary }: { itinerary: Itinerary }) {
  const theme = useTheme();
  const dark = useColorScheme() === "dark";
  const legs = itinerary.legs.filter((l) => l.mode !== "WALK" || l.durationSeconds >= 60);
  return (
    <View style={styles.bar} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {legs.map((leg, i) => {
        const minutes = durationMinutes(leg.durationSeconds);
        const walk = leg.mode === "WALK";
        const color = walk ? theme.textTertiary : legColor(leg.mode, leg.route?.color, dark);
        return (
          <View key={legKey(leg)} style={[styles.barLeg, { flex: Math.max(minutes, 3) }]}>
            <View style={styles.barTrack}>
              {walk ? (
                <View style={styles.dots}>
                  {Array.from({ length: Math.min(12, Math.max(2, minutes)) }, (_, k) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: identical dots, by position.
                    <View key={k} style={[styles.barDot, { backgroundColor: color }]} />
                  ))}
                </View>
              ) : (
                <View style={[styles.barRide, { backgroundColor: color }]} />
              )}
              {!walk && <View style={[styles.barNode, { borderColor: color, backgroundColor: theme.stopNode }]} />}
              {i === legs.length - 1 && (
                <View style={[styles.barEnd, { backgroundColor: theme.tint, borderColor: theme.surface }]} />
              )}
            </View>
            <View style={styles.walk}>
              <Icon name={modeIcon(leg.mode, leg.route?.id)} size={13} color={theme.textSecondary} />
              <ThemedText type="caption" themeColor="textSecondary" style={styles.semibold}>
                {minutes}
              </ThemedText>
            </View>
          </View>
        );
      })}
    </View>
  );
}

/**
 * Any other option: the chain of steps, the times (marked "Scheduled" without live data), warnings
 * and TPASS on the left; the total time in the right rail, so the eye scans one column.
 */
export function ItineraryCard({ itinerary, onPress }: { itinerary: Itinerary; onPress?: () => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const locale = useLocale();
  const live = itinerary.legs.some((l) => l.realtime === "live");
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? "button" : undefined}
      style={({ pressed: down }) => [
        styles.card,
        { backgroundColor: theme.surface, borderColor: theme.cardEdge, shadowColor: theme.shadow },
        down && pressed,
      ]}
    >
      <View style={styles.cardMain}>
        <LegSequence itinerary={itinerary} />
        <LegBar itinerary={itinerary} />
        <ThemedText type="footnote" themeColor="textSecondary" style={styles.semibold}>
          {formatTime(itinerary.start, locale)} – {formatTime(itinerary.end, locale)}
          {live ? "" : ` · ${t("realtime.scheduled")}`}
        </ThemedText>
        <Warnings itinerary={itinerary} />
        {itinerary.tpass && <TpassBadge tpass={itinerary.tpass} />}
      </View>
      <DurationText seconds={itinerary.durationSeconds} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  flexShrink: { flexShrink: 1 },
  bold: { fontWeight: 700 },
  heavy: { fontWeight: 800 },
  semibold: { fontWeight: 600 },
  inline: { flexDirection: "row", alignItems: "center", gap: 6 },
  duration: { flexDirection: "row", alignItems: "baseline", gap: 3 },
  sequence: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 5 },
  walk: { flexDirection: "row", alignItems: "center", gap: 2 },
  warning: { flexDirection: "row", alignItems: "center", gap: 5 },
  badges: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
  hero: { borderRadius: 16, padding: 16, gap: 12, borderWidth: 1.5 },
  lastCall: { borderWidth: 2.5 },
  board: { flexDirection: "row", alignItems: "center", gap: 10 },
  heroMiddle: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: 8 },
  countdown: { flexDirection: "row", alignItems: "baseline", gap: 5, flexWrap: "wrap" },
  heroClock: { fontSize: 48, lineHeight: 52 },
  total: { alignItems: "flex-end", gap: 2 },
  bar: { flexDirection: "row", alignItems: "flex-start", paddingRight: 8 },
  barLeg: { minWidth: 0, gap: 6 },
  barTrack: { height: 16, justifyContent: "center" },
  barRide: { height: 4 },
  barNode: { position: "absolute", left: 0, width: 12, height: 12, borderRadius: 6, borderWidth: 2.5 },
  barEnd: { position: "absolute", right: -8, width: 16, height: 16, borderRadius: 8, borderWidth: 3 },
  dots: { height: 4, flexDirection: "row", alignItems: "center", justifyContent: "space-between", overflow: "hidden" },
  barDot: { width: 4, height: 4, borderRadius: 2 },
  card: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderWidth: 1.5,
  },
  cardMain: { flex: 1, gap: 8 },
});
