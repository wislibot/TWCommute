import type { Itinerary } from "@twc/contracts";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, FlatList, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BikeOutageNotice } from "@/components/bike-outage";
import { DataCredit } from "@/components/data-credit";
import { BackButton, ErrorState } from "@/components/form";
import { HeroCard, ItineraryCard } from "@/components/itinerary-card";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { Chip, IconButton, Notice } from "@/components/ui";
import { useTheme } from "@/hooks/use-theme";
import { formatTime } from "@/lib/format";
import { bboxAround, bikesOutOfService } from "@/lib/geo";
import { useBikes, useLocale, useNow, usePlan } from "@/lib/hooks";
import { useDraft } from "@/lib/store";

/** When an option's first ride leaves; options already gone cannot be the hero. */
function boardsAt(it: Itinerary): number {
  const ride = it.legs.find((l) => l.mode !== "WALK");
  return Date.parse(ride ? (ride.start.estimated ?? ride.start.scheduled) : it.start);
}

/** The first operator warning across the options, as one sentence naming the route. */
function serviceNotice(itineraries: readonly Itinerary[]) {
  for (const it of itineraries)
    for (const leg of it.legs)
      if (leg.serviceAlert) return { alert: leg.serviceAlert, route: leg.route?.shortName ?? "" };
  return null;
}

/**
 * Route options: the trip (with swap), when and whether to use YouBike, operator warnings, then the
 * best option you can still catch as a hero card and the rest as compact cards.
 */
export default function ResultsScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const locale = useLocale();
  const insets = useSafeAreaInsets();
  const now = useNow();
  const request = useDraft((s) => s.submitted);
  const { submit, setPlace, setBikeShare } = useDraft();
  const plan = usePlan(request);
  // Without this, YouBike options just vanish while the stations at the start are shut (e.g. a typhoon).
  const bikes = useBikes(request && request.bikeShare !== false ? bboxAround(request.from) : null);
  const outage = bikes.data !== undefined && bikesOutOfService(bikes.data.stations);
  const itineraries = plan.data?.itineraries ?? [];
  const heroIndex = Math.max(
    0,
    itineraries.findIndex((it) => boardsAt(it) >= now - 60_000),
  );
  const hero = itineraries[heroIndex];
  const rest = itineraries.filter((_, i) => i !== heroIndex);
  const notice = serviceNotice(itineraries);
  const bikeShare = request?.bikeShare !== false;

  const swap = () => {
    if (!request) return;
    setPlace("from", request.to);
    setPlace("to", request.from);
    submit({ ...request, from: request.to, to: request.from });
  };
  const toggleBike = () => {
    if (!request) return;
    setBikeShare(!bikeShare);
    submit({ ...request, bikeShare: !bikeShare });
  };
  const open = (it: Itinerary) =>
    router.push({ pathname: "/itinerary/[index]", params: { index: String(itineraries.indexOf(it)) } });

  const header = (
    <View style={styles.header}>
      <View style={styles.chips}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          <Chip
            icon="clock"
            label={
              request?.time
                ? `${t(request.arriveBy ? "plan.arriveBy" : "plan.departAt")} ${formatTime(request.time, locale)}`
                : t("results.leaveNow")
            }
            onPress={() => router.back()}
          />
          <Chip icon="bike" label={t("home.bikeTransit")} on={bikeShare} onPress={toggleBike} />
        </ScrollView>
      </View>
      {notice && (
        <Notice
          tone={notice.alert === "not_operating_today" ? "stopped" : "caution"}
          text={t(notice.alert === "not_operating_today" ? "alert.routeNotOperating" : "alert.routeNoLive", {
            route: notice.route,
          })}
        />
      )}
      {outage && <BikeOutageNotice />}
      {hero && <HeroCard itinerary={hero} now={now} onPress={() => open(hero)} />}
    </View>
  );

  return (
    <ThemedView style={styles.flex}>
      <View style={[styles.top, { paddingTop: insets.top + 8 }]}>
        <BackButton />
        <View
          style={[
            styles.trip,
            { backgroundColor: theme.surface, borderColor: theme.cardEdge, shadowColor: theme.shadow },
          ]}
        >
          <View style={styles.rail} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <View style={[styles.ring, { borderColor: theme.tint }]} />
            <View style={[styles.line, { backgroundColor: theme.border }]} />
            <View style={[styles.dot, { backgroundColor: theme.tint }]} />
          </View>
          <View style={styles.places}>
            <ThemedText type="default" lang="zh" style={styles.bold} numberOfLines={1}>
              {request?.from.label ?? t("common.currentLocation")}
            </ThemedText>
            <ThemedText type="default" lang="zh" style={styles.bold} numberOfLines={1}>
              {request?.to.label ?? ""}
            </ThemedText>
          </View>
          <IconButton icon="swap" onPress={swap} accessibilityLabel={t("plan.swap")} />
        </View>
      </View>

      {plan.isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator color={theme.textSecondary} />
        </View>
      ) : plan.isError ? (
        <View style={styles.padded}>
          <ErrorState error={plan.error} onRetry={() => plan.refetch()} />
        </View>
      ) : (
        <FlatList
          data={rest}
          keyExtractor={(it) => it.id}
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 16 }]}
          ListHeaderComponent={header}
          ListEmptyComponent={
            hero ? null : (
              <ThemedText themeColor="textSecondary" style={styles.centerText}>
                {t("results.noRoutes")}
              </ThemedText>
            )
          }
          ListFooterComponent={<DataCredit />}
          renderItem={({ item }) => <ItineraryCard itinerary={item} onPress={() => open(item)} />}
        />
      )}
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bold: { fontWeight: 700 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  centerText: { textAlign: "center", padding: 24 },
  padded: { padding: 16 },
  top: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingBottom: 4 },
  trip: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 10,
    paddingLeft: 14,
    paddingRight: 10,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    shadowOpacity: 0.1,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  rail: { alignItems: "center", gap: 4 },
  ring: { width: 10, height: 10, borderRadius: 5, borderWidth: 2.5 },
  line: { width: 2, height: 22 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  places: { flex: 1, gap: 8 },
  list: { paddingHorizontal: 16, paddingTop: 8, gap: 10 },
  header: { gap: 12 },
  chips: { marginHorizontal: -16 },
  chipRow: { gap: 8, paddingHorizontal: 16 },
});
