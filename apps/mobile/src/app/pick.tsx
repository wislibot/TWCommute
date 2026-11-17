import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { BackButton, PrimaryButton } from "@/components/form";
import { Icon } from "@/components/icon";
import { ThemedText } from "@/components/themed-text";
import { TransitMap } from "@/components/transit-map";
import { Radii } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { DEFAULT_CENTER } from "@/lib/config";
import { useCurrentPosition, useNearbyStops } from "@/lib/hooks";
import { type PlaceTarget, setTarget, useSettings } from "@/lib/store";

/** A stop this close to the pin names the spot ("near Hsinchu Station"). */
const NEAR_METERS = 300;

/** Pick a point by moving the map under a fixed pin, then use it as the start, a stop or the destination. */
export default function PickScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { target = "to" } = useLocalSearchParams<{ target?: PlaceTarget }>();
  const { pos } = useCurrentPosition();
  const last = useSettings((s) => s.lastPosition);
  const start = pos ?? last;
  const initial: [number, number] = start ? [start.lon, start.lat] : DEFAULT_CENTER;
  const [center, setCenter] = useState<[number, number]>(initial);
  const [lon, lat] = center;
  const nearest = useNearbyStops({ lat, lon }).data?.stops[0];
  const near = nearest && (nearest.distanceMeters ?? Infinity) <= NEAR_METERS ? nearest.name : null;
  const label = near ? t("pick.near", { place: near }) : `${lat.toFixed(5)}, ${lon.toFixed(5)}`;

  const use = (as: PlaceTarget) => {
    setTarget(as, { lat, lon, label });
    // A saved place goes back to where it was asked for (Home or Settings), past the search screen.
    if (as.startsWith("save:")) router.dismiss(2);
    else router.dismissTo("/plan");
  };

  return (
    <View style={styles.flex}>
      <TransitMap center={initial} showUser onRegionDidChange={(e) => setCenter(e.nativeEvent.center)} />
      {/* The pin's tip marks the map center. */}
      <View pointerEvents="none" style={styles.pinLayer}>
        <View style={styles.pin}>
          <Icon name="pin" size={48} color={theme.tint} />
          <View style={styles.pinShadow} />
        </View>
      </View>

      <SafeAreaView edges={["top"]} style={styles.top} pointerEvents="box-none">
        <BackButton />
        <View style={[styles.hint, { backgroundColor: theme.sheet, shadowColor: theme.shadow }]}>
          <Icon name="move" size={16} color={theme.onFill} />
          <ThemedText type="small" style={[styles.flexShrink, styles.semibold, { color: theme.onFill }]}>
            {t("pick.hint")}
          </ThemedText>
        </View>
      </SafeAreaView>

      <SafeAreaView
        edges={["bottom"]}
        style={[styles.sheet, { backgroundColor: theme.sheet, borderColor: theme.cardEdge, shadowColor: theme.shadow }]}
      >
        <View style={styles.chosen}>
          <ThemedText type="caption" themeColor="textSecondary" style={styles.semibold}>
            {t("pick.chosen")}
          </ThemedText>
          <ThemedText type="title3" lang="zh" numberOfLines={2}>
            {label}
          </ThemedText>
        </View>
        {target.startsWith("save:") ? (
          <PrimaryButton title={t("home.savePlace")} onPress={() => use(target)} />
        ) : target.startsWith("via:") ? (
          <PrimaryButton title={t("pick.setVia")} onPress={() => use(target)} />
        ) : (
          <View style={styles.buttons}>
            <View style={styles.flex}>
              <PrimaryButton kind="secondary" large title={t("pick.setFrom")} onPress={() => use("from")} />
            </View>
            <View style={styles.flex}>
              <PrimaryButton title={t("pick.setTo")} onPress={() => use("to")} />
            </View>
          </View>
        )}
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  flexShrink: { flexShrink: 1 },
  semibold: { fontWeight: 600 },
  pinLayer: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  pin: { alignItems: "center", marginBottom: 48 },
  pinShadow: { width: 14, height: 5, borderRadius: 7, backgroundColor: "#0E142447", marginTop: -3 },
  top: {
    position: "absolute",
    top: 0,
    left: 16,
    right: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingTop: 8,
  },
  hint: {
    flexShrink: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 42,
    borderRadius: 21,
    paddingHorizontal: 14,
    paddingVertical: 6,
    shadowOpacity: 0.1,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  sheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 16,
    paddingTop: 18,
    paddingBottom: 8,
    gap: 14,
    borderTopLeftRadius: Radii.sheet,
    borderTopRightRadius: Radii.sheet,
    borderTopWidth: StyleSheet.hairlineWidth,
    shadowOpacity: 0.12,
    shadowRadius: 32,
    shadowOffset: { width: 0, height: -10 },
    elevation: 16,
  },
  chosen: { gap: 2 },
  buttons: { flexDirection: "row", gap: 8 },
});
