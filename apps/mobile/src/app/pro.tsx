import { useLocalSearchParams } from "expo-router";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { PrimaryButton, ScreenHeader } from "@/components/form";
import type { IconName } from "@/components/icon";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { FilterChip, Group, Row } from "@/components/ui";
import { useTheme } from "@/hooks/use-theme";
import { logPro, type ProSource } from "@/lib/pro";
import { type ProFair, type ProPlan, useSettings } from "@/lib/store";

const FEATURES: Array<{ key: string; icon: IconName }> = [
  { key: "places", icon: "pin" },
  { key: "widgets", icon: "sparkle" },
  { key: "alerts", icon: "clock" },
  { key: "stops", icon: "route" },
  { key: "tpass", icon: "check" },
  { key: "offline", icon: "map" },
  { key: "looks", icon: "bus" },
];
const PLANS: ProPlan[] = ["yearly", "monthly", "trip"];
const FAIR: ProFair[] = ["0", "30", "45", "60", "90"];

/**
 * The Pro test sheet. Pro cannot be bought yet: this shows what it would add and its prices, and
 * counts who would choose which plan, what feels fair, and who wants to be told (lib/pro.ts).
 * Settings opens it with `?from=settings`, "Add a stop" past the free stops with `?from=stops`, adding
 * a saved place past the free ones with `?from=places`;
 * anything else (a link sent to testers) counts as "link".
 */
export default function ProScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { from } = useLocalSearchParams<{ from?: string }>();
  const source: ProSource = from === "settings" || from === "stops" || from === "places" ? from : "link";
  const { pro, setPro } = useSettings();

  // biome-ignore lint/correctness/useExhaustiveDependencies: one view per opening.
  useEffect(() => logPro("view", source), []);

  const choose = (plan: ProPlan) => {
    setPro({ plan });
    logPro("plan", source, { plan });
  };
  const rate = (fair: ProFair) => {
    setPro({ fair });
    logPro("fair", source, { fair });
  };
  const notify = () => {
    setPro({ notified: true });
    logPro("notify", source, pro.plan ? { plan: pro.plan } : {});
  };

  return (
    <ThemedView style={styles.flex}>
      <ScreenHeader title={t("pro.title")} />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 32 }]}>
        <View style={styles.intro}>
          <View style={[styles.badge, { backgroundColor: theme.brandTint }]}>
            <ThemedText type="footnote" style={[styles.bold, { color: theme.brandOnTint }]}>
              {t("pro.soon")}
            </ThemedText>
          </View>
          <ThemedText type="default" themeColor="textSecondary">
            {t("pro.intro")}
          </ThemedText>
        </View>

        <Group header={t("pro.adds")} footer={t("pro.free")}>
          {FEATURES.map((f, i) => (
            <Row
              key={f.key}
              first={i === 0}
              icon={f.icon}
              iconBg={theme.brandTint}
              iconColor={theme.brandOnTint}
              title={t(`pro.f.${f.key}.title`)}
              subtitle={t(`pro.f.${f.key}.body`)}
            />
          ))}
        </Group>

        <Group header={t("pro.pick")}>
          {PLANS.map((plan, i) => (
            <Row
              key={plan}
              first={i === 0}
              title={t(`pro.${plan}`)}
              subtitle={plan === "monthly" ? undefined : t(`pro.${plan}Note`)}
              trailing={
                <ThemedText type="smallBold" style={styles.price}>
                  {t(`pro.${plan}Price`)}
                </ThemedText>
              }
              checked={pro.plan === plan}
              onPress={() => choose(plan)}
            />
          ))}
        </Group>

        <View style={styles.fair}>
          <ThemedText type="headline">{t("pro.fair")}</ThemedText>
          <View style={styles.chips} accessibilityRole="radiogroup">
            {FAIR.map((f) => (
              <FilterChip
                key={f}
                label={f === "0" ? t("pro.fairNone") : `NT$${f}${f === "90" ? "+" : ""}`}
                on={pro.fair === f}
                onPress={() => rate(f)}
              />
            ))}
          </View>
        </View>

        <View style={styles.notify}>
          {pro.notified ? (
            <ThemedText type="headline" accessibilityLiveRegion="polite" style={styles.center}>
              {t("pro.notified")}
            </ThemedText>
          ) : (
            <PrimaryButton title={t("pro.notify")} onPress={notify} />
          )}
          <ThemedText type="footnote" themeColor="textSecondary" style={styles.center}>
            {t("pro.privacy")}
          </ThemedText>
        </View>
      </ScrollView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bold: { fontWeight: 600 },
  center: { textAlign: "center" },
  content: { padding: 16, paddingTop: 8, gap: 24 },
  intro: { gap: 10, alignItems: "flex-start" },
  badge: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  price: { fontVariant: ["tabular-nums"] },
  fair: { gap: 12 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  notify: { gap: 12 },
});
