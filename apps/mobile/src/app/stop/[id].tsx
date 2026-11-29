import { type CameraRef, GeoJSONSource, Marker, type PressEventWithFeatures } from "@maplibre/maplibre-react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  type NativeSyntheticEvent,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { LiveDot } from "@/components/badges";
import { DataCredit } from "@/components/data-credit";
import { DepartureRow } from "@/components/departure-row";
import { BackButton, ErrorState, PrimaryButton } from "@/components/form";
import { Icon, modeIcon } from "@/components/icon";
import { RouteCard } from "@/components/route-card";
import { BottomSheet, SheetScrollView } from "@/components/sheet";
import { badgeKind, MapGlyphs, StopBadgeLayers } from "@/components/stop-badges";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { TransitMap } from "@/components/transit-map";
import { GroupHeader, pressed, Tag } from "@/components/ui";
import { VehicleCard, VehicleLayer } from "@/components/vehicle-layer";
import { useFrameWalk, useWalkPreview, WalkPreviewLayers } from "@/components/walk-preview";
import { Radii } from "@/constants/theme";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useTheme } from "@/hooks/use-theme";
import { ApiError } from "@/lib/api";
import { DEFAULT_CENTER } from "@/lib/config";
import { departureTime, nextByRoute, routeKey } from "@/lib/departures";
import { formatDistance, formatTime } from "@/lib/format";
import { distanceMeters } from "@/lib/geo";
import { useBoards, useDepartures, useLocale, useNearbyStops, useNow, useVehicles } from "@/lib/hooks";
import { legColor, rideKind } from "@/lib/modes";
import { useDraft } from "@/lib/store";

/** The sheet's resting heights, as parts of the screen; it opens at the middle one, and at the top leaves the back button showing. */
const SHEET_STOPS = [0.24, 0.52, 0.86];

/**
 * A stop's departure board: the stop on the map with the walk from where you are, under a sheet
 * that drags like the map's, holding its name, facts and the next hour.
 */
