import type { PlaceInput } from "@twc/contracts";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { useCardSpot } from "@/components/home/spot";
import { Icon, type IconName, modeIcon } from "@/components/icon";
import { ThemedText } from "@/components/themed-text";
import { pressed } from "@/components/ui";
import { useTheme } from "@/hooks/use-theme";
import { leaveSoon, nextPlaces, tripTo } from "@/lib/commute";
import { formatTime, routeName } from "@/lib/format";
import { useLocale, useNow, usePlan } from "@/lib/hooks";
import { deviceLocale } from "@/lib/i18n";
import { missionDone, type Win } from "@/lib/intro";
import { draftToRequest, FREE_PLACES, type SavedPlace, useDraft, useSettings } from "@/lib/store";
import { orderRoutes, usualFor } from "@/lib/usual";

/** Taipei's hour of the day, for which trip is likely next. */
const taipeiHour = (now: number) =>
  Number(new Intl.DateTimeFormat("en", { hour: "numeric", hourCycle: "h23", timeZone: "Asia/Taipei" }).format(now));

/** Where to ask a saved place's trip from: where you are, to about 100 m so GPS jitter does not re-ask. */
function useFrom(here: { lat: number; lon: number } | null): PlaceInput | null {
  const { t } = useTranslation();
  if (!here) return null;
  return {
    lat: Math.round(here.lat * 1000) / 1000,
    lon: Math.round(here.lon * 1000) / 1000,
    label: t("common.currentLocation"),
  };
}

/**
 * The way from here to a saved place, leaving now: the soonest one, and the one the routes screen
 * would lead with (the usual way while it is about as good, lib/usual), so the two agree.
 */
function useTrip(place: SavedPlace | undefined, from: PlaceInput | null) {
  const locale = useLocale();
  const tpassId = useSettings((s) => s.tpassId);
  const usuals = useSettings((s) => s.usuals);
  const bikeShare = useDraft((s) => s.bikeShare);
  const now = useNow(30_000);
  const req = place && from ? tripTo(place, from, { locale, tpassId, bikeShare }) : null;
  const plan = usePlan(req);
  const itineraries = plan.data?.itineraries ?? [];
  const usual = place && from ? usualFor(usuals, place.id, from) : undefined;
  const lead = orderRoutes(itineraries, { now, usualWay: usual?.way, furtherId: plan.data?.usualFurther }).rows[0];
  return { soon: leaveSoon(itineraries, now), lead, loading: plan.isLoading, now };
}

/**
 * Open the routes from where you are to a place, leaving now. The planner holds the same trip, so
 * the rider can change it from the results. A saved place's trip is noted, so Home learns which place
 * comes next at this time of day.
 */
export function goTo(place: PlaceInput, currentLabel: string, savedId?: string) {
  if (savedId) useSettings.getState().noteTrip(savedId, taipeiHour(Date.now()));
  const draft = useDraft.getState();
  draft.loadTrip(null, [], place);
  draft.setTime(null);
  draft.setArriveBy(false);
  const { lastPosition, tpassId, locale } = useSettings.getState();
  const current = lastPosition ? { ...lastPosition, label: currentLabel } : null;
  const req = draftToRequest(useDraft.getState(), current, { locale: locale ?? deviceLocale(), tpassId });
  // With no start known (no location yet) the routes screen asks where from.
  useDraft.getState().submit(req);
  router.push("/results");
}

/** Move one of the rider's places, in search (`id`), or add one; past the free places, open Pro instead. */
export function choosePlace(id?: string) {
  if (!id && useSettings.getState().savedPlaces.length >= FREE_PLACES)
    return router.push({ pathname: "/pro", params: { from: "places" } });
  router.push({ pathname: "/search", params: { target: `save:${id ?? "new"}` } });
}

/** The first letter of a place's name, for its round button: "宿" for 宿舍, "L" for Lab. */
const initial = (name: string) => Array.from(name.trim())[0]?.toUpperCase() ?? "·";

/**
 * The rider's places (up to three, named their way) as big round buttons, each with how long the trip
 * there takes right now, then Add while there is room and Edit once there are places. Edit, or a long
 * press, opens the places page to rename or move them.
 */
