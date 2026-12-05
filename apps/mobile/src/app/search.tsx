import type { LegMode } from "@twc/contracts";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  FlatList,
  Keyboard,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { goBack, PrimaryButton } from "@/components/form";
import { Icon, modeIcon } from "@/components/icon";
import { ThemedText } from "@/components/themed-text";
import { IconTile, pressed } from "@/components/ui";
import { Radii } from "@/constants/theme";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useTheme } from "@/hooks/use-theme";
import { errorText } from "@/lib/api";
import { formatDistance } from "@/lib/format";
import { distanceMeters } from "@/lib/geo";
import { useLocale, useSearch } from "@/lib/hooks";
import { legColor } from "@/lib/modes";
import { placesFirst } from "@/lib/search-order";
import { type PlaceTarget, type RecentPlace, setTarget, useDraft, useSettings } from "@/lib/store";
import { submitDraft } from "@/lib/trip";

/** A row of the list: a search result, a place picked before, or (for the start) where the rider is. */
type Item = { key: string; place: RecentPlace | null; name: string; kind: "result" | "recent" | "here" };

/**
 * How much of the screen the keyboard covers, so the field can sit right on it: from the keyboard's
 * top edge down (on Android its reported height leaves out the bar under it).
 */
function useKeyboardHeight() {
  const { height: screen } = useWindowDimensions();
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow", (e) =>
      setHeight(Math.max(e.endCoordinates.height, screen - e.endCoordinates.screenY)),
    );
    const hide = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide", () =>
      setHeight(0),
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, [screen]);
  return height;
}

/**
 * Place search, as a sheet over the screen it was opened from. The field sits on the keyboard and the
 * list grows up from it, so the best match is the row next to the thumb (and the keyboard's search
 * key). Before typing: the places picked lately, and the rider's own places as chips.
 *
 * `then` makes it the start of a trip (Home's "Where to?"): the start is where the rider is unless
 * the From chip changes it, and picking the destination shows the routes at once ("routes" replaces
 * this sheet with them, "back" returns to the routes already open). Without it, the pick fills
 * `target` and goes back: a field of the planner, or one of the rider's saved places.
 */
