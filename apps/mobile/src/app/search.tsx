import type { LegMode } from "@twc/contracts";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  FlatList,
  Keyboard,
  type LayoutChangeEvent,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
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
 * top edge down (on Android its reported height leaves out the bar under it). The height moves
 * with the keyboard instead of jumping to where it will be; `up` says whether the keyboard is out.
 */
function useKeyboard() {
  const { height: screen } = useWindowDimensions();
  const height = useSharedValue(0);
  const [up, setUp] = useState(false);
  useEffect(() => {
    const move = (to: number) => {
      setUp(to > 0);
      // Each system's own keyboard motion (iOS: its spring; Android: 285 ms on its emphasized curve).
      height.value =
        Platform.OS === "ios"
          ? withSpring(to, { mass: 3, stiffness: 1000, damping: 500, overshootClamping: true })
          : withTiming(to, { duration: 285, easing: Easing.bezier(0.2, 0, 0, 1) });
    };
    const show = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow", (e) =>
      move(Math.max(e.endCoordinates.height, screen - e.endCoordinates.screenY)),
    );
    const hide = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide", () => move(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, [screen, height]);
  return { height, up };
}

/**
 * Place search, as a sheet over the screen it was opened from. The field sits on the keyboard and the
 * list grows up from it, so the best match is the row next to the thumb (and the keyboard's search
 * key). Before typing: the places picked lately, and the rider's own places as chips.
 *
 * The sheet is only as tall as what it holds, so it comes down with the keyboard. A pull down lets
 * the keyboard go, and a further one closes the sheet; a pull up brings the keyboard back. The handle
 * does the same on a tap. A list too long to fit scrolls instead of moving the sheet.
 *
 * `next` makes it the start of a trip (Home's "Where to?"): the start is where the rider is unless
 * the From chip changes it, and picking the destination shows the routes at once ("routes" replaces
 * this sheet with them, "back" returns to the routes already open). Without it, the pick fills
 * `target` and goes back: a field of the planner, or one of the rider's saved places.
 */
export default function SearchScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const dark = useColorScheme() === "dark";
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboard();
  const reduced = useReducedMotion();
  const [input, setInput] = useState<TextInput | null>(null);
  // How far a drag has pulled the sheet down, and how tall the sheet is.
  const pulled = useSharedValue(0);
  const tall = useSharedValue(0);
  // Whether the list is longer than its room: then it scrolls, and a drag on it is not the sheet's.
  const [scrolls, setScrolls] = useState(false);
  const sizes = useRef({ box: 0, content: 0 });
  const measure = (next: { box?: number; content?: number }) => {
    Object.assign(sizes.current, next);
    setScrolls(sizes.current.content > sizes.current.box + 1);
  };
  const body = {
    onLayout: (e: LayoutChangeEvent) => measure({ box: e.nativeEvent.layout.height }),
    onContentSizeChange: (_: number, height: number) => measure({ content: height }),
    scrollEnabled: scrolls,
    bounces: false,
    overScrollMode: "never" as const,
    keyboardShouldPersistTaps: "handled" as const,
  };
  const locale = useLocale();
  const { target: first = "to", next } = useLocalSearchParams<{ target?: PlaceTarget; next?: "routes" | "back" }>();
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
  const trip = !!next && (target === "to" || target === "from");
  const openMap = () => router.push({ pathname: "/pick", params: { target } });
  // The start: the place chosen, else where the rider is; with neither known, the chip asks.
  const fromLabel = from?.label ?? (here ? t("common.currentLocation") : t("plan.fromPlaceholder"));

  const lower = () => Keyboard.dismiss();
  // Android keeps the field focused when its keyboard is put away, and a focused field asks for none.
  const raise = () => {
    input?.blur();
    input?.focus();
  };
  // Whether this drag has chosen its way yet: the first move down or up decides what it does.
  const started = useSharedValue(false);
  // One per part of the sheet: a gesture belongs to a single view.
  const drag = (on = true) =>
    Gesture.Pan()
      .enabled(on)
      // Vertical drags only, so taps reach the rows and the chips still scroll sideways.
      .activeOffsetY([-10, 10])
      .failOffsetX([-16, 16])
      .onStart(() => {
        started.value = false;
      })
      .onChange((e) => {
        if (!started.value && e.translationY !== 0) {
          started.value = true;
          const out = keyboard.height.value > 0;
          if (e.translationY > 0 && out) scheduleOnRN(lower);
          if (e.translationY < 0 && !out) scheduleOnRN(raise);
        }
        pulled.value = Math.max(0, e.translationY);
      })
      .onEnd((e) => {
        // Where the fling would carry the sheet: past half its height, it closes.
        if (tall.value > 0 && pulled.value + e.velocityY * 0.2 > tall.value / 2) {
          pulled.value = withTiming(tall.value, { duration: 200, easing: Easing.out(Easing.quad) }, (done) => {
            // Marked as a worklet by hand: the React Compiler lifts this function out of the gesture,
            // and out there the plugin no longer makes it one.
            "worklet";
            if (done) scheduleOnRN(goBack);
          });
        } else {
          pulled.value = withSpring(0, {
            damping: 26,
            stiffness: 260,
            velocity: e.velocityY,
            overshootClamping: reduced,
          });
        }
      });
  const bottom = insets.bottom;
  const lift = useAnimatedStyle(() => ({
    paddingBottom: Math.max(keyboard.height.value, bottom) + 8,
    transform: [{ translateY: pulled.value }],
  }));
  // What is behind comes back into the light as the sheet is pulled away.
  const dim = useAnimatedStyle(() => ({ opacity: tall.value > 0 ? 1 - Math.min(1, pulled.value / tall.value) : 1 }));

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
    if (next && target !== first) {
      setTargetNow(first);
      setQ("");
      return;
    }
    if (next) submitDraft(t("common.currentLocation"));
    if (next === "routes") router.replace("/results");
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
    <View style={[styles.root, { paddingTop: insets.top + 100 - Radii.sheet }]}>
      {/* What was behind stays in view above the sheet; a tap there closes it. */}
      <Animated.View style={[StyleSheet.absoluteFill, dim]}>
        <Pressable
          onPress={() => goBack()}
          accessibilityRole="button"
          accessibilityLabel={t("common.cancel")}
          style={styles.above}
        />
      </Animated.View>
      <Animated.View
        onLayout={(e) => {
          tall.value = e.nativeEvent.layout.height;
        }}
        style={[styles.sheet, { backgroundColor: theme.sheet, borderColor: theme.cardEdge }, lift]}
      >
        <GestureDetector gesture={drag()}>
          <View style={styles.part}>
            <Pressable
              onPress={keyboard.up ? lower : raise}
              accessibilityRole="button"
              accessibilityLabel={t(keyboard.up ? "search.hideKeyboard" : "search.showKeyboard")}
              hitSlop={{ bottom: 10 }}
              style={styles.handle}
            >
              <View style={[styles.grabber, { backgroundColor: theme.textTertiary }]} />
            </Pressable>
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
          </View>
        </GestureDetector>

        <GestureDetector gesture={drag(!scrolls)}>
          <View style={styles.shrink}>
            {results.isError && typed ? (
              <ThemedText type="small" themeColor="textSecondary" style={styles.message}>
                {t(errorText(results.error))}
              </ThemedText>
            ) : searched && items.length === 0 ? (
              <ScrollView {...body} style={styles.hug} contentContainerStyle={styles.empty}>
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
                {...body}
                inverted
                style={styles.hug}
                data={items}
                keyExtractor={(item) => item.key}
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
          </View>
        </GestureDetector>

        <GestureDetector gesture={drag()}>
          <View style={styles.part}>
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
                ref={setInput}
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
        </GestureDetector>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: "flex-end" },
  flexShrink: { flexShrink: 1 },
  center: { textAlign: "center" },
  stretch: { alignSelf: "stretch" },
  above: { flex: 1, backgroundColor: "rgba(17, 24, 39, 0.28)" },
  // No taller than what it holds, and no taller than the room under the strip left above it.
  // A hair wider than the screen too: its side pixels are soft, and the dimmed screen showed through.
  sheet: {
    flexShrink: 1,
    marginHorizontal: -1,
    paddingHorizontal: 1,
    borderTopLeftRadius: Radii.sheet,
    borderTopRightRadius: Radii.sheet,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  part: { gap: 8 },
  shrink: { flexShrink: 1 },
  hug: { flexGrow: 0 },
  handle: { alignSelf: "center", width: 120, height: 28, alignItems: "center", justifyContent: "center" },
  grabber: { width: 36, height: 5, borderRadius: 3, opacity: 0.35 },
  fromRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16 },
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