export default function StopScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const dark = useColorScheme() === "dark";
  const locale = useLocale();
  const insets = useSafeAreaInsets();
  const { height: screen } = useWindowDimensions();
  const { id, ids } = useLocalSearchParams<{ id: string; ids?: string }>();
  const board = useDepartures(id);
  const now = useNow();
  const stop = board.data?.stop;
  // Other stops around this one (the far side of the road, the next platform), to hop to.
  const nearby = useNearbyStops(stop ?? null);
  // TDX lists one pole once per route and operator (東門市場 is 15 records, some with no departures
  // of their own), so the board is every record of this place: same name, within 100 m.
  const place = useMemo(() => {
    const same = (nearby.data?.stops ?? []).filter(
      (s) => stop && s.name === stop.name && distanceMeters(stop, s) <= 100,
    );
    return [...new Set([id, ...(ids?.split(",") ?? []), ...same.map((s) => s.id)])];
  }, [id, ids, stop, nearby.data]);
  const boards = useBoards(place);
  const departures = useMemo(() => {
    const seen = new Set<string>();
    return boards
      .flatMap((b) => b.data?.departures ?? [])
      .filter((d) => {
        const key = `${d.routeId}|${d.headsign}|${d.scheduled}`;
        return !seen.has(key) && !!seen.add(key);
      });
  }, [boards]);
  const mode = stop?.modes[0];
  // One Live Line card per route and direction, with all its departures on the strip.
  const routes = nextByRoute(departures, now, 8).map((first) =>
    departures
      .filter((d) => routeKey(d) === routeKey(first) && departureTime(d) >= now - 60_000)
      .sort((a, b) => departureTime(a) - departureTime(b)),
  );

  // The buses and trains of this stop's lines within a few km, coming (or just gone).
  const lines = useMemo(() => new Set(departures.map((d) => d.routeId)), [departures]);
  const around = useMemo(
    () =>
      stop
        ? { minLat: stop.lat - 0.04, minLon: stop.lon - 0.04, maxLat: stop.lat + 0.04, maxLon: stop.lon + 0.04 }
        : null,
    [stop],
  );
  const live = useVehicles(lines.size > 0 ? around : null);
  const coming = useMemo(() => live.vehicles.filter((v) => lines.has(v.routeId)), [live.vehicles, lines]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = coming.find((v) => v.id === selectedId);

  const walk = useWalkPreview(stop ?? null);
  const walkMeters = walk.meters ?? stop?.distanceMeters;
  const guide = () =>
    stop && router.push({ pathname: "/walk", params: { lat: stop.lat, lon: stop.lon, name: stop.name } });
  const others = (nearby.data?.stops ?? []).filter((s) => s.id !== stop?.id && s.name !== stop?.name);

  // Frame the stop, and the walk once a GPS fix arrives, in the map left above the sheet.
  const camera = useRef<CameraRef>(null);
  const [mapReady, setMapReady] = useState(false);
  useFrameWalk(camera, mapReady, stop ?? null, walk, {
    top: insets.top + 72,
    bottom: Math.round((SHEET_STOPS[1] ?? 0.5) * screen) + 32,
    left: 96,
    right: 96,
  });

  // A route's own screen, opened at this stop.
  const openRoute = (routeId: string) => router.push({ pathname: "/route/[id]", params: { id: routeId, stop: id } });

  const startHere = () => {
    if (!stop) return;
    useDraft.getState().setPlace("from", { lat: stop.lat, lon: stop.lon, label: stop.name, stopId: stop.id });
    router.push("/plan");
  };
  const openOther = (e: NativeSyntheticEvent<PressEventWithFeatures>) => {
    const other = e.nativeEvent.features[0]?.id;
    if (typeof other === "string") router.push({ pathname: "/stop/[id]", params: { id: other } });
  };

  return (
    <ThemedView type="map" style={styles.flex}>
      <TransitMap
        center={stop ? [stop.lon, stop.lat] : DEFAULT_CENTER}
        zoom={16}
        cameraRef={camera}
        showUser
        onReady={() => setMapReady(true)}
      >
        <MapGlyphs />
        {others.length > 0 && (
          <GeoJSONSource
            id="others"
            data={{
              type: "FeatureCollection",
              features: others.map((s) => ({
                type: "Feature",
                id: s.id,
                properties: {
                  color: legColor(s.modes[0] ?? "OTHER", undefined, dark),
                  kind: badgeKind(s.modes, [s.id]),
                },
                geometry: { type: "Point", coordinates: [s.lon, s.lat] },
              })),
            }}
            onPress={openOther}
          >
            <StopBadgeLayers id="others" radius={9} />
          </GeoJSONSource>
        )}
        <WalkPreviewLayers walk={walk} />
        <VehicleLayer vehicles={coming} selected={selectedId} onPress={(v) => setSelectedId(v.id)} />
        {stop && (
          <Marker lngLat={[stop.lon, stop.lat]}>
            <View
              style={[
                styles.pin,
                { backgroundColor: legColor(mode ?? "OTHER", undefined, dark), shadowColor: theme.shadow },
              ]}
            >
              <Icon name={modeIcon(mode ?? "OTHER", id)} size={14} color="#FFFFFF" />
            </View>
          </Marker>
        )}
      </TransitMap>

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
      {selected && (
        <SafeAreaView edges={["top"]} style={styles.vehicle} pointerEvents="box-none">
          <VehicleCard
            vehicle={selected}
            onClose={() => setSelectedId(null)}
            onRoute={() => openRoute(selected.routeId)}
          />
        </SafeAreaView>
      )}

      <BottomSheet
        stops={SHEET_STOPS}
        header={
          <View style={styles.head}>
            <ThemedText type="title" lang="zh" accessibilityRole="header" numberOfLines={2}>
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
                  <Icon name={modeIcon(mode, id)} size={13} color={theme.liveOnTint} />
                  <ThemedText type="caption" style={[styles.bold, { color: theme.liveOnTint }]}>
                    {t(`leg.${mode}`)}
                  </ThemedText>
                </View>
              )}
              {mode && mode !== "BUS" && mode !== "COACH" && (
                <Tag
                  icon={modeIcon(mode, id)}
                  label={mode === "RAIL" ? t(`home.${rideKind(mode, id)}`) : t(`leg.${mode}`)}
                />
              )}
              {stop?.code && <Tag label={t("stop.code", { code: stop.code })} />}
              {walkMeters !== undefined && (
                <Tag
                  icon={walk.shown ? "walk" : undefined}
                  label={
                    walk.shown && walk.minutes !== undefined
                      ? t("stop.away", { distance: formatDistance(walkMeters), minutes: walk.minutes })
                      : formatDistance(walkMeters)
                  }
                />
              )}
            </View>
            {stop && walk.guidable && (
              <PrimaryButton title={t("walk.go")} icon="walk" kind="tint" large={false} onPress={guide} />
            )}
          </View>
        }
      >
        {board.isLoading ? (
          <ActivityIndicator style={styles.loading} color={theme.textSecondary} />
        ) : (
          <SheetScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 16 }]}>
            {board.isError && !stop ? (
              // The server answered, and has no such stop: not a connection to retry.
              board.error instanceof ApiError && board.error.status === 404 ? (
                <ThemedText themeColor="textSecondary">{t("stop.notFound")}</ThemedText>
              ) : (
                <ErrorState error={board.error} onRetry={() => board.refetch()} />
              )
            ) : (
              <>
                {routes.map((deps) => (
                  <RouteCard
                    key={deps[0] ? routeKey(deps[0]) : ""}
                    deps={deps}
                    now={now}
                    onPress={deps[0] ? () => openRoute(deps[0]?.routeId ?? "") : undefined}
                  />
                ))}
                <View style={styles.boardHeader}>
                  <GroupHeader
                    title={t("stop.nextHour")}
                    trailing={
                      board.dataUpdatedAt > 0 ? (
                        <View style={styles.inline}>
                          <LiveDot size={6} beat={board.dataUpdatedAt} />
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
                    <DepartureRow
                      key={`${d.routeId}-${d.headsign}-${d.scheduled}`}
                      dep={d}
                      now={now}
                      first={i === 0}
                      onPress={() => openRoute(d.routeId)}
                    />
                  ))}
                  {departures.length === 0 && (
                    <ThemedText type="small" themeColor="textSecondary" style={styles.empty}>
                      {nearby.isLoading || boards.some((b) => b.isLoading)
                        ? t("common.loading")
                        : t("stop.noDepartures")}
                    </ThemedText>
                  )}
                </View>
              </>
            )}
            <DataCredit />
          </SheetScrollView>
        )}
      </BottomSheet>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bold: { fontWeight: 700 },
  semibold: { fontWeight: 600 },
  inline: { flexDirection: "row", alignItems: "center", gap: 6 },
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
  vehicle: { position: "absolute", top: 60, left: 16, right: 16 },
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
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 2.5,
    borderColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    shadowOpacity: 0.25,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 4,
  },
  head: { gap: 6 },
  loading: { marginTop: 32 },
  content: { paddingHorizontal: 16, paddingTop: 4, gap: 12 },
  tags: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, paddingTop: 2 },
  modeTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    minHeight: 30,
    borderRadius: Radii.badge,
    paddingLeft: 7,
    paddingRight: 9,
  },
  boardHeader: { paddingTop: 4 },
  empty: { paddingVertical: 14 },
});
