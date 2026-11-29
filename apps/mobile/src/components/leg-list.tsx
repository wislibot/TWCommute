import type { Itinerary, Leg, LegTime } from "@twc/contracts";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { Icon } from "@/components/icon";
import { ThemedText } from "@/components/themed-text";
import { Tag } from "@/components/ui";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useTheme } from "@/hooks/use-theme";
import { durationMinutes, formatDistance, formatTime, minutesBetween, minutesUntil, routeName } from "@/lib/format";
import { useLocale } from "@/lib/hooks";
import { legKey } from "@/lib/keys";
import { legColor } from "@/lib/modes";
import { DockRiskBadge, ModeChip, RealtimeBadge, ServiceAlertBadge } from "./badges";

/** How a stretch of the rail is drawn: dots while walking, solid while riding, soft during a stay. */
type Segment = { kind: "dots" | "solid" | "soft"; color: string } | null;

/** A walk of a few meters is a transfer inside one station: not worth a step. */
const shown = (l: Leg) => l.mode !== "WALK" || l.distanceMeters >= 20;

function Rail({ segment, grow = true }: { segment: Segment; grow?: boolean }) {
  if (!segment) return <View style={grow ? styles.flex : styles.stub} />;
  const size = grow ? styles.flex : styles.stub;
  if (segment.kind === "dots")
    return (
      // The dots fill whatever height the row has; absolute, so they never set that height.
      <View style={[size, styles.dotsBox]}>
        <View style={styles.dots}>
          {Array.from({ length: 40 }, (_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: identical dots, by position.
            <View key={i} style={[styles.dot, { backgroundColor: segment.color }]} />
          ))}
        </View>
      </View>
    );
  return (
    <View style={[size, segment.kind === "solid" ? styles.solid : styles.soft, { backgroundColor: segment.color }]} />
  );
}

function Time({ time, strong }: { time?: LegTime; strong?: boolean }) {
  const locale = useLocale();
  const theme = useTheme();
  if (!time) return <View style={styles.timeCol} />;
  const late = time.estimated && time.estimated !== time.scheduled;
  return (
    <View style={styles.timeCol}>
      <ThemedText type="footnote" style={[styles.time, strong && styles.heavy, late ? { color: theme.warning } : null]}>
        {formatTime(time.estimated ?? time.scheduled, locale)}
      </ThemedText>
      {late && (
        <ThemedText type="caption" themeColor="textSecondary" style={styles.strike}>
          {formatTime(time.scheduled, locale)}
        </ThemedText>
      )}
    </View>
  );
}

