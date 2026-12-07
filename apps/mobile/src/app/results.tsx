import type { CameraRef } from "@maplibre/maplibre-react-native";
import type { Itinerary, Locale } from "@twc/contracts";
import * as Location from "expo-location";
import { router } from "expo-router";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, Linking, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { TpassBadge } from "@/components/badges";
import { BikeOutageNotice } from "@/components/bike-outage";
import { DataCredit } from "@/components/data-credit";
import { DayLine } from "@/components/day-line";
import { DaySnake } from "@/components/day-snake";
import { BackButton, ErrorState, PrimaryButton } from "@/components/form";
import { Icon } from "@/components/icon";
import { DurationText, ItineraryCard } from "@/components/itinerary-card";
import { OptionsSheet } from "@/components/options-sheet";
import { RouteLayers } from "@/components/route-layers";
import { RouteOption } from "@/components/route-option";
import { BottomSheet, SheetScrollView } from "@/components/sheet";
import { TapInButton } from "@/components/tap-in-button";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { TimeSheet, useWhenWords } from "@/components/time-sheet";
import { TransitMap } from "@/components/transit-map";
import { Notice, pressed } from "@/components/ui";
import { useTheme } from "@/hooks/use-theme";
import { DEFAULT_CENTER } from "@/lib/config";
import { formatTime, routeName } from "@/lib/format";
import { bboxAround, bikesOutOfService, boundsOf, itineraryGeoJson } from "@/lib/geo";
import { useBikes, useLocale, useNow, usePlan } from "@/lib/hooks";
import { draftToRequest, useDraft, useSettings } from "@/lib/store";
import { toTaipeiIso } from "@/lib/time";
import { savedFor, startTrip } from "@/lib/trip";
import { ASK_AFTER_STARTS, complete, orderRoutes, usualFor, wayOf, wayToAsk } from "@/lib/usual";
import { firstTime, type When } from "@/lib/when";

/** The sheet's resting heights over the map: the routes with the map above them, or the list nearly whole. */
const STOPS = [0.62, 0.92];

/** When an option's first ride leaves; options already gone cannot be the hero. */
function boardsAt(it: Itinerary): number {
  const ride = it.legs.find((l) => l.mode !== "WALK");
  return Date.parse(ride ? (ride.start.estimated ?? ride.start.scheduled) : it.start);
}

/** The first operator warning across the options, as one sentence naming the route. */
/** The routes in the order to show them, the lead first (lib/usual). */
function useOrdered(
  itineraries: readonly Itinerary[],
  now: number,
  arriveBy: boolean,
  usualWay?: string,
  furtherId?: string,
) {
  return useMemo(
    () => orderRoutes(itineraries, { now, arriveBy, usualWay, furtherId }),
    [itineraries, now, arriveBy, usualWay, furtherId],
  );
}

function serviceNotice(itineraries: readonly Itinerary[], locale: Locale) {
  for (const it of itineraries)
    for (const leg of it.legs)
      if (leg.serviceAlert)
        return {
          alert: leg.serviceAlert,
          route: routeName(leg.route?.shortName, leg.route?.shortNameEn, locale) ?? "",
        };
  return null;
}

/** A round button of the dock: options, swap. */
function DockButton({ icon, label, onPress }: { icon: "tune" | "swap"; label: string; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed: down }) => [styles.dockRound, { backgroundColor: theme.fill }, down && pressed]}
    >
      <Icon name={icon} size={20} color={theme.text} />
    </Pressable>
  );
}

/**
 * The routes for a trip, over the map: the leading route drawn on it, the trip in a card at the top
 * (its pencil opens the full planner), the routes in a sheet with Start on the first, and the time,
 * the options and swap docked at the bottom, where the thumb is. Each route says what it is best at.
 * A day with stops keeps its own drawing: one line, with the other options swapping into it.
 */
