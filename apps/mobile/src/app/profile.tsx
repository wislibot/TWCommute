import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { PlaceButtons } from "@/components/home/saved";
import { Icon, type IconName } from "@/components/icon";
import { Avatar, TripRow } from "@/components/profile";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { Group, GroupHeader, pressed, Row } from "@/components/ui";
import { Radii } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { useAccount } from "@/lib/account";
import { useSettings } from "@/lib/store";
import { supabase } from "@/lib/supabase";

/**
 * The rider's things, from the avatar on Home (docs/PRODUCT.md, "Profile"): who they are, their
 * places, the trips they took, and Settings last. A sheet over Home, so the map stays where it was.
 */
export default function ProfileScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const email = useAccount((a) => a.email);
  const places = useSettings((s) => s.savedPlaces);
  const trips = useSettings((s) => s.pastTrips);
  const here = useSettings((s) => s.lastPosition);
  // Pages open full screen over Home, not stacked on the sheet: the sheet closes first.
  const close = () => router.back();
  const leave = (href: "/account" | "/places" | "/trips" | "/settings") => {
    close();
    router.push(href);
  };

  return (
    // A form sheet sized to what it holds: its root must not flex (react-native-screens draws it blank).
    <ThemedView style={{ backgroundColor: theme.sheet }}>
      <View style={[styles.content, { paddingBottom: Math.max(insets.bottom, 16) }]}>
        <View style={styles.header}>
          <Pressable
            onPress={() => supabase && leave("/account")}
            disabled={!supabase}
            accessibilityRole="button"
            style={({ pressed: down }) => [styles.who, down && { opacity: 0.7 }]}
          >
            <Avatar size={56} />
            <View style={styles.flex}>
              <ThemedText type="headline" numberOfLines={1}>
                {email ?? t("profile.signIn")}
              </ThemedText>
              <ThemedText type="footnote" themeColor="textSecondary" numberOfLines={2}>
                {email ? t("profile.synced") : t("profile.signInBody")}
              </ThemedText>
            </View>
          </Pressable>
          <Pressable
            onPress={close}
            accessibilityRole="button"
            accessibilityLabel={t("profile.close")}
            hitSlop={6}
            style={({ pressed: down }) => [styles.close, { backgroundColor: theme.fill }, down && pressed]}
          >
            <Icon name="close" size={16} color={theme.text} />
          </Pressable>
        </View>

        <View style={styles.tiles}>
          <Tile icon="pin" count={places.length} label={t("profile.places")} onPress={() => leave("/places")} />
          <Tile icon="clock" count={trips.length} label={t("profile.trips")} onPress={() => leave("/trips")} />
        </View>

        <View style={styles.section}>
          <GroupHeader title={t("settings.places")} />
          <PlaceButtons here={here} before={close} />
        </View>

        <View style={styles.section}>
          <GroupHeader
            title={t("profile.recent")}
            trailing={
              trips.length > 2 && (
                <Pressable onPress={() => leave("/trips")} accessibilityRole="button" hitSlop={10}>
                  <ThemedText type="smallBold" style={{ color: theme.tint }}>
                    {t("profile.seeAll")}
                  </ThemedText>
                </Pressable>
              )
            }
          />
          {trips.length > 0 ? (
            <Group>
              {trips.slice(0, 2).map((trip, i) => (
                <TripRow key={trip.id} trip={trip} first={i === 0} before={close} />
              ))}
            </Group>
          ) : (
            <ThemedText type="footnote" themeColor="textSecondary">
              {t("profile.noTrips")}
            </ThemedText>
          )}
        </View>

        <Group>
          <Row
            first
            icon="settings"
            iconBg={theme.fill}
            iconColor={theme.text}
            title={t("settings.title")}
            chevron
            onPress={() => leave("/settings")}
          />
        </Group>
      </View>
    </ThemedView>
  );
}

/** A count and what it counts, opening the full page. */
function Tile({ icon, count, label, onPress }: { icon: IconName; count: number; label: string; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${count} ${label}`}
      style={({ pressed: down }) => [
        styles.tile,
        { backgroundColor: theme.background, borderColor: theme.cardEdge },
        down && pressed,
      ]}
    >
      <Icon name={icon} size={20} color={theme.tint} />
      <ThemedText type="title3" style={styles.count}>
        {count}
      </ThemedText>
      <ThemedText type="footnote" themeColor="textSecondary" numberOfLines={1}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 16, paddingTop: 24, gap: 22 },
  header: { flexDirection: "row", alignItems: "center", gap: 12 },
  who: { flex: 1, flexDirection: "row", alignItems: "center", gap: 14 },
  close: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  tiles: { flexDirection: "row", gap: 10 },
  tile: { flex: 1, borderRadius: Radii.card, borderWidth: 1, padding: 14, gap: 2 },
  count: { marginTop: 8, fontVariant: ["tabular-nums"] },
  section: { gap: 10 },
});