export function PlaceButtons({
  here,
  before,
  compact,
}: {
  here: { lat: number; lon: number } | null;
  /** Runs before any button navigates: the profile sheet closes itself first. */
  before?: () => void;
  /**
   * On the map's sheet: one group in the middle with a single button after the places, Add while
   * there is room and Edit once the row is full. Until then a long press on a place edits.
   */
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const saved = useSettings((s) => s.savedPlaces);
  const from = useFrom(here);
  const room = saved.length < FREE_PLACES;
  const alone = compact && saved.length === 0;
  return (
    <View
      style={[
        styles.buttons,
        compact ? room && styles.buttonsCenter : saved.length < FREE_PLACES - 1 && styles.buttonsStart,
      ]}
    >
      {saved.map((place) => (
        <PlaceButton key={place.id} place={place} from={from} before={before} />
      ))}
      {room && (
        <RoundPlace
          icon="plus"
          label={alone ? t("home.addPlace") : t("home.add")}
          wide={alone}
          outline
          onPress={() => {
            before?.();
            choosePlace();
          }}
          a11y={t("home.addPlace")}
        />
      )}
      {saved.length > 0 && !(compact && room) && (
        <RoundPlace
          icon="tune"
          label={t("home.edit")}
          outline
          onPress={() => {
            before?.();
            router.push("/places");
          }}
          a11y={t("home.editPlaces")}
        />
      )}
    </View>
  );
}

function PlaceButton({ place, from, before }: { place: SavedPlace; from: PlaceInput | null; before?: () => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { lead, now } = useTrip(place, from);
  const minutes = lead ? Math.max(1, Math.round((Date.parse(lead.itinerary.end) - now) / 60_000)) : null;
  // The usual way's first ride, as a sign beside the minutes, while the usual way is what leads.
  const ride = lead?.tag === "usual" ? lead.itinerary.legs.find((l) => l.mode !== "WALK") : undefined;
  return (
    <RoundPlace
      initial={initial(place.name)}
      label={place.name}
      onPress={() => {
        // In the intro, the tap shows how far the place is and stays on Home.
        const win: Win =
          minutes === null
            ? { key: "intro.win.placeSoon", values: { place: place.name } }
            : { key: "intro.win.place", values: { minutes, place: place.name } };
        if (missionDone("place", win)) return;
        before?.();
        // Under the name the rider gave it, which is what the routes screen shows.
        goTo(
          { lat: place.lat, lon: place.lon, stopId: place.stopId, label: place.name },
          t("common.currentLocation"),
          place.id,
        );
      }}
      onLongPress={() => {
        before?.();
        router.push("/places");
      }}
      a11y={t("home.goTo", { place: place.name })}
    >
      <View style={styles.minutes}>
        {ride && <Icon name={modeIcon(ride.mode, ride.route?.id)} size={14} color={theme.success} />}
        <ThemedText type="caption" style={[styles.bold, { color: theme.success }]}>
          {minutes === null ? " " : t("home.minutes", { count: minutes })}
        </ThemedText>
      </View>
    </RoundPlace>
  );
}

function RoundPlace({
  icon,
  initial: letter,
  label,
  wide,
  outline,
  onPress,
  onLongPress,
  a11y,
  children,
}: {
  icon?: IconName;
  /** A letter in place of the icon: a saved place's first. */
  initial?: string;
  label: string;
  /** Room for a longer label, for a button alone in its row. */
  wide?: boolean;
  outline?: boolean;
  onPress: () => void;
  onLongPress?: () => void;
  a11y: string;
  children?: React.ReactNode;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      style={({ pressed: down }) => [styles.round, wide && styles.roundWide, down && pressed]}
    >
      <View
        style={[
          styles.roundFace,
          outline
            ? { borderColor: theme.textTertiary, borderWidth: 2, backgroundColor: theme.surface }
            : { backgroundColor: theme.brandTint },
        ]}
      >
        {icon ? (
          <Icon name={icon} size={24} color={outline ? theme.textSecondary : theme.brandOnTint} />
        ) : (
          <ThemedText style={[styles.initial, { color: theme.brandOnTint }]}>{letter}</ThemedText>
        )}
      </View>
      <ThemedText type="smallBold" numberOfLines={1} style={!wide && styles.roundLabel}>
        {label}
      </ThemedText>
      {children}
    </Pressable>
  );
}

/**
 * The next trip, big: "Leave in 4 min" for the place the rider most likely heads to now, its first
 * ride and when they arrive, and Go. Swipe for the other places. With no place to go to yet, it asks
 * the rider to add one.
 */
export function NextTrips({ here }: { here: { lat: number; lon: number } | null }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const saved = useSettings((s) => s.savedPlaces);
  const trips = useSettings((s) => s.placeTrips);
  const from = useFrom(here);
  const now = useNow(60_000);
  const places = nextPlaces(saved, trips, taipeiHour(now), here);
  const cardWidth = width - 32;
  // The intro's target while it asks for a first place (lib/intro).
  const { card: addCard, button: addButton } = useCardSpot("savePlace", places.length === 0);

  // Nothing to show a trip to: offer to add a place while there is room.
  if (places.length === 0 && saved.length >= FREE_PLACES) return null;
  if (places.length === 0)
    return (
      <View ref={addCard} collapsable={false} style={[styles.hero, { backgroundColor: theme.tint }]}>
        <ThemedText type="label" style={styles.heroKicker}>
          {t("home.nextTrip")}
        </ThemedText>
        <ThemedText type="subtitle" style={styles.onInk}>
          {t("home.addPlacesTitle")}
        </ThemedText>
        <ThemedText type="small" style={styles.heroLine}>
          {t("home.addPlacesBody")}
        </ThemedText>
        <View style={styles.heroActions}>
          <View ref={addButton} collapsable={false}>
            <HeroButton label={t("home.addPlace")} icon="plus" onPress={() => choosePlace()} />
          </View>
        </View>
      </View>
    );

  return (
    <ScrollView
      horizontal
      pagingEnabled
      snapToInterval={cardWidth + 12}
      decelerationRate="fast"
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.heroRow}
    >
      {places.map((place, i) => (
        <HeroCard key={place.id} place={place} from={from} width={cardWidth} page={i} pages={places.length} />
      ))}
    </ScrollView>
  );
}

function HeroCard({
  place,
  from,
  width,
  page,
  pages,
}: {
  place: SavedPlace;
  from: PlaceInput | null;
  width: number;
  page: number;
  pages: number;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const locale = useLocale();
  const { soon, loading } = useTrip(place, from);
  const ride = soon?.ride;
  const rideName = ride?.route ? routeName(ride.route.shortName, ride.route.shortNameEn, locale) : undefined;
  const title = soon
    ? soon.leaveInMinutes === 0
      ? t("home.leaveNow")
      : t("home.leaveIn", { count: soon.leaveInMinutes })
    : loading || !from
      ? t("common.loading")
      : t("home.noTrip");
  const covered = soon?.itinerary.tpass?.coverage === "covered";
  // The intro's Go target: the first card, the one on screen (lib/intro).
  const { card: goCard, button: goButton } = useCardSpot("go", page === 0);
  return (
    <View ref={goCard} collapsable={false} style={[styles.hero, { width, backgroundColor: theme.tint }]}>
      <View style={styles.heroTop}>
        <ThemedText type="label" style={[styles.heroKicker, styles.flex]}>
          {t("home.nextTo", { place: place.name })}
        </ThemedText>
        {pages > 1 && (
          <View style={styles.dots}>
            {Array.from({ length: pages }, (_, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: one dot per page, in order.
              <View key={i} style={[styles.dot, { backgroundColor: i === page ? "#FFFFFF" : "#6B7E99" }]} />
            ))}
          </View>
        )}
      </View>
      <ThemedText style={styles.heroTitle} numberOfLines={1}>
        {title}
      </ThemedText>
      {soon && (
        <ThemedText type="small" style={styles.heroLine} lang="zh" numberOfLines={1}>
          {[
            ride && ride.mode !== "WALK" ? [t(`leg.${ride.mode}`), rideName].filter(Boolean).join(" ") : t("leg.WALK"),
            t("home.arriveAt", { time: formatTime(soon.arrive, locale) }),
          ].join(" · ")}
        </ThemedText>
      )}
      <View style={styles.heroBottom}>
        {covered ? (
          <View style={[styles.tpass, { backgroundColor: theme.inkSoft }]}>
            <ThemedText type="caption" style={[styles.bold, styles.onInk]}>
              {t("home.tpassCovered")}
            </ThemedText>
          </View>
        ) : (
          <View />
        )}
        <Pressable
          ref={goButton}
          onPress={() => {
            missionDone("go");
            goTo(place, t("common.currentLocation"), place.id);
          }}
          accessibilityRole="button"
          accessibilityLabel={t("home.goTo", { place: place.name })}
          style={({ pressed: down }) => [styles.go, down && pressed]}
        >
          <ThemedText type="headline" style={{ color: theme.tint }}>
            {t("home.go")}
          </ThemedText>
        </Pressable>
      </View>
    </View>
  );
}

function HeroButton({ label, icon, onPress }: { label: string; icon: IconName; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed: down }) => [styles.heroButton, down && pressed]}
    >
      <Icon name={icon} size={18} color={theme.tint} />
      <ThemedText type="smallBold" style={{ color: theme.tint }}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bold: { fontWeight: 700 },
  onInk: { color: "#FFFFFF" },
  buttons: { flexDirection: "row", justifyContent: "space-between" },
  minutes: { flexDirection: "row", alignItems: "center", gap: 3 },
  // With one or no places the buttons sit together on the left instead of spreading apart.
  buttonsStart: { justifyContent: "flex-start", gap: 16 },
  // On the map's sheet, while there is room for another place, they sit together in the middle.
  buttonsCenter: { justifyContent: "center", gap: 16 },
  round: { alignItems: "center", gap: 4, width: 76 },
  roundWide: { width: 160 },
  roundLabel: { maxWidth: 76 },
  initial: { fontSize: 24, lineHeight: 30, fontWeight: 800 },
  roundFace: { width: 56, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center" },
  heroRow: { gap: 12 },
  hero: { borderRadius: 24, padding: 20, gap: 6 },
  heroTop: { flexDirection: "row", alignItems: "center" },
  heroKicker: { color: "#C9D3E0", letterSpacing: 0.6 },
  heroTitle: { color: "#FFFFFF", fontSize: 32, lineHeight: 38, fontWeight: 800 },
  heroLine: { color: "#E6ECF5" },
  heroBottom: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 8 },
  heroActions: { flexDirection: "row", gap: 10, marginTop: 10 },
  heroButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 48,
    borderRadius: 24,
    paddingHorizontal: 18,
    backgroundColor: "#FFFFFF",
  },
  tpass: { borderRadius: 14, paddingHorizontal: 12, paddingVertical: 5 },
  go: {
    minWidth: 96,
    minHeight: 52,
    borderRadius: 26,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  dots: { flexDirection: "row", gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