export default function ResultsScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const locale = useLocale();
  const insets = useSafeAreaInsets();
  const { height, fontScale } = useWindowDimensions();
  const now = useNow();
  const request = useDraft((s) => s.submitted);
  const { submit, setPlace, setWhen, setBikeShare } = useDraft();
  const last = useDraft((s) => s.last);
  // The time and the options each open as a sheet over the routes.
  const [sheet, setSheet] = useState<"time" | "options" | null>(null);
  const plan = usePlan(request);
  // Without this, YouBike options just vanish while the stations at the start are shut (e.g. a typhoon).
  const bikes = useBikes(request && request.bikeShare !== false ? bboxAround(request.from) : null);
  const outage = bikes.data !== undefined && bikesOutOfService(bikes.data.stations);
  const itineraries = useMemo(() => plan.data?.itineraries ?? [], [plan.data]);
  const notice = serviceNotice(itineraries, locale);
  const open = (it: Itinerary) =>
    router.push({ pathname: "/itinerary/[index]", params: { index: String(itineraries.indexOf(it)) } });

  // A day with stops is drawn as one line; the other options swap into it instead of opening.
  const day = (request?.vias?.length ?? 0) > 0;
  // The rider's choice of map or list; until they choose, very large text gets the list.
  const { dayView, setDayView } = useSettings();
  const view = dayView ?? (fontScale > 1.3 ? "list" : "map");
  const [chosen, setChosen] = useState<string | null>(null);
  const heroIndex = Math.max(
    0,
    itineraries.findIndex((it) => boardsAt(it) >= now - 60_000),
  );
  const shownIndex = Math.max(
    0,
    itineraries.findIndex((it) => it.id === chosen),
  );
  const dayHero = itineraries[chosen ? shownIndex : heroIndex];

  // Every other trip: the routes in order, the lead first, each with what it is best at (lib/usual).
  const timed = !!request?.time;
  // A trip to one of the rider's places may have a usual way from here (lib/usual).
  const saved = useSettings((s) => s.savedPlaces);
  const usuals = useSettings((s) => s.usuals);
  const starts = useSettings((s) => s.starts);
  const askedWays = useSettings((s) => s.askedWays);
  const answerUsual = useSettings((s) => s.answerUsual);
  const place = savedFor(request?.to, saved);
  const usual = place && request ? usualFor(usuals, place.id, request.from) : undefined;
  const { rows, usualMissing } = useOrdered(
    itineraries,
    now,
    timed && !!request?.arriveBy,
    usual?.way,
    plan.data?.usualFurther,
  );
  // The one question: a way started three times to this place from here, and not asked about yet.
  // It sits under the first route that goes that way, so "this way" is the card above it.
  const askWay = place && request ? wayToAsk(starts, usuals, askedWays, place.id, request.from) : null;
  const askAt = askWay ? rows.findIndex((r) => wayOf(r.itinerary) === askWay) : -1;
  const answer = (keep: boolean) => {
    if (!place || !request || !askWay) return;
    answerUsual({ placeId: place.id, from: { lat: request.from.lat, lon: request.from.lon }, way: askWay }, keep);
  };
  const lead = day ? dayHero : rows[0]?.itinerary;

  // The leading route on the map, framed in what the header and the sheet leave showing.
  const camera = useRef<CameraRef>(null);
  const [ready, setReady] = useState(false);
  const geojson = useMemo(() => (lead ? itineraryGeoJson(lead) : null), [lead]);
  const bounds = useMemo(
    () => boundsOf(geojson?.features.flatMap((f) => f.geometry.coordinates as [number, number][]) ?? []),
    [geojson],
  );
  useEffect(() => {
    if (!ready || !bounds) return;
    camera.current?.fitBounds(bounds, {
      padding: { top: insets.top + 110, bottom: height * (STOPS[0] as number) + 24, left: 48, right: 48 },
      duration: 400,
    });
  }, [ready, bounds, insets.top, height]);

  const swap = () => {
    if (!request) return;
    setPlace("from", request.to);
    setPlace("to", request.from);
    submit({ ...request, from: request.to, to: request.from });
  };

  // When the trip is for, as the time chip and its sheet say it.
  const when: When = !request?.time
    ? { kind: "now" }
    : { kind: last ? "last" : request.arriveBy ? "arrive" : "depart", time: request.time };
  const applyWhen = (next: When) => {
    setSheet(null);
    setWhen(next);
    if (!request) return;
    const { time: _time, cursor: _cursor, ...rest } = request;
    submit({
      ...rest,
      arriveBy: next.kind === "arrive" || next.kind === "last",
      ...(next.kind === "now" ? {} : { time: next.time }),
    });
  };
  const bikeShare = request?.bikeShare !== false;
  const applyBikeShare = (on: boolean) => {
    setBikeShare(on);
    if (!request) return;
    const { cursor: _cursor, ...rest } = request;
    submit({ ...rest, bikeShare: on });
  };
  const { label: chipLabel, day: chipDay } = useWhenWords(when, now);
  // More of the same trip, one tap: what leaves earlier (not for a trip leaving now) and what leaves later
  // (not for one that has to arrive by a time), and both once the rider has moved along the day.
  const paged = !!request?.cursor;
  const arriving = when.kind === "arrive" || when.kind === "last";
  const earlier = (paged || when.kind !== "now") && plan.data?.previousCursor;
  const later = (paged || !arriving) && plan.data?.nextCursor;
  const page = (cursor: string) => request && submit({ ...request, cursor });

  // Nothing runs now (the small hours): find the day's first trip, so the screen can say when it leaves.
  const nothing = !!request && !plan.isLoading && !plan.isError && itineraries.length === 0;
  const firstPlan = usePlan(
    nothing && request && when.kind === "now" ? { ...request, time: firstTime(now), arriveBy: false } : null,
  );
  // Only a whole trip is offered as the first one: one with its ride missing says nothing true.
  const first = useMemo(() => {
    const it = orderRoutes(firstPlan.data?.itineraries ?? [], { now }).rows[0]?.itinerary;
    return it && complete(it) ? it : undefined;
  }, [firstPlan.data, now]);
  const firstRide = first?.legs.find((l) => l.mode !== "WALK");

  // No start is known (the phone has not said where it is): ask for it here, or let the rider search.
  const draftTo = useDraft((s) => s.to);
  const turnOnLocation = async () => {
    const permission = await Location.requestForegroundPermissionsAsync();
    if (!permission.granted) {
      // Refused for good: only the system's settings can turn it on.
      if (!permission.canAskAgain) Linking.openSettings();
      return;
    }
    const fix =
      (await Location.getLastKnownPositionAsync()) ??
      (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).catch(() => null));
    if (!fix) return;
    const here = { lat: fix.coords.latitude, lon: fix.coords.longitude, label: t("common.currentLocation") };
    const { tpassId, setLastPosition } = useSettings.getState();
    setLastPosition({ lat: Math.round(here.lat * 1000) / 1000, lon: Math.round(here.lon * 1000) / 1000 });
    submit(draftToRequest(useDraft.getState(), here, { locale, tpassId }));
  };

  // Start sits on the lead route while the trip can begin now: within the hour.
  const leaveIn = lead ? Math.floor(Date.parse(lead.start) / 60_000) - Math.floor(now / 60_000) : 0;
  const startable = !!lead && leaveIn <= 60;
  const dock = 48 + 10 + 8 + insets.bottom;

  return (
    <ThemedView style={styles.flex}>
      <TransitMap
        center={request ? [request.from.lon, request.from.lat] : draftTo ? [draftTo.lon, draftTo.lat] : DEFAULT_CENTER}
        cameraRef={camera}
        showUser
        onReady={() => setReady(true)}
      >
        {geojson && <RouteLayers data={geojson} />}
      </TransitMap>

      <View style={[styles.top, { paddingTop: insets.top + 8 }]} pointerEvents="box-none">
        <BackButton />
        <Pressable
          onPress={() => router.push("/plan")}
          accessibilityRole="button"
          accessibilityLabel={`${t("results.editTrip")}: ${request?.from.label ?? t("plan.fromPlaceholder")}, ${(request?.to ?? draftTo)?.label ?? ""}`}
          style={({ pressed: down }) => [
            styles.trip,
            { backgroundColor: theme.surface, borderColor: theme.cardEdge, shadowColor: theme.shadow },
            down && pressed,
          ]}
        >
          <View style={styles.rail} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <View style={[styles.ring, { borderColor: theme.tint }]} />
            <View style={[styles.line, { backgroundColor: theme.border }]} />
            <View style={[styles.dot, { backgroundColor: theme.tint }]} />
          </View>
          <View style={styles.places}>
            <ThemedText
              type="smallBold"
              lang="zh"
              style={styles.bold}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
            >
              {request ? (request.from.label ?? t("common.currentLocation")) : t("plan.fromPlaceholder")}
            </ThemedText>
            <ThemedText
              type="smallBold"
              lang="zh"
              style={styles.bold}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
            >
              {(request?.to ?? draftTo)?.label ?? ""}
            </ThemedText>
          </View>
          <Icon name="edit" size={18} color={theme.icon} />
        </Pressable>
      </View>

      <BottomSheet stops={STOPS} initial={0} header={null}>
        <SheetScrollView contentContainerStyle={[styles.list, { paddingBottom: dock + 16 }]}>
          {notice && (
            <Notice
              tone={notice.alert === "not_operating_today" ? "stopped" : "caution"}
              text={t(notice.alert === "not_operating_today" ? "alert.routeNotOperating" : "alert.routeNoLive", {
                route: notice.route,
              })}
            />
          )}
          {outage && <BikeOutageNotice />}
          {!request ? (
            <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.cardEdge }]}>
              <View style={styles.cardHead}>
                <View style={[styles.cardTile, { backgroundColor: theme.cautionBg }]}>
                  <Icon name="locationOff" size={22} color={theme.notice} />
                </View>
                <ThemedText type="title3" style={styles.flex}>
                  {t("plan.fromPlaceholder")}
                </ThemedText>
              </View>
              <ThemedText type="small" themeColor="textSecondary">
                {t("ask.noPosition")}
              </ThemedText>
              <View style={styles.more}>
                <View style={styles.wide}>
                  <PrimaryButton large={false} title={t("results.turnOnLocation")} onPress={turnOnLocation} />
                </View>
                <View style={styles.flex}>
                  <PrimaryButton
                    kind="secondary"
                    title={t("common.search")}
                    onPress={() => router.push({ pathname: "/search", params: { target: "from", next: "back" } })}
                  />
                </View>
              </View>
            </View>
          ) : plan.isLoading ? (
            <View style={styles.center}>
              <ActivityIndicator color={theme.textSecondary} />
            </View>
          ) : plan.isError ? (
            <ErrorState error={plan.error} onRetry={() => plan.refetch()} />
          ) : !lead ? (
            <>
              <View accessibilityRole="alert" style={[styles.none, { backgroundColor: theme.cautionBg }]}>
                <Icon name="clock" size={22} color={theme.notice} />
                <View style={styles.flex}>
                  <ThemedText type="headline" style={{ color: theme.cautionText }}>
                    {t(when.kind === "now" ? "home.noTrip" : "results.noRoutesTime")}
                  </ThemedText>
                  {when.kind === "now" && (firstPlan.isLoading || firstRide) && (
                    <ThemedText type="small" style={{ color: theme.cautionBody }}>
                      {firstRide
                        ? t(
                            firstRide.mode === "BUS" || firstRide.mode === "COACH"
                              ? "results.firstBus"
                              : "results.firstRide",
                            { time: formatTime(firstRide.start.estimated ?? firstRide.start.scheduled, locale) },
                          )
                        : t("common.loading")}
                    </ThemedText>
                  )}
                  {when.kind !== "now" && !bikeShare && (
                    <ThemedText type="small" style={{ color: theme.cautionBody }}>
                      {t("results.noRoutes")}
                    </ThemedText>
                  )}
                </View>
              </View>
              {when.kind === "now" && first && (
                <RouteOption row={{ itinerary: first, tag: "firstTrip" }} lead onPress={() => undefined}>
                  <PrimaryButton
                    title={t("results.showRoutes")}
                    onPress={() => {
                      // From five minutes before it leaves, so it is the first of the routes shown.
                      const five = 300_000;
                      const from = Math.floor(Date.parse(first.start) / five) * five;
                      applyWhen({ kind: "depart", time: toTaipeiIso(new Date(from)) });
                    }}
                  />
                </RouteOption>
              )}
              <PrimaryButton kind="secondary" title={t("results.pickTime")} onPress={() => setSheet("time")} />
            </>
          ) : day ? (
            <>
              <View style={[styles.dayCard, { backgroundColor: theme.surface, borderColor: theme.cardEdge }]}>
                <View style={styles.dayHead}>
                  <ThemedText type="title3" style={styles.flex}>
                    {t("plan.titleStops")}
                  </ThemedText>
                  <View style={[styles.switch, { backgroundColor: theme.fill }]} accessibilityRole="tablist">
                    {(["map", "list"] as const).map((v) => (
                      <Pressable
                        key={v}
                        onPress={() => setDayView(v)}
                        hitSlop={6}
                        accessibilityRole="tab"
                        accessibilityState={{ selected: view === v }}
                        style={[styles.switchItem, view === v && { backgroundColor: theme.tint }]}
                      >
                        <ThemedText
                          type="caption"
                          style={[styles.bold, { color: view === v ? "#FFFFFF" : theme.onFill }]}
                        >
                          {v === "map" ? t("home.map") : t("day.list")}
                        </ThemedText>
                      </Pressable>
                    ))}
                  </View>
                </View>
                {view === "map" ? (
                  <DaySnake itinerary={lead} viaNames={request?.vias?.map((v) => v.place.label) ?? []} />
                ) : (
                  <DayLine itinerary={lead} viaNames={request?.vias?.map((v) => v.place.label) ?? []} />
                )}
                <View style={[styles.dayFoot, { borderTopColor: theme.border }]}>
                  <View style={styles.flex}>
                    <ThemedText type="caption" themeColor="textSecondary" style={styles.bold}>
                      {t("day.arrive")}
                    </ThemedText>
                    <ThemedText type="title">{formatTime(lead.end, locale)}</ThemedText>
                  </View>
                  <View style={styles.dayFacts}>
                    <DurationText seconds={lead.durationSeconds} />
                    {lead.tpass && <TpassBadge tpass={lead.tpass} />}
                  </View>
                </View>
                <PrimaryButton title={t("day.stepByStep")} kind="tint" onPress={() => open(lead)} />
              </View>
              {itineraries.length > 1 && (
                <ThemedText type="label" themeColor="textTertiary">
                  {t("day.others")}
                </ThemedText>
              )}
              {itineraries
                .filter((it) => it !== lead)
                .map((it) => (
                  <ItineraryCard key={it.id} itinerary={it} onPress={() => setChosen(it.id)} />
                ))}
            </>
          ) : (
            <>
              {usualMissing && !request?.cursor && (
                <View accessibilityRole="alert" style={[styles.missing, { backgroundColor: theme.cautionBg }]}>
                  <Icon name="pinned" size={20} color={theme.notice} />
                  <ThemedText type="small" style={[styles.flex, { color: theme.cautionText }]}>
                    {t("usual.missing")}
                  </ThemedText>
                </View>
              )}
              {rows.map((row, i) => (
                <Fragment key={row.itinerary.id}>
                  <RouteOption row={row} lead={i === 0} onPress={() => open(row.itinerary)}>
                    {/* A trip for later cannot start yet: its one button plays it as a film instead (app/film). */}
                    {i === 0 && !startable && (
                      <PrimaryButton
                        icon="route"
                        title={t("film.title")}
                        onPress={() =>
                          router.push({
                            pathname: "/film",
                            params: { index: String(itineraries.indexOf(row.itinerary)) },
                          })
                        }
                      />
                    )}
                    {i === 0 && startable && (
                      <TapInButton
                        title={t("journey.start")}
                        detail={leaveIn > 0 ? t("home.leaveIn", { count: leaveIn }) : t("home.leaveNow")}
                        done={t("journey.tappedIn")}
                        onStart={() => startTrip(row.itinerary)}
                        onDone={() => router.push("/journey")}
                      />
                    )}
                  </RouteOption>
                  {i === askAt && place && (
                    <View style={[styles.ask, { backgroundColor: theme.brandTint }]}>
                      <View style={styles.askLine}>
                        <Icon name="pinned" size={20} color={theme.brandOnTint} />
                        <ThemedText type="small" style={styles.flex}>
                          {t("usual.keepQ", { place: place.name, count: ASK_AFTER_STARTS })}
                        </ThemedText>
                      </View>
                      <View style={styles.askButtons}>
                        <Pressable
                          onPress={() => answer(true)}
                          accessibilityRole="button"
                          style={({ pressed: down }) => [
                            styles.askKeep,
                            { backgroundColor: theme.tint },
                            down && pressed,
                          ]}
                        >
                          <ThemedText
                            type="smallBold"
                            style={styles.onInk}
                            numberOfLines={1}
                            adjustsFontSizeToFit
                            minimumFontScale={0.8}
                          >
                            {t("usual.keep")}
                          </ThemedText>
                        </Pressable>
                        <Pressable
                          onPress={() => answer(false)}
                          accessibilityRole="button"
                          style={({ pressed: down }) => [
                            styles.askNot,
                            { backgroundColor: theme.surface },
                            down && pressed,
                          ]}
                        >
                          <ThemedText
                            type="smallBold"
                            style={{ color: theme.brandOnTint }}
                            numberOfLines={1}
                            adjustsFontSizeToFit
                            minimumFontScale={0.8}
                          >
                            {t("usual.notNow")}
                          </ThemedText>
                        </Pressable>
                      </View>
                    </View>
                  )}
                </Fragment>
              ))}
            </>
          )}
          {!day && lead && (earlier || later) && (
            <View style={styles.more}>
              {earlier && (
                <View style={styles.flex}>
                  <PrimaryButton title={t("results.earlier")} kind="secondary" onPress={() => page(earlier)} />
                </View>
              )}
              {later && (
                <View style={styles.flex}>
                  <PrimaryButton title={t("results.later")} kind="secondary" onPress={() => page(later)} />
                </View>
              )}
            </View>
          )}
          <DataCredit />
        </SheetScrollView>
      </BottomSheet>

      {/* Time, options and swap, docked where the thumb is. */}
      <View
        style={[
          styles.dock,
          { backgroundColor: theme.sheet, borderTopColor: theme.border, paddingBottom: insets.bottom + 8 },
        ]}
      >
        <Pressable
          onPress={() => setSheet("time")}
          accessibilityRole="button"
          accessibilityLabel={chipDay ? `${chipLabel}, ${chipDay}` : chipLabel}
          style={({ pressed: down }) => [styles.time, { backgroundColor: theme.fill }, down && pressed]}
        >
          <Icon name="clock" size={20} color={theme.text} />
          <View style={styles.flex}>
            <ThemedText type={chipDay ? "label" : "smallBold"} style={!chipDay && styles.timeText} numberOfLines={1}>
              {chipLabel}
            </ThemedText>
            {chipDay && (
              <ThemedText type="caption" themeColor="textSecondary" numberOfLines={1}>
                {chipDay}
              </ThemedText>
            )}
          </View>
          <Icon name="chevronDown" size={20} color={theme.text} />
        </Pressable>
        <DockButton icon="tune" label={t("plan.options")} onPress={() => setSheet("options")} />
        <DockButton icon="swap" label={t("plan.swap")} onPress={swap} />
      </View>

      {sheet === "time" && <TimeSheet value={when} now={now} onApply={applyWhen} onClose={() => setSheet(null)} />}
      {sheet === "options" && (
        <OptionsSheet bikeShare={bikeShare} onBikeShare={applyBikeShare} onClose={() => setSheet(null)} />
      )}
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bold: { fontWeight: 700 },
  center: { paddingVertical: 48, alignItems: "center", justifyContent: "center" },
  top: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
  },
  trip: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 68,
    paddingVertical: 10,
    paddingLeft: 14,
    paddingRight: 14,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    shadowOpacity: 0.1,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  rail: { alignItems: "center", gap: 3 },
  ring: { width: 10, height: 10, borderRadius: 5, borderWidth: 2.5 },
  line: { width: 2, height: 12 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  places: { flex: 1, gap: 5 },
  list: { paddingHorizontal: 16, gap: 10 },
  dock: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    // Above the sheet, which Android draws by its elevation.
    elevation: 20,
  },
  time: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 48,
    borderRadius: 24,
    paddingHorizontal: 14,
  },
  timeText: { textAlign: "center" },
  dockRound: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  more: { flexDirection: "row", gap: 8 },
  wide: { flex: 1.6 },
  none: { flexDirection: "row", alignItems: "flex-start", gap: 12, borderRadius: 16, padding: 16 },
  card: { borderRadius: 22, borderWidth: 1.5, padding: 16, gap: 12 },
  cardHead: { flexDirection: "row", alignItems: "center", gap: 12 },
  cardTile: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  onInk: { color: "#FFFFFF", fontWeight: 700 },
  missing: { flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 16, padding: 14, minHeight: 52 },
  ask: { borderRadius: 16, padding: 16, gap: 12 },
  askLine: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  askButtons: { flexDirection: "row", gap: 8 },
  askKeep: {
    flex: 3,
    minHeight: 48,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  askNot: {
    flex: 2,
    minHeight: 48,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  dayCard: { borderRadius: 18, borderWidth: 1.5, padding: 16, gap: 12 },
  dayFoot: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 12,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  dayFacts: { alignItems: "flex-end", gap: 6 },
  dayHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  switch: { flexDirection: "row", borderRadius: 16, padding: 3 },
  switchItem: {
    minWidth: 52,
    height: 30,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 10,
  },
});
