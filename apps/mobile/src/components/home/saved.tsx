import type { PlaceInput } from "@twc/contracts";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { Icon } from "@/components/icon";
import { ThemedText } from "@/components/themed-text";
import { pressed } from "@/components/ui";
import { useTheme } from "@/hooks/use-theme";
import { leaveSoon, nextPlaces, tripTo } from "@/lib/commute";
import { formatTime, routeName } from "@/lib/format";
import { useLocale, useNow, usePlan } from "@/lib/hooks";
import { deviceLocale } from "@/lib/i18n";
import { draftToRequest, SAVED_KINDS, type SavedKind, useDraft, useSettings } from "@/lib/store";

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

/** The soonest way from here to a saved place, leaving now. */
function useTrip(place: PlaceInput | undefined, from: PlaceInput | null) {
  const locale = useLocale();
  const tpassId = useSettings((s) => s.tpassId);
  const bikeShare = useDraft((s) => s.bikeShare);
  const now = useNow(30_000);
  const req = place && from ? tripTo(place, from, { locale, tpassId, bikeShare }) : null;
  const plan = usePlan(req);
  return { soon: leaveSoon(plan.data?.itineraries ?? [], now), loading: plan.isLoading, now };
}

/**
 * Open the routes from where you are to a place, leaving now. The planner holds the same trip, so
 * the rider can change it from the results.
 */
export function goTo(place: PlaceInput, currentLabel: string) {
  const draft = useDraft.getState();
  draft.loadTrip(null, [], place);
  draft.setTime(null);
  draft.setArriveBy(false);
  const { lastPosition, tpassId, locale } = useSettings.getState();
  const current = lastPosition ? { ...lastPosition, label: currentLabel } : null;
  const req = draftToRequest(useDraft.getState(), current, { locale: locale ?? deviceLocale(), tpassId });
  if (!req) return router.push("/plan");
  useDraft.getState().submit(req);
  router.push("/results");
}

/** Choose (or change) one of the rider's places in search. */
export const choosePlace = (kind: SavedKind) =>
  router.push({ pathname: "/search", params: { target: `save:${kind}` } });

/**
 * The rider's places as four big round buttons (Home, Work, School, Add), each with how long the
 * trip there takes right now. An empty one opens search to set it.
 */
export function PlaceButtons({ here }: { here: { lat: number; lon: number } | null }) {
  const { t } = useTranslation();
  const saved = useSettings((s) => s.savedPlaces);
  const from = useFrom(here);
  return (
    <View style={styles.buttons}>
      {SAVED_KINDS.map((kind) => (
        <PlaceButton key={kind} kind={kind} place={saved[kind]} from={from} />
      ))}
      <RoundPlace
        icon="plus"
        label={t("home.edit")}
        outline
        onPress={() => router.push("/settings")}
        a11y={t("home.editPlaces")}
      />
    </View>
  );
}