export default function SearchScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const dark = useColorScheme() === "dark";
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  const locale = useLocale();
  const { target: first = "to", then } = useLocalSearchParams<{ target?: PlaceTarget; then?: "routes" | "back" }>();
  // Inside a trip's sheet the From chip turns the same field to the start, and back.
  const [target, setTargetNow] = useState<PlaceTarget>(first);
  const from = useDraft((s) => s.from);
  const setPlace = useDraft((s) => s.setPlace);
  const saved = useSettings((s) => s.savedPlaces);
  const recents = useSettings((s) => s.recentPlaces);
  const addRecentPlace = useSettings((s) => s.addRecentPlace);
  const [q, setQ] = useState("");
  // Where the home screen last saw the rider (rounded to ~100 m): enough to rank and measure places.
  const here = useSettings((s) => s.lastPosition);
  const results = useSearch(q, locale, here);
  const typed = q.trim().length >= 2;
  const searched = typed && results.isSuccess && !results.isPlaceholderData;
  const trip = !!then && (target === "to" || target === "from");
  const openMap = () => router.push({ pathname: "/pick", params: { target } });
  // The start: the place chosen, else where the rider is; with neither known, the chip asks.
  const fromLabel = from?.label ?? (here ? t("common.currentLocation") : t("plan.fromPlaceholder"));

  // Nearest the field first: the best match, or the place picked last.
  const items: Item[] = typed
    ? placesFirst(results.data?.results ?? []).map((r) => ({
        key: r.id,
        name: r.name,
        kind: "result",
        place: {
          lat: r.lat,
          lon: r.lon,
          label: r.name,
          ...(r.kind === "place" ? {} : { stopId: r.id }),
          ...(r.modes[0] ? { mode: r.modes[0] } : {}),
        },
      }))
    : [
        ...(trip && target === "from" && here
          ? [{ key: "here", name: t("common.currentLocation"), kind: "here", place: null } as Item]
          : []),
        ...recents.map((p, i) => ({ key: `recent-${i}`, name: p.label ?? "", kind: "recent", place: p }) as Item),
      ];

  /** Fill the target with a place (null = where the rider is), then go where this search was opened for. */
  const choose = (place: RecentPlace | null) => {
    if (place) {
      const { mode: _mode, ...input } = place;
      setTarget(target, input);
      // The rider's own places are a tap away already: only other picks are worth remembering.
      const own = saved.some((p) => p.lat === place.lat && p.lon === place.lon);
      if (!own && !target.startsWith("save:")) addRecentPlace(place);
    } else setPlace("from", null);
    // The start was picked inside the destination's sheet: back to "Where to?".
    if (then && target !== first) {
      setTargetNow(first);
      setQ("");
      return;
    }
    if (then) submitDraft(t("common.currentLocation"));
    if (then === "routes") router.replace("/results");
    else goBack();
  };

  // Places that aren't stops: search them in Google Maps (no key, no cost), and the rider shares the
  // one they pick back to us, which makes it the destination. Only for the destination, as a share
  // always is.
  const google =
    searched && target === "to" ? (
      <View style={styles.google}>
        <Pressable
          onPress={() =>
            Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q.trim())}`)
          }
          accessibilityRole="button"
          style={({ pressed: down }) => [styles.row, down && pressed]}
        >
          <IconTile name="search" size={40} />
          <View style={styles.rowText}>
            <ThemedText type="headline" lang="zh" numberOfLines={1}>
              {q.trim()}
            </ThemedText>
            <ThemedText type="footnote" themeColor="textSecondary" numberOfLines={1}>
              {t("search.inGoogleMaps")}
            </ThemedText>
          </View>
          <Icon name="chevron" size={16} color={theme.icon} />
        </Pressable>
        <ThemedText type="footnote" themeColor="textSecondary" style={styles.inset}>
          {t("search.shareBack")}
        </ThemedText>
      </View>
    ) : null;

  // "Recent" only over places picked before: "Current location" alone is not one.
  const label = typed ? (items.length > 0 ? t("search.stops") : null) : recents.length > 0 ? t("search.recent") : null;

  return (
    <View style={styles.flex}>
      {/* What was behind stays in view above the sheet; a tap there closes it. */}
      <Pressable
        onPress={() => goBack()}
        accessibilityRole="button"
        accessibilityLabel={t("common.cancel")}
        style={[styles.above, { height: insets.top + 100 }]}
      />
      <View
        style={[
          styles.sheet,
          { backgroundColor: theme.sheet, borderColor: theme.cardEdge },
          { paddingBottom: Math.max(keyboard, insets.bottom) + 8 },
        ]}
      >
        <View style={[styles.grabber, { backgroundColor: theme.textTertiary }]} />
        {trip && target === "to" && (
          <View style={styles.fromRow}>
            <ThemedText type="footnote" themeColor="textSecondary">
              {t("common.from")}
            </ThemedText>
            <Pressable
              onPress={() => {
                setTargetNow("from");
                setQ("");
              }}
              accessibilityRole="button"
              accessibilityLabel={`${t("common.from")}: ${fromLabel}`}
              style={({ pressed: down }) => [styles.fromChip, { backgroundColor: theme.fill }, down && pressed]}
            >
              <Icon name="locate" size={18} color={theme.text} />
              <ThemedText
                type="smallBold"
                lang="zh"
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}
                style={styles.flexShrink}
              >
                {fromLabel}
              </ThemedText>
              <Icon name="chevronDown" size={18} color={theme.text} />
            </Pressable>
            <Pressable
              onPress={openMap}
              accessibilityRole="button"
              accessibilityLabel={t("common.chooseOnMap")}
              style={({ pressed: down }) => [styles.round, { backgroundColor: theme.fill }, down && pressed]}
            >
              <Icon name="map" size={20} color={theme.text} />
            </Pressable>
          </View>
        )}

        {results.isError && typed ? (
          <ThemedText type="small" themeColor="textSecondary" style={[styles.flex, styles.message]}>
            {t(errorText(results.error))}
          </ThemedText>
        ) : searched && items.length === 0 ? (
          <ScrollView style={styles.flex} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.empty}>
            <ThemedText type="title3" style={styles.center}>
              {t("search.noMatch", { q: q.trim() })}
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary" style={styles.center}>
              {t("search.tryOther")}
            </ThemedText>
            <View style={styles.stretch}>
              <PrimaryButton kind="tint" icon="map" title={t("common.chooseOnMap")} onPress={openMap} />
            </View>
            {google}
          </ScrollView>
        ) : (
          <FlatList
            inverted
            style={styles.flex}
            data={items}
            keyExtractor={(item) => item.key}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.list}
            // The far end of the list, away from the field: what it is a list of, and the ways out.
            ListFooterComponent={
              <View style={styles.far}>
                {!typed && (
                  <ThemedText type="footnote" themeColor="textSecondary" style={styles.inset}>
                    {t("search.hint")}
                  </ThemedText>
                )}
                {!trip && (
                  <Pressable
                    onPress={openMap}
                    accessibilityRole="button"
                    style={({ pressed: down }) => [styles.row, down && pressed]}
                  >
                    <IconTile name="map" size={40} />
                    <ThemedText type="headline" style={styles.rowText}>
                      {t("common.chooseOnMap")}
                    </ThemedText>
                    <Icon name="chevron" size={16} color={theme.icon} />
                  </Pressable>
                )}
                {google}
                {label && (
                  <ThemedText type="label" themeColor="textTertiary" style={styles.inset}>
                    {label}
                  </ThemedText>
                )}
              </View>
            }
            renderItem={({ item, index }) => {
              const mode: LegMode | undefined = item.place?.mode;
              const best = typed && index === 0;
              const sub =
                item.kind === "here"
                  ? null
                  : mode
                    ? t(`leg.${mode}`)
                    : here && item.place
                      ? formatDistance(distanceMeters(here, item.place))
                      : null;
              return (
                <Pressable
                  onPress={() => choose(item.place)}
                  accessibilityRole="button"
                  style={({ pressed: down }) => [
                    styles.row,
                    (best || item.kind === "here") && { backgroundColor: theme.brandTint },
                    down && pressed,
                  ]}
                >
                  {item.kind === "recent" ? (
                    <IconTile name="history" size={40} />
                  ) : item.kind === "here" ? (
                    <IconTile name="locate" size={40} bg={theme.surface} fg={theme.tint} />
                  ) : mode ? (
                    <IconTile
                      name={modeIcon(mode, item.place?.stopId)}
                      size={40}
                      bg={legColor(mode, undefined, dark)}
                      fg="#FFFFFF"
                    />
                  ) : (
                    <IconTile name="pin" size={40} />
                  )}
                  <View style={styles.rowText}>
                    <ThemedText type="headline" lang="zh" numberOfLines={2}>
                      {item.name}
                    </ThemedText>
                    {sub && (
                      <ThemedText type="footnote" themeColor="textSecondary" numberOfLines={1}>
                        {sub}
                      </ThemedText>
                    )}
                  </View>
                  {best && <Icon name="enter" size={20} color={theme.tint} />}
                </Pressable>
              );
            }}
          />
        )}

        {trip && !typed && saved.length > 0 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            style={styles.chipsRow}
            contentContainerStyle={styles.chips}
          >
            {saved.map((place) => (
              <Pressable
                key={place.id}
                onPress={() => choose({ lat: place.lat, lon: place.lon, label: place.name, stopId: place.stopId })}
                accessibilityRole="button"
                accessibilityLabel={place.name}
                style={({ pressed: down }) => [styles.chip, { backgroundColor: theme.fill }, down && pressed]}
              >
                <View style={[styles.initial, { backgroundColor: theme.brandTint }]}>
                  <ThemedText type="smallBold" style={{ color: theme.brandOnTint }}>
                    {Array.from(place.name.trim())[0]?.toUpperCase() ?? "·"}
                  </ThemedText>
                </View>
                <ThemedText type="smallBold" lang="zh" numberOfLines={1}>
                  {place.name}
                </ThemedText>
              </Pressable>
            ))}
          </ScrollView>
        )}

        <View style={[styles.field, { backgroundColor: theme.surface, borderColor: theme.tint }]}>
          <Icon name="search" size={20} color={theme.textSecondary} />
          <TextInput
            autoFocus
            value={q}
            onChangeText={setQ}
            placeholder={
              target === "from"
                ? t("plan.fromPlaceholder")
                : target === "to"
                  ? t("plan.toPlaceholder")
                  : t("common.search")
            }
            placeholderTextColor={theme.textTertiary}
            style={[styles.input, { color: theme.text }]}
            returnKeyType="search"
            onSubmitEditing={() => typed && items[0] && choose(items[0].place)}
            submitBehavior="submit"
            accessibilityLabel={t("common.search")}
          />
          {q.length > 0 && (
            <Pressable
              onPress={() => setQ("")}
              accessibilityRole="button"
              accessibilityLabel={t("search.clear")}
              style={styles.clear}
            >
              <View style={[styles.clearDisc, { backgroundColor: theme.border }]}>
                <Icon name="x" size={14} color={theme.textSecondary} />
              </View>
            </Pressable>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  flexShrink: { flexShrink: 1 },
  center: { textAlign: "center" },
  stretch: { alignSelf: "stretch" },
  above: { backgroundColor: "rgba(17, 24, 39, 0.28)" },
  sheet: {
    flex: 1,
    marginTop: -Radii.sheet,
    borderTopLeftRadius: Radii.sheet,
    borderTopRightRadius: Radii.sheet,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 8,
    gap: 8,
  },
  grabber: { alignSelf: "center", width: 36, height: 5, borderRadius: 3, opacity: 0.35 },
  fromRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingTop: 6 },
  fromChip: {
    flexShrink: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 48,
    borderRadius: 24,
    paddingHorizontal: 14,
  },
  round: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  list: { paddingHorizontal: 8, gap: 4 },
  far: { gap: 8, paddingBottom: 4 },
  inset: { paddingHorizontal: 8 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 60,
    borderRadius: 16,
    paddingHorizontal: 8,
    paddingVertical: 8,
  },
  rowText: { flex: 1, gap: 1 },
  google: { gap: 4 },
  message: { padding: 16 },
  empty: { flexGrow: 1, justifyContent: "flex-end", gap: 12, paddingHorizontal: 16, paddingBottom: 8 },
  chipsRow: { flexGrow: 0 },
  chips: { gap: 8, paddingHorizontal: 16 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 48,
    borderRadius: 24,
    paddingLeft: 8,
    paddingRight: 14,
  },
  initial: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  field: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    height: 56,
    marginHorizontal: 16,
    borderRadius: Radii.button,
    borderWidth: 2,
    paddingLeft: 14,
  },
  input: { flex: 1, fontSize: 17, fontWeight: 500, paddingVertical: 0, paddingHorizontal: 0 },
  clear: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  clearDisc: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center" },
});