/** A place on the timeline: start, boarding, getting off or arriving. */
function Node({
  time,
  title,
  marker,
  color,
  above,
  below,
  getOff,
}: {
  time?: LegTime;
  title: string;
  marker: "start" | "stop" | "arrive";
  color: string;
  above: Segment;
  below: Segment;
  getOff?: boolean;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  return (
    <View style={styles.row}>
      <Time time={time} strong={marker === "arrive"} />
      <View style={styles.railCol}>
        <Rail segment={above} grow={false} />
        {marker === "arrive" ? (
          <View style={[styles.arrive, { backgroundColor: theme.tint }]}>
            <Icon name="flag" size={12} color="#FFFFFF" />
          </View>
        ) : (
          <View
            style={[
              marker === "start" ? styles.startNode : styles.stopNode,
              { borderColor: color, backgroundColor: theme.stopNode },
            ]}
          />
        )}
        <Rail segment={below} />
      </View>
      <View style={[styles.body, styles.nodeBody]}>
        <View style={styles.inline}>
          <ThemedText type="default" lang="zh" style={[styles.flexShrink, styles.bold]}>
            {title}
          </ThemedText>
          {getOff && (
            <View style={[styles.getOff, { backgroundColor: theme.brandTint }]}>
              <ThemedText type="caption" style={[styles.bold, { color: theme.brandOnTint }]}>
                {t("leg.getOff")}
              </ThemedText>
            </View>
          )}
        </View>
      </View>
    </View>
  );
}

/** Between two nodes: a walk, or the ride with its chip, live arrival and warnings. */
function Stretch({ leg, segment }: { leg: Leg; segment: Segment }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const locale = useLocale();
  const headsign = (locale !== "zh-TW" && leg.headsignEn) || leg.headsign;
  const transit = leg.mode !== "WALK" && leg.mode !== "BICYCLE";
  const minutes = durationMinutes(leg.durationSeconds);
  return (
    <View style={styles.row}>
      <View style={styles.timeCol} />
      <View style={styles.railCol}>
        <Rail segment={segment} />
      </View>
      {leg.mode === "WALK" ? (
        <View style={[styles.body, styles.walk]}>
          <Icon name="walk" size={16} color={theme.textSecondary} />
          <ThemedText type="footnote" themeColor="textSecondary" style={styles.semibold}>
            {`${t("leg.WALK")} ${t("common.minutes", { count: minutes })} · ${formatDistance(leg.distanceMeters)}`}
          </ThemedText>
        </View>
      ) : (
        <View style={[styles.body, styles.ride]}>
          <View style={styles.inline}>
            <ModeChip
              mode={leg.mode}
              id={leg.route?.id}
              label={routeName(leg.route?.shortName, leg.route?.shortNameEn, locale)}
              color={leg.route?.color}
              size={36}
            />
            {(headsign || leg.route?.trainClass) && (
              <ThemedText type="small" style={[styles.flexShrink, styles.semibold]} numberOfLines={2}>
                {[
                  leg.route?.trainClass && t(`train.${leg.route.trainClass}`),
                  headsign && t("leg.towards", { headsign }),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </ThemedText>
            )}
          </View>
          {leg.rentedBike && leg.from.bikeStation && (
            <ThemedText type="small">{t("leg.pickUpBike", { station: leg.from.bikeStation.name })}</ThemedText>
          )}
          <View style={styles.pills}>
            {transit &&
              (leg.live && leg.live.etaSeconds !== null ? (
                <RealtimeBadge
                  realtime="live"
                  text={`${
                    leg.live.etaSeconds < 60
                      ? t("realtime.arriving")
                      : t("realtime.arrivesIn", { minutes: minutesUntil(leg.live.etaSeconds) })
                  }${leg.live.isLastBus ? ` · ${t("realtime.lastBus")}` : ""}`}
                />
              ) : (
                <RealtimeBadge realtime={leg.realtime} />
              ))}
            <Tag label={t("leg.rideFor", { minutes })} />
            {leg.serviceAlert && <ServiceAlertBadge />}
            {leg.dockRisk && <DockRiskBadge risk={leg.dockRisk} />}
          </View>
          {leg.serviceAlert && (
            <ThemedText type="footnote" style={{ color: theme.cautionBody }}>
              {t(`alert.${leg.serviceAlert}`)}
            </ThemedText>
          )}
          {leg.dockRisk?.reasons.map((r) => (
            <ThemedText key={r} type="footnote" style={{ color: theme.cautionBody }}>
              {t(`risk.${r}`)}
            </ThemedText>
          ))}
          {leg.dockRisk?.backup && (
            <ThemedText type="footnote" style={styles.semibold}>
              {t("risk.backup", { station: leg.dockRisk.backup.name })}
            </ThemedText>
          )}
          {leg.rentedBike && leg.to.bikeStation && (
            <ThemedText type="small">{t("leg.returnBike", { station: leg.to.bikeStation.name })}</ThemedText>
          )}
        </View>
      )}
    </View>
  );
}

function Stay({ place, minutes, segment }: { place: string; minutes: number; segment: Segment }) {
  const { t } = useTranslation();
  const theme = useTheme();
  return (
    <View style={styles.row}>
      <View style={styles.timeCol} />
      <View style={styles.railCol}>
        <Rail segment={segment} />
      </View>
      <View style={[styles.body, styles.walk]}>
        <View style={[styles.stay, { backgroundColor: theme.brandTint }]}>
          <Icon name="clock" size={16} color={theme.brandOnTint} />
          <ThemedText type="small" lang="zh" style={[styles.flexShrink, styles.bold, { color: theme.brandOnTint }]}>
            {t("leg.stayAt", { place, minutes })}
          </ThemedText>
        </View>
      </View>
    </View>
  );
}

/**
 * The route step by step, as a timeline: times in a fixed column so they align down the trip, the
 * rail carrying the mode (dotted brand for walking, solid route colour for rides, soft brand for a
 * stay), and a node at each place.
 */
export function LegList({ itinerary }: { itinerary: Itinerary }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const dark = useColorScheme() === "dark";
  const legs = itinerary.legs.filter(shown);
  const segmentOf = (leg: Leg | undefined): Segment =>
    !leg
      ? null
      : leg.mode === "WALK"
        ? { kind: "dots", color: theme.tint }
        : { kind: "solid", color: legColor(leg.mode, leg.route?.color, dark) };
  const last = legs.at(-1);

  return (
    <View style={styles.list}>
      {legs.map((leg, i) => {
        const prev = legs[i - 1];
        const next = legs[i + 1];
        const ride = leg.mode !== "WALK";
        const color = ride ? legColor(leg.mode, leg.route?.color, dark) : theme.tint;
        // Live times when known, so the stay matches the times shown on the rows.
        const stay =
          leg.to.viaIndex !== undefined && next
            ? minutesBetween(leg.end.estimated ?? leg.end.scheduled, next.start.estimated ?? next.start.scheduled)
            : 0;
        return (
          <View key={legKey(leg)}>
            {(i === 0 || ride) && (
              <Node
                time={leg.start}
                title={leg.rentedBike && leg.from.bikeStation ? leg.from.bikeStation.name : leg.from.name}
                marker={i === 0 ? "start" : "stop"}
                color={color}
                above={segmentOf(prev)}
                below={segmentOf(leg)}
              />
            )}
            <Stretch leg={leg} segment={segmentOf(leg)} />
            {ride && next && (
              <Node
                time={leg.end}
                title={leg.to.name}
                marker="stop"
                color={color}
                above={segmentOf(leg)}
                below={stay > 0 ? { kind: "soft", color: theme.brandTint } : segmentOf(next)}
                // A bike is returned, as its own step just above says, not got off.
                getOff={next.mode === "WALK" && leg.mode !== "BICYCLE"}
              />
            )}
            {stay > 0 && <Stay place={leg.to.name} minutes={stay} segment={{ kind: "soft", color: theme.brandTint }} />}
          </View>
        );
      })}
      {last && (
        <Node
          time={last.end}
          title={t("leg.arriveAt", { place: last.to.name })}
          marker="arrive"
          color={theme.tint}
          above={segmentOf(last)}
          below={null}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  flexShrink: { flexShrink: 1 },
  bold: { fontWeight: 700 },
  heavy: { fontWeight: 800 },
  semibold: { fontWeight: 600 },
  list: { paddingVertical: 4 },
  row: { flexDirection: "row", gap: 10 },
  timeCol: { width: 42, alignItems: "flex-end", paddingTop: 12 },
  time: { fontWeight: 700, fontVariant: ["tabular-nums"] },
  strike: { textDecorationLine: "line-through" },
  railCol: { width: 22, alignItems: "center" },
  stub: { height: 12 },
  dotsBox: { width: 3, overflow: "hidden" },
  dots: { position: "absolute", top: 2, left: 0, right: 0, alignItems: "center", gap: 5 },
  dot: { width: 3, height: 3, borderRadius: 1.5 },
  solid: { width: 5 },
  soft: { width: 6, borderRadius: 3 },
  startNode: { width: 14, height: 14, borderRadius: 7, borderWidth: 3.5 },
  stopNode: { width: 16, height: 16, borderRadius: 8, borderWidth: 4 },
  arrive: { width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  body: { flex: 1, minWidth: 0 },
  nodeBody: { paddingTop: 6, paddingBottom: 10 },
  inline: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 },
  walk: { flexDirection: "row", alignItems: "center", gap: 5, minHeight: 36, paddingVertical: 6 },
  ride: { gap: 8, paddingTop: 4, paddingBottom: 14 },
  pills: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
  getOff: { borderRadius: 6, paddingHorizontal: 7, paddingVertical: 1 },
  stay: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
});
