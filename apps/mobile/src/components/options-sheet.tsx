import { TPASS_PASSES } from "@twc/fares";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, Switch, View } from "react-native";
import { ThemedText } from "@/components/themed-text";
import { ModalSheet } from "@/components/time-sheet";
import { Row } from "@/components/ui";
import { useTheme } from "@/hooks/use-theme";
import { useDraft, useSettings } from "@/lib/store";

/** YouBike on or off. The whole row is the switch: the platform's own is under 48 dp wide. */
export function BikeShareRow({ value, onChange }: { value: boolean; onChange: (on: boolean) => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  return (
    <Pressable
      onPress={() => onChange(!value)}
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      accessibilityLabel={t("plan.useYouBike")}
      style={({ pressed: down }) => down && { opacity: 0.6 }}
    >
      <Row
        first
        icon="bike"
        iconBg="#FFB400"
        iconColor="#1A1300"
        title={<ThemedText type="smallBold">{t("plan.useYouBike")}</ThemedText>}
        trailing={
          <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
            <Switch value={value} trackColor={{ true: theme.tint, false: theme.fill }} thumbColor="#FFFFFF" />
          </View>
        }
      />
    </Pressable>
  );
}

/**
 * The trip's options, from the routes' dock: YouBike on or off (the routes are planned again), the
 * rider's pass, and the way into the full planner for a day with stops.
 */
export function OptionsSheet({
  bikeShare,
  onBikeShare,
  onClose,
}: {
  bikeShare: boolean;
  onBikeShare: (on: boolean) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const tpassId = useSettings((s) => s.tpassId);
  const pass = TPASS_PASSES.find((p) => p.id === tpassId);
  const leave = (path: "/settings" | "/plan") => {
    onClose();
    router.push(path);
  };
  return (
    <ModalSheet onClose={onClose}>
      <View>
        <BikeShareRow value={bikeShare} onChange={onBikeShare} />
        <Row
          leading={
            <View style={[styles.tpassTile, { backgroundColor: theme.fill }]}>
              <ThemedText allowFontScaling={false} style={styles.tpassMark}>
                TPASS
              </ThemedText>
            </View>
          }
          title={
            <ThemedText type="smallBold" lang="zh">
              {pass ? pass.name.zh : t("tpass.none")}
            </ThemedText>
          }
          trailing={pass ? `NT$${pass.priceTwd}` : undefined}
          chevron
          onPress={() => leave("/settings")}
        />
        <Row
          icon="plus"
          title={<ThemedText type="smallBold">{t("plan.addStop")}</ThemedText>}
          chevron
          onPress={() => {
            const draft = useDraft.getState();
            if (draft.vias.length === 0) draft.addVia();
            leave("/plan");
          }}
        />
      </View>
    </ModalSheet>
  );
}

const styles = StyleSheet.create({
  tpassTile: { width: 36, height: 36, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  tpassMark: { fontSize: 8, lineHeight: 10, fontWeight: 900, fontStyle: "italic", color: "#0E1424" },
});
