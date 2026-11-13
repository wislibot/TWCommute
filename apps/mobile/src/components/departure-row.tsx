import type { Departure } from "@twc/contracts";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { LiveDot, ModeChip } from "@/components/badges";
import { Icon } from "@/components/icon";
import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { minutesFromNow } from "@/lib/departures";
import { formatTime, routeName } from "@/lib/format";
import { useLocale } from "@/lib/hooks";

/**
 * One departure: the route chip, where it goes (and any warning), and when it leaves as big
 * condensed minutes. Live minutes are green with a pulsing "Live"; timetable minutes are grey with
 * the timetabled clock time. Beyond an hour the clock time replaces the minutes.
 */
export function DepartureRow({ dep, now, first }: { dep: Departure; now: number; first?: boolean }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const locale = useLocale();
  const live = dep.realtime === "live";
  const minutes = minutesFromNow(dep, now);
  // Bus and TRA train numbers fit the chip; other rail "routes" are end-to-end names that read better
  // as the title next to a plain "Train" chip.
  const name = routeName(dep.routeShortName, dep.routeShortNameEn, locale);
  const longName = (dep.mode === "RAIL" && !/^\d+$/.test(name ?? "")) || (name?.length ?? 0) > 6;
  const headsign = (locale !== "zh-TW" && dep.headsignEn) || dep.headsign;
  const towards = headsign ? t("leg.towards", { headsign }) : longName ? name : null;
  const title = [dep.trainClass && t(`train.${dep.trainClass}`), towards].filter(Boolean).join(" · ") || null;
  // Bus timetables are too rough for "late"; trains run to the minute.
  const late =
    live && dep.mode !== "BUS" && dep.estimated
      ? Math.round((Date.parse(dep.estimated) - Date.parse(dep.scheduled)) / 60_000)
      : 0;
  const color = live ? theme.success : theme.onFill;

  return (
    <View style={[styles.row, !first && { borderTopColor: theme.border, borderTopWidth: StyleSheet.hairlineWidth }]}>
      <ModeChip mode={dep.mode} label={longName ? undefined : name} size={40} />
      <View style={styles.main}>
        <ThemedText numberOfLines={2} themeColor={title ? "text" : "textSecondary"}>
          {title ?? t(`leg.${dep.mode}`)}
        </ThemedText>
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
        {live && minutes === 0 ? (
          <ThemedText type="smallBold" style={{ color }}>
            {t("realtime.arriving")}
          </ThemedText>
        ) : minutes > 60 ? (
          <ThemedText type="numDuration" style={[styles.clock, { color: theme.text }]}>
            {formatTime(dep.estimated ?? dep.scheduled, locale)}
          </ThemedText>
        ) : (
          <View style={styles.minutes}>
            <ThemedText type="numDuration" style={[{ color }, !live && styles.quiet]}>
              {minutes}
            </ThemedText>
            <ThemedText type="footnote" style={[styles.bold, { color }]}>
              {t("common.minUnit")}
            </ThemedText>
          </View>
        )}
        {live ? (
          <View style={styles.inline}>
            <LiveDot />
            <ThemedText type="caption" style={[styles.bold, { color: theme.success }]}>
              {t("realtime.live")}
            </ThemedText>
          </View>
        ) : (
          <ThemedText type="caption" themeColor="textTertiary">
            {`${t("realtime.scheduled")} ${formatTime(dep.scheduled, locale)}`}
          </ThemedText>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 64, paddingVertical: 8 },
  main: { flex: 1, gap: 2 },
  inline: { flexDirection: "row", alignItems: "center", gap: 5 },
  bold: { fontWeight: 700 },
  when: { alignItems: "flex-end", gap: 2, minWidth: 64 },
  minutes: { flexDirection: "row", alignItems: "baseline", gap: 3 },
  quiet: { fontWeight: 700 },
  clock: { fontSize: 26, lineHeight: 30 },
});
