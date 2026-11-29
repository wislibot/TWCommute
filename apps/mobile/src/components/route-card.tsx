import type { Departure, LegMode, TrainClass } from "@twc/contracts";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, View } from "react-native";
import { LiveDot } from "@/components/badges";
import { Icon, modeIcon } from "@/components/icon";
import { LineStrip, type StripVehicle } from "@/components/line-strip";
import { ThemedText } from "@/components/themed-text";
import { pressed } from "@/components/ui";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useTheme } from "@/hooks/use-theme";
import { minutesFromNow, vehicleAt } from "@/lib/departures";
import { formatTime, routeName } from "@/lib/format";
import { useLocale } from "@/lib/hooks";
import { legColor, textOn } from "@/lib/modes";

/** Express train classes carry an orange edge on their plate, as on TRA's own boards. */
const EXPRESS: readonly TrainClass[] = ["taroko", "puyuma", "tc3000", "tzeChiang"];

/** The route's plate: its number (or train class and number) on the mode's colour. */
export function RoutePlate({
  mode,
  shortName,
  trainClass,
  color,
}: {
  mode: LegMode;
  shortName?: string;
  trainClass?: TrainClass;
  color?: string;
}) {
  const { t } = useTranslation();
  const dark = useColorScheme() === "dark";
  const bg = legColor(mode, color, dark);
  const express = !!trainClass && EXPRESS.includes(trainClass);
  const label = trainClass ? `${t(`train.${trainClass}`)} ${shortName ?? ""}`.trim() : (shortName ?? t(`leg.${mode}`));
  return (
    <View style={[styles.plate, { backgroundColor: bg }, express && styles.expressPad]}>
      {express && <View style={styles.express} />}
      <ThemedText lang="zh" plain style={[styles.plateText, { color: textOn(bg) }]} numberOfLines={2}>
        {label}
      </ThemedText>
    </View>
  );
}

/**
 * A route and direction leaving near you: its plate, where it goes, the minutes to the next one, and
 * the route drawn as a line with each approaching vehicle on it. `deps` are its departures, soonest
 * first; `stop` names where to board when the card is on a list of several stops.
 */
