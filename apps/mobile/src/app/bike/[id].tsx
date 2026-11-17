import type { CameraRef } from "@maplibre/maplibre-react-native";
import { Marker } from "@maplibre/maplibre-react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { DataCredit } from "@/components/data-credit";
import { BackButton, PrimaryButton } from "@/components/form";
import { Icon } from "@/components/icon";
import { BikeCard, stationName } from "@/components/nearby";
import { BottomSheet, SheetScrollView } from "@/components/sheet";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { TransitMap } from "@/components/transit-map";
import { pressed, Tag } from "@/components/ui";
import { useFrameWalk, useWalkPreview, WalkPreviewLayers } from "@/components/walk-preview";
import { useTheme } from "@/hooks/use-theme";
import { formatDistance } from "@/lib/format";
import { bboxAround } from "@/lib/geo";
import { useBikes, useLocale } from "@/lib/hooks";
import { useDraft } from "@/lib/store";

const SHEET_STOPS = [0.24, 0.52, 0.86];

/**
 * A YouBike station: the dock on the map with the walk to it from where you are, under a sheet
 * with its live bikes and free docks, and the same "Walk there" as a stop.
 */
export default function BikeScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const locale = useLocale();
  const insets = useSafeAreaInsets();
  const { height: screen } = useWindowDimensions();
  const params = useLocalSearchParams<{ id: string; lat: string; lon: string }>();
  // Where the dock is comes with the link, so the map and the walk start at once; the live counts
  // come from the stations around it, refreshed every minute.
  const at = useMemo(() => ({ lat: Number(params.lat), lon: Number(params.lon) }), [params.lat, params.lon]);
  const bikes = useBikes(Number.isFinite(at.lat) ? bboxAround(at, 0.003) : null);
  const station = bikes.data?.stations.find((s) => s.id === params.id);
  const name = station ? stationName(station, locale) : undefined;
  const title = name ? (name.secondary && locale !== "zh-TW" ? name.secondary : name.primary) : t("leg.BICYCLE");
  const subtitle = name && (name.secondary && locale !== "zh-TW" ? name.primary : name.secondary);

  const walk = useWalkPreview(at);
  const camera = useRef<CameraRef>(null);
  const [mapReady, setMapReady] = useState(false);
  useFrameWalk(camera, mapReady, at, walk, {
    top: insets.top + 72,
    bottom: Math.round((SHEET_STOPS[1] ?? 0.5) * screen) + 32,
    left: 96,
    right: 96,
  });

  const guide = () => router.push({ pathname: "/walk", params: { lat: at.lat, lon: at.lon, name: title } });
  const startHere = () => {
    useDraft.getState().setPlace("from", { lat: at.lat, lon: at.lon, label: title });
    router.push("/plan");
  };
  const empty = station?.status === "active" && (station.bikes ?? 0) === 0;

  return (
    <ThemedView type="map" style={styles.flex}>
      <TransitMap center={[at.lon, at.lat]} zoom={16} cameraRef={camera} showUser onReady={() => setMapReady(true)}>
        <WalkPreviewLayers walk={walk} />
        <Marker lngLat={[at.lon, at.lat]}>
          <View
            style={[styles.pin, { backgroundColor: empty ? theme.cautionBg : "#FFB400", shadowColor: theme.shadow }]}
          >
            <Icon name="bike" size={15} color={empty ? theme.cautionBody : "#1A1300"} />
          </View>
        </Marker>
      </TransitMap>

      <SafeAreaView edges={["top"]} style={styles.top} pointerEvents="box-none">
        <BackButton />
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
      </SafeAreaView>

      <BottomSheet
        stops={SHEET_STOPS}
        header={
          <View style={styles.head}>
            <ThemedText type="title" lang="zh" accessibilityRole="header" numberOfLines={2}>
              {title}
            </ThemedText>
            {subtitle && (
              <ThemedText type="small" lang="zh" themeColor="textSecondary">
                {subtitle}
              </ThemedText>
            )}
            <View style={styles.tags}>
              <Tag icon="bike" label={t("leg.BICYCLE")} />
              {walk.meters !== undefined && (
                <Tag
                  icon={walk.shown ? "walk" : undefined}
                  label={
                    walk.shown && walk.minutes !== undefined
                      ? t("stop.away", { distance: formatDistance(walk.meters), minutes: walk.minutes })
                      : formatDistance(walk.meters)
                  }
                />
              )}
            </View>
            {walk.guidable && (
              <PrimaryButton title={t("walk.go")} icon="walk" kind="tint" large={false} onPress={guide} />
            )}
          </View>
        }
      >
        <SheetScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 16 }]}>
          {station ? (
            <BikeCard station={station} />
          ) : (
            <ThemedText type="small" themeColor="textSecondary">
              {bikes.isLoading ? t("common.loading") : t("bike.none")}
            </ThemedText>
          )}
          <DataCredit />
        </SheetScrollView>
      </BottomSheet>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bold: { fontWeight: 700 },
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
    width: 32,
    height: 32,
    borderRadius: 16,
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
  tags: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, paddingTop: 2 },
  content: { paddingHorizontal: 16, paddingTop: 4, gap: 12 },
});
