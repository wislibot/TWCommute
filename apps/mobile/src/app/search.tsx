import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { FlatList, Linking, Pressable, StyleSheet, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { goBack, PrimaryButton } from "@/components/form";
import { Icon, modeIcon } from "@/components/icon";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { Group, IconTile, Row } from "@/components/ui";
import { Radii } from "@/constants/theme";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useTheme } from "@/hooks/use-theme";
import { errorText } from "@/lib/api";
import { formatDistance } from "@/lib/format";
import { distanceMeters } from "@/lib/geo";
import { useLocale, useSearch } from "@/lib/hooks";
import { legColor } from "@/lib/modes";
import { type PlaceTarget, setTarget, useDraft, useSettings } from "@/lib/store";

/**
 * Place search: the field, shortcuts (current location, the map), then matching stations, stops and
 * places (OpenStreetMap shops, schools, streets...), places with how far they are.
 */
export default function SearchScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const dark = useColorScheme() === "dark";
  const insets = useSafeAreaInsets();
  const locale = useLocale();
  const { target = "to" } = useLocalSearchParams<{ target?: PlaceTarget }>();
  const setPlace = useDraft((s) => s.setPlace);
  const [q, setQ] = useState("");
  const [focused, setFocused] = useState(true);
  // Where the home screen last saw the rider (rounded to ~100 m): enough to rank and measure places.
  const here = useSettings((s) => s.lastPosition);
  const results = useSearch(q, locale, here);
  const items = results.data?.results ?? [];
  const searched = q.trim().length >= 2 && results.isSuccess && !results.isPlaceholderData;
  const openMap = () => router.push({ pathname: "/pick", params: { target } });
  // Places that aren't stops: search them in Google Maps (no key, no cost), and the rider shares the
  // one they pick back to us, which makes it the destination. Only for the destination, as a share
  // always is.
  const google =
    searched && target === "to" ? (
      <View style={styles.google}>
        <Group>
          <Row
            first
            icon="search"
            title={
              <ThemedText type="headline" lang="zh" style={styles.semibold} numberOfLines={1}>
                {q.trim()}
              </ThemedText>
            }
            subtitle={t("search.inGoogleMaps")}
            chevron
            onPress={() =>
              Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q.trim())}`)
            }
          />
        </Group>
        <ThemedText type="footnote" themeColor="textSecondary" style={styles.hint}>
          {t("search.shareBack")}
        </ThemedText>
      </View>
    ) : null;

  return (
    <ThemedView style={styles.flex}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <View
          style={[styles.field, { backgroundColor: theme.surface, borderColor: focused ? theme.tint : theme.border }]}
        >
          <Icon name="search" size={20} color={theme.textSecondary} />
          <TextInput
            autoFocus
            value={q}
            onChangeText={setQ}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            placeholder={t("plan.toPlaceholder")}
            placeholderTextColor={theme.textTertiary}
            style={[styles.input, { color: theme.text }]}
            returnKeyType="search"
            accessibilityLabel={t("common.search")}
          />
          {q.length > 0 && (
            <Pressable
              onPress={() => setQ("")}
              accessibilityRole="button"
              accessibilityLabel={t("search.clear")}
              hitSlop={6}
              style={[styles.clear, { backgroundColor: theme.border }]}
            >
              <Icon name="x" size={16} color={theme.textSecondary} />
            </Pressable>
          )}
        </View>
        <Pressable onPress={() => goBack()} accessibilityRole="button" hitSlop={8} style={styles.cancel}>
          <ThemedText type="smallBold" style={{ color: theme.tint }}>
            {t("common.cancel")}
          </ThemedText>
        </Pressable>
      </View>
      <FlatList
        data={items}
        keyExtractor={(r) => r.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 24 }]}
        ListHeaderComponent={
          <View style={styles.top}>
            <ThemedText type="footnote" themeColor="textSecondary" style={styles.hint}>
              {t("search.hint")}
            </ThemedText>
            <Group>
              {target === "from" && (
                <Row
                  first
                  icon="locate"
                  iconBg={theme.brandTint}
                  iconColor={theme.tint}
                  title={<ThemedText type="smallBold">{t("common.currentLocation")}</ThemedText>}
                  onPress={() => {
                    setPlace("from", null);
                    goBack();
                  }}
                />
              )}
              <Row
                first={target !== "from"}
                icon="map"
                title={<ThemedText type="smallBold">{t("common.chooseOnMap")}</ThemedText>}
                chevron
                onPress={openMap}
              />
            </Group>
            {items.length > 0 && (
              <ThemedText type="label" themeColor="textTertiary" style={styles.section}>
                {t("search.stops")}
              </ThemedText>
            )}
          </View>
        }
        ListEmptyComponent={
          results.isError ? (
            <ThemedText type="small" themeColor="textSecondary" style={styles.message}>
              {t(errorText(results.error))}
            </ThemedText>
          ) : searched ? (
            <View>
              {google}
              <View style={styles.empty}>
                <View style={[styles.emptyTile, { backgroundColor: theme.brandTint }]}>
                  <Icon name="search" size={30} color={theme.tint} />
                </View>
                <ThemedText type="title3" style={styles.center}>
                  {t("search.noMatch", { q: q.trim() })}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary" style={styles.center}>
                  {t("search.tryOther")}
                </ThemedText>
                <View style={styles.stretch}>
                  <PrimaryButton kind="tint" icon="map" title={t("common.chooseOnMap")} onPress={openMap} />
                </View>
              </View>
            </View>
          ) : null
        }
        ListFooterComponent={items.length > 0 ? google : null}
        renderItem={({ item, index }) => {
          const mode = item.modes[0];
          return (
            <View
              style={[
                styles.result,
                { backgroundColor: theme.surface },
                index === 0 && styles.resultFirst,
                index === items.length - 1 && styles.resultLast,
              ]}
            >
              <Row
                first={index === 0}
                leading={
                  mode ? (
                    <IconTile name={modeIcon(mode, item.id)} bg={legColor(mode, undefined, dark)} fg="#FFFFFF" />
                  ) : (
                    <IconTile name="pin" />
                  )
                }
                title={
                  <ThemedText type="headline" lang="zh" style={styles.semibold} numberOfLines={2}>
                    {item.name}
                  </ThemedText>
                }
                trailing={
                  mode || here ? (
                    <ThemedText type="caption" themeColor="textSecondary" style={styles.semibold}>
                      {mode ? t(`leg.${mode}`) : formatDistance(distanceMeters(here ?? item, item))}
                    </ThemedText>
                  ) : undefined
                }
                onPress={() => {
                  const stop = item.kind === "place" ? {} : { stopId: item.id };
                  setTarget(target, { lat: item.lat, lon: item.lon, label: item.name, ...stop });
                  goBack();
                }}
              />
            </View>
          );
        }}
      />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { textAlign: "center" },
  semibold: { fontWeight: 600 },
  stretch: { alignSelf: "stretch" },
  header: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingBottom: 8 },
  field: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    height: 52,
    borderRadius: Radii.button,
    borderWidth: 2,
    paddingLeft: 14,
    paddingRight: 8,
  },
  input: { flex: 1, fontSize: 17, fontWeight: 500, paddingVertical: 0, paddingHorizontal: 0 },
  clear: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  cancel: { minHeight: 44, justifyContent: "center" },
  list: { paddingHorizontal: 16 },
  top: { gap: 14, paddingTop: 4, paddingBottom: 8 },
  hint: { paddingLeft: 4 },
  google: { gap: 8, paddingTop: 16 },
  section: { paddingLeft: 4, paddingTop: 6 },
  result: { paddingHorizontal: 16, overflow: "hidden" },
  resultFirst: { borderTopLeftRadius: Radii.card, borderTopRightRadius: Radii.card },
  resultLast: { borderBottomLeftRadius: Radii.card, borderBottomRightRadius: Radii.card },
  message: { padding: 16 },
  empty: { alignItems: "center", gap: 12, paddingTop: 36, paddingHorizontal: 12 },
  emptyTile: { width: 72, height: 72, borderRadius: 24, alignItems: "center", justifyContent: "center" },
});
