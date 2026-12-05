import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, View } from "react-native";
import { goTo } from "@/components/home/saved";
import { Icon } from "@/components/icon";
import { RoutePlate } from "@/components/route-card";
import { ThemedText } from "@/components/themed-text";
import { pressed } from "@/components/ui";
import { useTheme } from "@/hooks/use-theme";
import { useAccount } from "@/lib/account";
import { formatTime } from "@/lib/format";
import { distanceMeters } from "@/lib/geo";
import { useLocale } from "@/lib/hooks";
import { useSettings } from "@/lib/store";
import type { PastTrip } from "@/lib/trips";

/** The rider's circle: the first letter of their account's email, or a person when signed out. */
export function Avatar({ size }: { size: number }) {
  const theme = useTheme();
  const email = useAccount((a) => a.email);
  const letter = email?.trim()[0]?.toUpperCase();
  return (
    <View
      style={[styles.avatar, { width: size, height: size, borderRadius: size / 2, backgroundColor: theme.brandTint }]}
    >
      {letter ? (
        <ThemedText
          style={{ color: theme.brandOnTint, fontSize: size * 0.42, lineHeight: size * 0.52, fontWeight: 700 }}
        >
          {letter}
        </ThemedText>
      ) : (
        <Icon name="account" size={size * 0.5} color={theme.brandOnTint} />
      )}
    </View>
  );
}

/** Home's corner button, in place of Settings: opens the profile (app/profile.tsx). */
export function ProfileButton() {
  const { t } = useTranslation();
  const theme = useTheme();
  return (
    <Pressable
      onPress={() => router.push("/profile")}
      accessibilityRole="button"
      accessibilityLabel={t("profile.open")}
      hitSlop={4}
      style={({ pressed: down }) => [
        styles.corner,
        { backgroundColor: theme.surface, borderColor: theme.cardEdge, shadowColor: theme.shadow },
        down && pressed,
      ]}
    >
      <Avatar size={36} />
    </Pressable>
  );
}

/** A saved place's name when the trip went to one (within 100 m), else the name it was searched by. */
function useTripName(trip: PastTrip) {
  const places = useSettings((s) => s.savedPlaces);
  return places.find((p) => distanceMeters(p, trip.to) < 100)?.name ?? trip.to.label ?? "";
}

/** One past trip: its rides' plates, where it went, when, and "Again" to plan it from here now. */
export function TripRow({ trip, first, before }: { trip: PastTrip; first?: boolean; before?: () => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const locale = useLocale();
  const name = useTripName(trip);
  const minutes = Math.max(1, Math.round((trip.end - trip.start) / 60_000));
  const iso = (ms: number) => new Date(ms).toISOString();
  return (
    <View style={[styles.trip, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}>
      <View style={styles.plates}>
        {trip.rides.slice(0, 2).map((r, i) => (
          <RoutePlate
            // biome-ignore lint/suspicious/noArrayIndexKey: a past trip's rides never change order
            key={i}
            mode={r.mode}
            shortName={r.shortName}
            trainClass={r.trainClass}
            color={r.color}
          />
        ))}
        {trip.rides.length === 0 && <Icon name="walk" size={20} color={theme.textSecondary} />}
      </View>
      <View style={styles.flex}>
        <ThemedText type="smallBold" numberOfLines={1} lang="zh">
          {t("profile.to", { place: name })}
        </ThemedText>
        <ThemedText type="footnote" themeColor="textSecondary" numberOfLines={1}>
          {`${formatTime(iso(trip.start), locale)}–${formatTime(iso(trip.end), locale)} · ${t("home.minutes", { count: minutes })}`}
        </ThemedText>
      </View>
      <Pressable
        onPress={() => {
          before?.();
          goTo(trip.to, t("common.currentLocation"));
        }}
        accessibilityRole="button"
        accessibilityLabel={t("profile.againTo", { place: name })}
        style={({ pressed: down }) => [styles.again, { backgroundColor: theme.brandTint }, down && pressed]}
      >
        <ThemedText type="smallBold" style={{ color: theme.brandOnTint }}>
          {t("profile.again")}
        </ThemedText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  avatar: { alignItems: "center", justifyContent: "center", overflow: "hidden" },
  corner: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    shadowOpacity: 0.12,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  trip: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 },
  plates: { flexDirection: "row", gap: 4, minWidth: 44 },
  again: { height: 48, paddingHorizontal: 14, borderRadius: 14, justifyContent: "center", minWidth: 48 },
});
