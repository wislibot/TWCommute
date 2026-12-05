import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, View } from "react-native";
import { TpassBadge } from "@/components/badges";
import { Icon } from "@/components/icon";
import { DurationText, LegSequence, Warnings } from "@/components/itinerary-card";
import { ThemedText } from "@/components/themed-text";
import { pressed } from "@/components/ui";
import { Radii } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { formatTime } from "@/lib/format";
import { useLocale } from "@/lib/hooks";
import type { RouteRow } from "@/lib/usual";

/** What a route is best at, or that it is the rider's usual way: the reason it sits where it does. */
function RouteTagLabel({ row }: { row: RouteRow }) {
  const { t } = useTranslation();
  const theme = useTheme();
  if (!row.tag) return null;
  const usual = row.tag === "usual";
  const fg = usual ? theme.brandOnTint : theme.liveOnTint;
  return (
    <View style={[styles.tag, { backgroundColor: usual ? theme.brandTint : theme.liveTint }]}>
      {usual && <Icon name="pinned" size={14} color={fg} />}
      <ThemedText
        type="caption"
        style={[styles.bold, { color: fg }]}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.8}
      >
        {row.tag === "sooner" ? t("usual.sooner", { count: row.minutes ?? 0 }) : t(`routes.${row.tag}`)}
      </ThemedText>
    </View>
  );
}

/**
 * One route on the routes screen: why it is here, how long it takes, when it leaves and arrives, and
 * its rides in order. The lead one is outlined in ink and carries what is passed as children (Start).
 */
export function RouteOption({
  row,
  lead,
  onPress,
  children,
}: {
  row: RouteRow;
  lead?: boolean;
  onPress: () => void;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const locale = useLocale();
  const { itinerary } = row;
  // A walk has no timetable to be "scheduled" by: only a trip with a ride says so.
  const live = itinerary.legs.every((l) => l.mode === "WALK") || itinerary.legs.some((l) => l.realtime === "live");
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed: down }) => [
        styles.card,
        { backgroundColor: theme.surface, borderColor: lead ? theme.tint : theme.cardEdge },
        down && pressed,
      ]}
    >
      <View style={styles.top}>
        <View style={styles.main}>
          <RouteTagLabel row={row} />
          <ThemedText type={lead ? "headline" : "smallBold"} style={styles.times}>
            {formatTime(itinerary.start, locale)} – {formatTime(itinerary.end, locale)}
            {!live && (
              <ThemedText type="footnote" themeColor="textSecondary">
                {" · "}
                {t("realtime.scheduled")}
              </ThemedText>
            )}
          </ThemedText>
        </View>
        {/* The minutes between the two clock times beside it, so the card never disagrees with itself. */}
        <DurationText
          seconds={
            (Math.floor(Date.parse(itinerary.end) / 60_000) - Math.floor(Date.parse(itinerary.start) / 60_000)) * 60
          }
        />
      </View>
      <LegSequence itinerary={itinerary} />
      <Warnings itinerary={itinerary} />
      {itinerary.tpass && <TpassBadge tpass={itinerary.tpass} />}
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bold: { fontWeight: 700 },
  card: { borderRadius: Radii.button, borderWidth: 1.5, paddingHorizontal: 16, paddingVertical: 14, gap: 10 },
  top: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  main: { flex: 1, gap: 8 },
  times: { fontVariant: ["tabular-nums"] },
  tag: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    minHeight: 24,
    borderRadius: Radii.tag,
    paddingHorizontal: 8,
  },
});
