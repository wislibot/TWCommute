import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ScreenHeader } from "@/components/form";
import { choosePlace } from "@/components/home/saved";
import { Icon } from "@/components/icon";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { Group, Row } from "@/components/ui";
import { useTheme } from "@/hooks/use-theme";
import { useAccount } from "@/lib/account";
import { FREE_PLACES, type SavedPlace, useSettings } from "@/lib/store";

/** The rider's places, from the profile: rename, move or remove them, or add one. */
export default function PlacesScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const savedPlaces = useSettings((s) => s.savedPlaces);
  const signedIn = useAccount((a) => !!a.userId);
  return (
    <ThemedView style={styles.flex}>
      <ScreenHeader title={t("settings.places")} />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}
        keyboardShouldPersistTaps="handled"
      >
        <Group footer={t(signedIn ? "settings.placesHintSynced" : "settings.placesHint", { count: FREE_PLACES })}>
          {savedPlaces.map((place, i) => (
            <PlaceRow key={place.id} place={place} first={i === 0} />
          ))}
          <Row
            first={savedPlaces.length === 0}
            icon="plus"
            iconBg={theme.brandTint}
            iconColor={theme.brandOnTint}
            title={t("home.addPlace")}
            subtitle={
              savedPlaces.length >= FREE_PLACES
                ? "Pro"
                : t("settings.placesLeft", { count: FREE_PLACES - savedPlaces.length })
            }
            chevron
            onPress={() => choosePlace()}
          />
        </Group>
      </ScrollView>
    </ThemedView>
  );
}

/** One saved place: its name to type over, where it is, and buttons to move or remove it. */
function PlaceRow({ place, first }: { place: SavedPlace; first: boolean }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { renamePlace, removePlace } = useSettings();
  const [name, setName] = useState(place.name);
  const save = () => {
    const trimmed = name.trim();
    if (trimmed) renamePlace(place.id, trimmed);
    else setName(place.name);
  };
  return (
    <View style={[styles.place, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}>
      <View style={styles.flex}>
        <TextInput
          value={name}
          onChangeText={setName}
          onEndEditing={save}
          onSubmitEditing={save}
          returnKeyType="done"
          maxLength={24}
          accessibilityLabel={t("settings.placeName")}
          style={[styles.placeName, { color: theme.text, backgroundColor: theme.fill }]}
        />
        <ThemedText type="footnote" themeColor="textSecondary" numberOfLines={1} lang="zh">
          {place.label}
        </ThemedText>
      </View>
      <Pressable
        onPress={() => choosePlace(place.id)}
        accessibilityRole="button"
        accessibilityLabel={`${t("settings.movePlace")} ${place.name}`}
        hitSlop={4}
        style={({ pressed: down }) => [styles.remove, down && { opacity: 0.6 }]}
      >
        <Icon name="pin" size={20} color={theme.textSecondary} />
      </Pressable>
      <Pressable
        onPress={() => removePlace(place.id)}
        accessibilityRole="button"
        accessibilityLabel={`${t("settings.remove")} ${place.name}`}
        hitSlop={4}
        style={({ pressed: down }) => [styles.remove, down && { opacity: 0.6 }]}
      >
        <Icon name="close" size={16} color={theme.textSecondary} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 16, paddingTop: 8, gap: 24 },
  remove: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  place: { flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 10 },
  placeName: { height: 40, borderRadius: 10, paddingHorizontal: 10, fontSize: 17, fontWeight: 600, marginBottom: 4 },
});
