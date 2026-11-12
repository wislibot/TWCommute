import { Marker } from "@maplibre/maplibre-react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { LiveDot } from "@/components/badges";
import { DataCredit } from "@/components/data-credit";
import { DepartureRow } from "@/components/departure-row";
import { BackButton, ErrorState } from "@/components/form";
import { Icon, MODE_ICONS } from "@/components/icon";
import { RouteCard } from "@/components/route-card";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { TransitMap } from "@/components/transit-map";
import { GroupHeader, pressed, Tag } from "@/components/ui";
import { Radii } from "@/constants/theme";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useTheme } from "@/hooks/use-theme";
import { DEFAULT_CENTER } from "@/lib/config";
import { departureTime, nextByRoute, routeKey } from "@/lib/departures";
import { formatDistance, formatTime } from "@/lib/format";
import { useDepartures, useLocale, useNow } from "@/lib/hooks";
import { legColor } from "@/lib/modes";
import { useDraft } from "@/lib/store";

/** A stop's departure board: the stop on a strip of map, then its name, facts and the next hour. */
export default function StopScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const dark = useColorScheme() === "dark";
  const locale = useLocale();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const board = useDepartures(id);
  const now = useNow();
  const stop = board.data?.stop;
  const departures = board.data?.departures ?? [];
  const mode = stop?.modes[0];
  // One Live Line card per route and direction, with all its departures on the strip.
  const routes = nextByRoute(departures, now, 8).map((first) =>
    departures
      .filter((d) => routeKey(d) === routeKey(first) && departureTime(d) >= now - 60_000)
      .sort((a, b) => departureTime(a) - departureTime(b)),
  );

  const startHere = () => {
    if (!stop) return;
    useDraft.getState().setPlace("from", { lat: stop.lat, lon: stop.lon, label: stop.name, stopId: stop.id });
    router.push("/plan");
  };

  return (
    <ThemedView type="map" style={styles.flex}>
      <View style={styles.map}>
        {stop && (
          <TransitMap center={[stop.lon, stop.lat]} zoom={16}>
            <Marker lngLat={[stop.lon, stop.lat]}>
              <View
                style={[
                  styles.pin,
                  { backgroundColor: legColor(mode ?? "OTHER", undefined, dark), shadowColor: theme.shadow },
                ]}
              >
                <Icon name={MODE_ICONS[mode ?? "OTHER"]} size={14} color="#FFFFFF" />
              </View>
            </Marker>
          </TransitMap>
        )}
        {!stop && <TransitMap center={DEFAULT_CENTER} />}
        <SafeAreaView edges={["top"]} style={styles.top} pointerEvents="box-none">
          <BackButton />
          {stop && (
            <Pressable
              onPress={startHere}
              accessibilityRole="button"
              style={({ pressed: down }) => [
                styles.startHere,
                { backgroundColor: theme.sheet, shadowColor: theme.shadow },
                down && pressed,
              ]}
            >
              <Icon name="locate" size={16} color={theme.brandOnTint} />
              <ThemedText type="small" style={[styles.bold, { color: theme.brandOnTint }]}>
                {t("stop.startHere")}
              </ThemedText>
            </Pressable>
          )}
        </SafeAreaView>
      </View>

      <View
        style={[styles.sheet, { backgroundColor: theme.sheet, borderColor: theme.cardEdge, shadowColor: theme.shadow }]}
      >
        <View style={[styles.grabber, { backgroundColor: theme.textTertiary }]} />
        {board.isLoading ? (
          <ActivityIndicator style={styles.loading} color={theme.textSecondary} />
        ) : (
          <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 16 }]}>
            {board.isError && !stop ? (
              <ErrorState error={board.error} onRetry={() => board.refetch()} />
            ) : (
              <>
                <ThemedText type="title" lang="zh" accessibilityRole="header">
                  {stop?.name ?? t("stop.departures")}
                </ThemedText>
                {stop?.nameEn && (
                  <ThemedText type="small" themeColor="textSecondary">
                    {stop.nameEn}
                  </ThemedText>
                )}
                <View style={styles.tags}>
                  {mode && (mode === "BUS" || mode === "COACH") && (
                    <View style={[styles.modeTag, { backgroundColor: theme.liveTint }]}>
                      <Icon name={MODE_ICONS[mode]} size={13} color={theme.liveOnTint} />
                      <ThemedText type="caption" style={[styles.bold, { color: theme.liveOnTint }]}>
                        {t(`leg.${mode}`)}
                      </ThemedText>
                    </View>
                  )}
                  {mode && mode !== "BUS" && mode !== "COACH" && (
                    <Tag icon={MODE_ICONS[mode]} label={t(`leg.${mode}`)} />
                  )}
                  {stop?.code && <Tag label={t("stop.code", { code: stop.code })} />}
                  {stop?.distanceMeters !== undefined && <Tag label={formatDistance(stop.distanceMeters)} />}
                </View>
                {routes.map((deps) => (
                  <RouteCard key={deps[0] ? routeKey(deps[0]) : ""} deps={deps} now={now} />
                ))}
                <View style={styles.boardHeader}>
                  <GroupHeader
                    title={t("stop.nextHour")}
                    trailing={
                      board.dataUpdatedAt > 0 ? (
                        <View style={styles.inline}>
                          <LiveDot size={6} />
                          <ThemedText type="caption" themeColor="textSecondary" style={styles.semibold}>
                            {t("stop.updated", {
                              time: formatTime(new Date(board.dataUpdatedAt).toISOString(), locale),
                            })}
                          </ThemedText>
                        </View>
                      ) : undefined
                    }
                  />
                </View>
                <View>
                  {departures.map((d, i) => (
                    <DepartureRow key={`${d.routeId}-${d.headsign}-${d.scheduled}`} dep={d} now={now} first={i === 0} />
                  ))}
                  {departures.length === 0 && (
                    <ThemedText type="small" themeColor="textSecondary" style={styles.empty}>
                      {t("stop.noDepartures")}
                    </ThemedText>
                  )}
                </View>
              </>
            )}
            <DataCredit />
          </ScrollView>
        )}
      </View>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bold: { fontWeight: 700 },
  semibold: { fontWeight: 600 },
  inline: { flexDirection: "row", alignItems: "center", gap: 6 },
  map: { height: "26%" },
  top: {
    position: "absolute",
    top: 0,
    left: 16,
    right: 16,
    paddingTop: 8,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  startHere: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 44,
    borderRadius: 22,
    paddingLeft: 11,
    paddingRight: 14,
    shadowOpacity: 0.12,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  pin: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 3,
    borderColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    shadowOpacity: 0.25,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 4,
  },
  sheet: {
    flex: 1,
    marginTop: -Radii.sheet,
    borderTopLeftRadius: Radii.sheet,
    borderTopRightRadius: Radii.sheet,
    borderTopWidth: StyleSheet.hairlineWidth,
    shadowOpacity: 0.1,
    shadowRadius: 32,
    shadowOffset: { width: 0, height: -10 },
    elevation: 16,
  },
  grabber: { alignSelf: "center", width: 36, height: 5, borderRadius: 3, marginTop: 8, opacity: 0.35 },
  loading: { marginTop: 32 },
  content: { paddingHorizontal: 16, paddingTop: 10, gap: 12 },
  tags: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
  modeTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    minHeight: 30,
    borderRadius: Radii.badge,
    paddingLeft: 7,
    paddingRight: 9,
  },
  boardHeader: { paddingTop: 4 },
  empty: { paddingVertical: 14 },
});
