import { GeoJSONSource, Layer, Marker, type TrackUserLocation } from "@maplibre/maplibre-react-native";
import { useKeepAwake } from "expo-keep-awake";
import { useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { goBack, PrimaryButton } from "@/components/form";
import { Icon, type IconName } from "@/components/icon";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { TransitMap } from "@/components/transit-map";
import { MapButton } from "@/components/ui";
import { Radii } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { formatDistance, formatTime } from "@/lib/format";
import { useLiveFix, useLocale } from "@/lib/hooks";
import { instruction, TURN_ICONS, useWalkGuidance } from "@/lib/walk-guidance";

/**
 * Walking directions to a place, turn by turn: the walk OTP finds on the streets, followed on the
 * phone's GPS. It counts down to each turn and buzzes just before it, so the rider can keep their
 * eyes on the street, and finds a new way when they leave the path.
 */
export default function WalkScreen() {
  useKeepAwake();
  const { t } = useTranslation();
  const theme = useTheme();
  const locale = useLocale();
  const params = useLocalSearchParams<{ lat: string; lon: string; name?: string }>();
  const to = useMemo(() => ({ lat: Number(params.lat), lon: Number(params.lon) }), [params.lat, params.lon]);
  const name = params.name ?? "";

  const fix = useLiveFix();
  const { route, path, progress: p, arrived, rerouting, nextStep, afterNext, ahead, onto } = useWalkGuidance(fix, to);
  const [follow, setFollow] = useState<TrackUserLocation | null>("heading");
  // How much of the map the banner and the card cover, for the lifted view's framing.
  const insets = useSafeAreaInsets();
  const [bannerBottom, setBannerBottom] = useState(0);
  const [cardHeight, setCardHeight] = useState(0);
  const done = arrived;
  const minutes = p ? Math.max(1, Math.round(p.remainingSeconds / 60)) : undefined;

  // The banner: the next thing to do, and how far away it is.
  let banner: { icon: IconName; meters?: number; text: string; detail?: string; bg: string };
  if (done) banner = { icon: "check", text: t("walk.arrived"), detail: name, bg: theme.liveDot };
  else if (route.isError) banner = { icon: "warning", text: t("walk.noRoute"), bg: theme.warning };
  else if (rerouting) banner = { icon: "refresh", text: t("walk.rerouting"), bg: theme.warning };
  else if (!p || !path) banner = { icon: "walk", text: t("common.loading"), bg: theme.tint };
  else if (nextStep && p.next)
    banner = {
      icon: TURN_ICONS[nextStep.turn],
      meters: p.next.meters,
      text: instruction(t, nextStep),
      detail: afterNext ? t("walk.then", { instruction: instruction(t, afterNext) }) : undefined,
      bg: theme.tint,
    };
  else banner = { icon: "flag", meters: p.remainingMeters, text: t("walk.arriveAt", { name }), bg: theme.tint };

  return (
    <ThemedView type="map" style={styles.flex}>
      <TransitMap
        center={fix ? [fix.lon, fix.lat] : [to.lon, to.lat]}
        zoom={17.5}
        showUser="heading"
        follow={follow}
        onFollowChange={setFollow}
        lift={!done}
        ahead={p?.next?.meters ?? p?.remainingMeters}
        covered={{ top: bannerBottom, bottom: cardHeight + 8 + insets.bottom }}
      >
        {ahead && ahead.length > 1 && (
          <GeoJSONSource
            id="walk-ahead"
            data={{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: ahead } }}
          >
            <Layer
              id="walk-casing"
              type="line"
              layout={{ "line-cap": "round", "line-join": "round" }}
              paint={{ "line-color": "#FFFFFF", "line-width": 10 }}
            />
            <Layer
              id="walk-line"
              type="line"
              layout={{ "line-cap": "round", "line-join": "round" }}
              paint={{ "line-color": theme.tint, "line-width": 6 }}
            />
          </GeoJSONSource>
        )}
        {onto && (
          <GeoJSONSource
            id="walk-onto"
            data={{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: onto } }}
          >
            <Layer
              id="walk-onto-line"
              type="line"
              layout={{ "line-cap": "round" }}
              paint={{ "line-color": theme.tint, "line-width": 4.5, "line-dasharray": [0.1, 1.8] }}
            />
          </GeoJSONSource>
        )}
        <Marker lngLat={[to.lon, to.lat]} anchor="bottom">
          <View style={[styles.flag, { backgroundColor: theme.tint, shadowColor: theme.shadow }]}>
            <Icon name="flag" size={16} color="#FFFFFF" />
          </View>
        </Marker>
      </TransitMap>

      <SafeAreaView
        edges={["top"]}
        style={styles.top}
        pointerEvents="box-none"
        onLayout={(e) => setBannerBottom(e.nativeEvent.layout.height)}
      >
        <View
          style={[styles.banner, { backgroundColor: banner.bg, shadowColor: theme.shadow }]}
          accessibilityLiveRegion="polite"
          accessibilityRole="header"
        >
          <Icon name={banner.icon} size={40} color="#FFFFFF" />
          <View style={styles.flex}>
            {banner.meters !== undefined && (
              <ThemedText style={styles.meters}>{formatDistance(banner.meters)}</ThemedText>
            )}
            <ThemedText style={styles.instruction} numberOfLines={3}>
              {banner.text}
            </ThemedText>
            {banner.detail && (
              <ThemedText type="small" style={styles.detail} numberOfLines={2}>
                {banner.detail}
              </ThemedText>
            )}
          </View>
        </View>
      </SafeAreaView>

      <SafeAreaView edges={["bottom"]} style={styles.bottom} pointerEvents="box-none">
        {follow === null && (
          <View style={styles.recenter}>
            <MapButton icon="locate" onPress={() => setFollow("heading")} accessibilityLabel={t("walk.recenter")} />
          </View>
        )}
        <View
          style={[styles.card, { backgroundColor: theme.sheet, shadowColor: theme.shadow }]}
          onLayout={(e) => setCardHeight(e.nativeEvent.layout.height)}
        >
          {!done && p && minutes !== undefined && (
            <View style={styles.row}>
              <View style={styles.flex}>
                <ThemedText type="subtitle">
                  {t("walk.left", { minutes, distance: formatDistance(p.remainingMeters) })}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {t("walk.eta", {
                    time: formatTime(new Date(Date.now() + p.remainingSeconds * 1000).toISOString(), locale),
                  })}
                </ThemedText>
              </View>
            </View>
          )}
          {!done && (
            <ThemedText type="caption" themeColor="textSecondary">
              {t("walk.safety")}
            </ThemedText>
          )}
          <PrimaryButton
            title={done ? t("common.done") : t("walk.end")}
            kind={done ? "primary" : "secondary"}
            onPress={() => goBack()}
          />
        </View>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  top: { position: "absolute", top: 0, left: 12, right: 12, paddingTop: 8 },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    borderRadius: Radii.sheet,
    paddingHorizontal: 18,
    paddingVertical: 16,
    shadowOpacity: 0.25,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  meters: { color: "#FFFFFF", fontSize: 30, lineHeight: 36, fontWeight: 800 },
  instruction: { color: "#FFFFFF", fontSize: 19, lineHeight: 25, fontWeight: 700 },
  detail: { color: "#FFFFFF", opacity: 0.85, marginTop: 4 },
  bottom: { position: "absolute", bottom: 0, left: 12, right: 12, paddingBottom: 8 },
  recenter: { alignItems: "flex-end", paddingBottom: 12 },
  card: {
    borderRadius: Radii.sheet,
    padding: 16,
    gap: 10,
    shadowOpacity: 0.15,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: -4 },
    elevation: 10,
  },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  flag: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 3,
    borderColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    shadowOpacity: 0.25,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
});
