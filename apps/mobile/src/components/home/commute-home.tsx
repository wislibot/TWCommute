import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CornerButton, LiveList, PlaceHeader, SearchBar, useHere } from "@/components/home/live";
import { NextTrips, PlaceButtons } from "@/components/home/saved";
import { Icon } from "@/components/icon";
import { JourneyBanner } from "@/components/journey-banner";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { TransitMap } from "@/components/transit-map";
import { pressed } from "@/components/ui";
import { VehicleLayer } from "@/components/vehicle-layer";
import { useTheme } from "@/hooks/use-theme";
import { DEFAULT_CENTER } from "@/lib/config";
import { bboxAround } from "@/lib/geo";
import { usePinyin, useVehicles } from "@/lib/hooks";
import { useSettings } from "@/lib/store";

/** Pulled down this far past the top (iOS bounce), the list opens the full map. */
const PULL_FOR_MAP = 80;

/**
 * Home, my commute first (chosen at first launch): a small live map, the next trip big ("Leave in
 * 4 min"), the rider's places, and what is leaving near them; search and the mic sit at the bottom,
 * where the thumb is. Tap the map or pull the list down to open the full map.
 */
export function CommuteHome() {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const pinyin = usePinyin();
  const setPinyin = useSettings((s) => s.setPinyin);
  const here = useHere();
  const { target } = here;
  const vehicles = useVehicles(target ? bboxAround(target, 0.01) : null);
  const openMap = () => router.push("/map");

  return (
    <ThemedView style={styles.flex}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 100 }]}
        onScrollEndDrag={(e) => e.nativeEvent.contentOffset.y < -PULL_FOR_MAP && openMap()}
      >
        <View style={styles.topRow}>
          <View style={styles.flex}>
            <PlaceHeader here={here} />
          </View>
          <CornerButton glyph="拼" on={pinyin} label={t("home.pinyin")} onPress={() => setPinyin(!pinyin)} />
          <CornerButton icon="tune" label={t("settings.title")} onPress={() => router.push("/settings")} />
        </View>
        <JourneyBanner />

        {/* Key on the place: the small map has no camera to move, so it starts again where you are. */}
        <View style={[styles.mini, { borderColor: theme.cardEdge }]}>
          <View style={StyleSheet.absoluteFill} pointerEvents="none">
            <TransitMap
              key={target ? `${target.lat},${target.lon}` : "default"}
              center={target ? [target.lon, target.lat] : DEFAULT_CENTER}
              zoom={14.5}
              showUser
            >
              <VehicleLayer vehicles={vehicles.vehicles} />
            </TransitMap>
          </View>
          <Pressable
            onPress={openMap}
            accessibilityRole="button"
            accessibilityLabel={t("home.map")}
            style={StyleSheet.absoluteFill}
          />
          <Pressable
            onPress={openMap}
            accessibilityRole="button"
            style={({ pressed: down }) => [
              styles.mapChip,
              { backgroundColor: theme.sheet, shadowColor: theme.shadow },
              down && pressed,
            ]}
          >
            <Icon name="expand" size={16} color={theme.text} />
            <ThemedText type="smallBold">{t("home.map")}</ThemedText>
          </Pressable>
        </View>

        <NextTrips here={target} />
        <PlaceButtons here={target} />

        <ThemedText type="title3" style={styles.section}>
          {t("home.nextDepartures")}
        </ThemedText>
        <LiveList here={here} />
      </ScrollView>

      {/* Cards scroll under the status bar otherwise. */}
      <View
        pointerEvents="none"
        style={[styles.statusCover, { height: insets.top, backgroundColor: theme.background }]}
      />
      <View
        style={[
          styles.dock,
          { paddingBottom: insets.bottom + 8, backgroundColor: theme.background, shadowColor: theme.shadow },
        ]}
      >
        <SearchBar />
      </View>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingHorizontal: 16, gap: 12 },
  topRow: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  mini: { height: 168, borderRadius: 24, overflow: "hidden", borderWidth: 1 },
  // Top corner: the map's attribution button sits in the bottom one.
  mapChip: {
    position: "absolute",
    right: 12,
    top: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 44,
    borderRadius: 22,
    paddingHorizontal: 16,
    shadowOpacity: 0.16,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  section: { marginTop: 6 },
  statusCover: { position: "absolute", top: 0, left: 0, right: 0 },
  dock: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 16,
    paddingTop: 10,
    shadowOpacity: 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: -4 },
    elevation: 8,
  },
});
