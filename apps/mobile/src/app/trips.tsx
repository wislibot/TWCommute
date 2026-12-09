import { useTranslation } from "react-i18next";
import { Alert, ScrollView, StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { PrimaryButton, ScreenHeader } from "@/components/form";
import { TripRow } from "@/components/profile";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { Group } from "@/components/ui";
import { useLocale, useNow } from "@/lib/hooks";
import { useSettings } from "@/lib/store";
import { byDay, taipeiDay } from "@/lib/trips";

/** Every trip the rider followed, by day, each to plan again. Only on this phone. */
export default function TripsScreen() {
  const { t } = useTranslation();
  const locale = useLocale();
  const insets = useSafeAreaInsets();
  const trips = useSettings((s) => s.pastTrips);
  const clear = useSettings((s) => s.clearPastTrips);
  const now = useNow();
  const today = taipeiDay(now);
  const yesterday = taipeiDay(now - 86_400_000);
  const dayName = (day: string) =>
    day === today
      ? t("plan.today")
      : day === yesterday
        ? t("profile.yesterday")
        : new Intl.DateTimeFormat(locale, { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(
            new Date(`${day}T00:00:00Z`),
          );
  const confirmClear = () =>
    Alert.alert(t("profile.clearConfirm"), t("profile.clearBody"), [
      { text: t("common.cancel"), style: "cancel" },
      { text: t("profile.clear"), style: "destructive", onPress: clear },
    ]);

  return (
    <ThemedView style={styles.flex}>
      <ScreenHeader title={t("profile.trips")} />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}>
        {trips.length === 0 && <ThemedText themeColor="textSecondary">{t("profile.noTrips")}</ThemedText>}
        {byDay(trips).map(({ day, trips: list }) => (
          <Group key={day} header={dayName(day)}>
            {list.map((trip, i) => (
              <TripRow key={trip.id} trip={trip} first={i === 0} />
            ))}
          </Group>
        ))}
        {trips.length > 0 && (
          <>
            <ThemedText type="footnote" themeColor="textTertiary">
              {t("profile.phoneOnly")}
            </ThemedText>
            <PrimaryButton kind="secondary" large={false} title={t("profile.clear")} onPress={confirmClear} />
          </>
        )}
      </ScrollView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 16, paddingTop: 8, gap: 24 },
});