export function RouteCard({
  deps,
  now,
  stop,
  onPress,
}: {
  deps: Departure[];
  now: number;
  stop?: string;
  onPress?: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const dark = useColorScheme() === "dark";
  const locale = useLocale();
  const dep = deps[0];
  if (!dep) return null;
  const live = dep.realtime === "live";
  const minutes = minutesFromNow(dep, now);
  const english = locale !== "zh-TW" && dep.headsignEn ? dep.headsignEn : undefined;
  const headsign = english ?? dep.headsign;
  const color = legColor(dep.mode, dep.routeColor, dark);
  const urgent = live && minutes <= 2;
  const late =
    live && dep.mode !== "BUS" && dep.estimated
      ? Math.round((Date.parse(dep.estimated) - Date.parse(dep.scheduled)) / 60_000)
      : 0;

  // The vehicles on the strip: live ones where their time puts them, the next timetabled one too.
  const vehicles: StripVehicle[] = [];
  deps.forEach((d, i) => {
    const at = vehicleAt(d, now);
    if (at === null || (i > 0 && at < 0) || vehicles.length >= 2) return;
    const m = minutesFromNow(d, now);
    vehicles.push({
      id: d.scheduled,
      at,
      label: m === 0 ? t("realtime.arriving") : `${m} ${t("common.minUnit")}`,
      urgent: i === 0 && urgent,
      later: i > 0,
    });
  });
  const line = dep.line;
  const stopName = (s: { name: string; nameEn?: string }) => (locale !== "zh-TW" && s.nameEn) || s.name;

  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? "button" : undefined}
      style={({ pressed: down }) => [
        styles.card,
        { backgroundColor: theme.surface, borderColor: theme.cardEdge },
        down && pressed,
      ]}
    >
      <View style={styles.top}>
        <View style={styles.flex}>
          {/* The plate has its own row: beside the destination, each line name's width moved it. */}
          <View style={styles.plateRow}>
            <RoutePlate
              mode={dep.mode}
              shortName={routeName(dep.routeShortName, dep.routeShortNameEn, locale)}
              trainClass={dep.trainClass}
              color={dep.routeColor}
            />
          </View>
          <ThemedText type="headline" lang="zh" numberOfLines={2}>
            {headsign ? t("line.to", { headsign }) : t(`leg.${dep.mode}`)}
          </ThemedText>
          {(english || stop) && (
            <ThemedText type="caption" lang="zh" themeColor="textSecondary" numberOfLines={1}>
              {[english && dep.headsign ? t("line.to", { headsign: dep.headsign, lng: "zh-TW" }) : null, stop]
                .filter(Boolean)
                .join(" · ")}
            </ThemedText>
          )}
          {late >= 2 && (
            <ThemedText type="caption" style={[styles.bold, { color: theme.warning }]}>
              {t("realtime.late", { minutes: late })}
            </ThemedText>
          )}
          {dep.serviceAlert && (
            <View style={styles.inline}>
              <Icon name="warning" size={13} color={theme.notice} />
              <ThemedText type="caption" style={[styles.bold, { color: theme.cautionBody }]}>
                {t("alert.mayNotRun")}
              </ThemedText>
            </View>
          )}
        </View>
        <View style={styles.when}>
          {minutes > 60 ? (
            <ThemedText style={[styles.minutes, { color: theme.text }]}>
              {formatTime(dep.estimated ?? dep.scheduled, locale)}
            </ThemedText>
          ) : live && minutes === 0 ? (
            <ThemedText type="headline" style={{ color: theme.urgent }}>
              {t("realtime.arriving")}
            </ThemedText>
          ) : (
            <View style={styles.count}>
              <ThemedText
                style={[styles.minutes, { color: urgent ? theme.urgent : live ? theme.text : theme.textSecondary }]}
              >
                {minutes}
              </ThemedText>
              <ThemedText type="caption" style={[styles.bold, { color: urgent ? theme.urgent : theme.textSecondary }]}>
                {t("common.minUnit")}
              </ThemedText>
            </View>
          )}
          {live ? (
            <View style={styles.inline}>
              <LiveDot size={6} beat={minutes} />
              <ThemedText type="caption" style={[styles.bold, { color: theme.success }]}>
                {t("realtime.live")}
              </ThemedText>
            </View>
          ) : (
            <ThemedText type="caption" themeColor="textTertiary">
              {t("realtime.scheduled")}
            </ThemedText>
          )}
        </View>
      </View>
      {line && line.stops.length > 1 && (
        <LineStrip
          stops={line.stops.map(stopName)}
          you={line.boardIndex}
          color={color}
          vehicles={vehicles}
          icon={modeIcon(dep.mode, dep.routeId)}
          youLabel={t("line.you")}
          accessibilityLabel={vehicles.map((v) => v.label).join(", ")}
        />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  bold: { fontWeight: 700 },
  inline: { flexDirection: "row", alignItems: "center", gap: 5 },
  card: { borderRadius: 16, borderWidth: 1.5, padding: 14, paddingBottom: 6, gap: 4 },
  top: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  plateRow: { flexDirection: "row", marginBottom: 4 },
  plate: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 26,
    borderRadius: 4,
    paddingHorizontal: 7,
    paddingVertical: 4,
    overflow: "hidden",
    // About a third of a card: at 200 a long line name ("Taipei Main Station - Airport Terminal 2
    // Station") left the destination a 70 pt column. A longer name wraps onto a second line.
    maxWidth: 136,
  },
  expressPad: { paddingLeft: 11 },
  express: { position: "absolute", left: 0, top: 0, bottom: 0, width: 5, backgroundColor: "#E8731A" },
  plateText: { flexShrink: 1, fontSize: 13, lineHeight: 18, fontWeight: 800 },
  when: { alignItems: "flex-end", minWidth: 56 },
  count: { flexDirection: "row", alignItems: "baseline", gap: 3 },
  minutes: { fontSize: 28, lineHeight: 32, fontWeight: 800, fontVariant: ["tabular-nums"] },
});
