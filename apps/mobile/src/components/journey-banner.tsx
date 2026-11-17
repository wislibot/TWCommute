import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, View } from "react-native";
import { Icon } from "@/components/icon";
import { useJourneySnapshot } from "@/components/journey-runner";
import { ThemedText } from "@/components/themed-text";
import { pressed } from "@/components/ui";
import { Radii } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";

/** A trip in progress, on the home screen: what to do next, one tap back to the journey. */
export function JourneyBanner() {
  const { t } = useTranslation();
  const theme = useTheme();
  const view = useJourneySnapshot((s) => s.snap?.view);
  if (!view) return null;
  const bg = view.tone === "done" ? theme.liveDot : view.tone === "warn" ? theme.warning : theme.tint;
  return (
    <Pressable
      onPress={() => router.push("/journey")}
      accessibilityRole="button"
      accessibilityLabel={`${t("journey.inProgress")}: ${view.title}`}
      style={({ pressed: down }) => [styles.banner, { backgroundColor: bg }, down && pressed]}
    >
      <Icon name={view.icon} size={26} color="#FFFFFF" />
      <View style={styles.flex}>
        <ThemedText type="caption" style={styles.label}>
          {t("journey.inProgress")}
        </ThemedText>
        <ThemedText type="small" style={styles.title} numberOfLines={2}>
          {view.title}
        </ThemedText>
      </View>
      <ThemedText style={styles.chip}>{view.chip}</ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  banner: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: Radii.card },
  label: { color: "#FFFFFF", opacity: 0.85 },
  title: { color: "#FFFFFF", fontWeight: 700 },
  chip: { color: "#FFFFFF", fontSize: 18, fontWeight: 800 },
});