function PlaceButton({
  kind,
  place,
  from,
}: {
  kind: SavedKind;
  place: PlaceInput | undefined;
  from: PlaceInput | null;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { soon, now } = useTrip(place, from);
  const minutes = soon ? Math.max(1, Math.round((Date.parse(soon.arrive) - now) / 60_000)) : null;
  return (
    <RoundPlace
      icon={kind}
      label={t(`home.place.${kind}`)}
      outline={!place}
      onPress={() => (place ? goTo(place, t("common.currentLocation")) : choosePlace(kind))}
      onLongPress={() => choosePlace(kind)}
      a11y={
        place
          ? t("home.goTo", { place: t(`home.place.${kind}`) })
          : t("home.setPlace", { place: t(`home.place.${kind}`) })
      }
    >
      <ThemedText type="caption" style={[styles.bold, { color: place ? theme.success : theme.textSecondary }]}>
        {place ? (minutes === null ? " " : t("home.minutes", { count: minutes })) : t("home.set")}
      </ThemedText>
    </RoundPlace>
  );
}

function RoundPlace({
  icon,
  label,
  outline,
  onPress,
  onLongPress,
  a11y,
  children,
}: {
  icon: "home" | "work" | "school" | "plus";
  label: string;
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
      style={({ pressed: down }) => [styles.round, down && pressed]}
    >
      <View
        style={[
          styles.roundFace,
          outline
            ? { borderColor: theme.textTertiary, borderWidth: 2, backgroundColor: theme.surface }
            : { backgroundColor: theme.brandTint },
        ]}
      >
        <Icon name={icon} size={24} color={outline ? theme.textSecondary : theme.brandOnTint} />
      </View>
      <ThemedText type="smallBold" numberOfLines={1}>
        {label}
      </ThemedText>
      {children}
    </Pressable>
  );
}

/** The rider's places as a row of pills; the next trip card above already shows the times. */
export function PlacePills() {
  const { t } = useTranslation();
  const theme = useTheme();
  const saved = useSettings((s) => s.savedPlaces);
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.pills}>
      {SAVED_KINDS.map((kind) => {
        const place = saved[kind];
        return (
          <Pressable
            key={kind}
            onPress={() => (place ? goTo(place, t("common.currentLocation")) : choosePlace(kind))}
            onLongPress={() => choosePlace(kind)}
            accessibilityRole="button"
            style={({ pressed: down }) => [
              styles.pill,
              place
                ? { backgroundColor: theme.brandTint }
                : { backgroundColor: theme.surface, borderColor: theme.textTertiary, borderWidth: 1.5 },
              down && pressed,
            ]}
          >
            <Icon name={place ? kind : "plus"} size={20} color={theme.brandOnTint} />
            <ThemedText type="smallBold" style={{ color: theme.brandOnTint }}>
              {t(`home.place.${kind}`)}
            </ThemedText>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/**
 * The next trip, big: "Leave in 4 min" for the place the rider most likely heads to now, its first
 * ride and when they arrive, and Go. Swipe for the other places. With no places saved yet, it asks
 * for Home and Work instead.
 */
export function NextTrips({ here }: { here: { lat: number; lon: number } | null }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const saved = useSettings((s) => s.savedPlaces);
  const from = useFrom(here);
  const now = useNow(60_000);
  const kinds = nextPlaces(saved, taipeiHour(now), here);
  const cardWidth = width - 32;

  // Nothing to show a trip to: offer the places not saved yet (being near a saved one is not a reason).
  const unsaved = SAVED_KINDS.filter((k) => !saved[k]).slice(0, 2);
  if (kinds.length === 0 && unsaved.length === 0) return null;
  if (kinds.length === 0)
    return (
      <View style={[styles.hero, { backgroundColor: theme.tint }]}>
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
          {unsaved.map((k) => (
            <HeroButton key={k} label={t(`home.place.${k}`)} icon={k} onPress={() => choosePlace(k)} />
          ))}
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
      {kinds.map((kind, i) => (
        <HeroCard
          key={kind}
          kind={kind}
          place={saved[kind] as PlaceInput}
          from={from}
          width={cardWidth}
          page={i}
          pages={kinds.length}
        />
      ))}
    </ScrollView>
  );
}

function HeroCard({
  kind,
  place,
  from,
  width,
  page,
  pages,
}: {
  kind: SavedKind;
  place: PlaceInput;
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
  return (
    <View style={[styles.hero, { width, backgroundColor: theme.tint }]}>
      <View style={styles.heroTop}>
        <ThemedText type="label" style={[styles.heroKicker, styles.flex]}>
          {t("home.nextTo", { place: t(`home.place.${kind}`) })}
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
          onPress={() => goTo(place, t("common.currentLocation"))}
          accessibilityRole="button"
          accessibilityLabel={t("home.goTo", { place: t(`home.place.${kind}`) })}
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

function HeroButton({ label, icon, onPress }: { label: string; icon: SavedKind; onPress: () => void }) {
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
  round: { alignItems: "center", gap: 4, minWidth: 72 },
  roundFace: { width: 56, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center" },
  pills: { gap: 8 },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 48,
    borderRadius: 24,
    paddingHorizontal: 18,
  },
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
