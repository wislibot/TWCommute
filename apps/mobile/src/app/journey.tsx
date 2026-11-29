import { GeoJSONSource, Layer, Marker, type TrackUserLocation } from "@maplibre/maplibre-react-native";
import type { Leg } from "@twc/contracts";
import { useKeepAwake } from "expo-keep-awake";
import { router } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, {
  Easing,
  LinearTransition,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { SafeAreaView } from "react-native-safe-area-context";
import { ArrivalDoors } from "@/components/arrival-doors";
import { BikeRide } from "@/components/bike-ride";
import { PrimaryButton } from "@/components/form";
import { HailCard } from "@/components/hail-card";
import { Icon, modeIcon } from "@/components/icon";
import { useJourneySnapshot } from "@/components/journey-runner";
import { BottomSheet, SheetScrollView } from "@/components/sheet";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { TransitMap } from "@/components/transit-map";
import { MapButton } from "@/components/ui";
import { useWaitAd, WaitAd } from "@/components/wait-ad";
import { WaitStrip } from "@/components/wait-strip";
import { Curve, spring } from "@/constants/motion";
import { Radii } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { DEFAULT_CENTER } from "@/lib/config";
import { formatDistance, formatTime } from "@/lib/format";
import { itineraryGeoJson } from "@/lib/geo";
import { useLocale } from "@/lib/hooks";
import { isTransit, type JourneyState, legStart, type PreparedLeg, rideLeft, skip } from "@/lib/journey";
import { lineName } from "@/lib/journey-view";
import { legColor, rideKind } from "@/lib/modes";
import { useDraft, useJourney } from "@/lib/store";

const SHEET_STOPS = [0.2, 0.45, 0.85];
/** The steps below the waiting card's ad slide to make room, on the ad's own curve. */
const MAKE_ROOM = LinearTransition.duration(320).easing(Easing.bezier(0.23, 1, 0.32, 1));
/** When the ad leaves, the steps wait for its 140 ms fade so they never slide through it. */
const CLOSE_GAP = LinearTransition.duration(320)
  .easing(Easing.bezier(0.23, 1, 0.32, 1))
  .delay(140);
/** The first instruction drops in as the trip screen opens (idea 1). */
const DROP_IN = () => {
  "worklet";
  return {
    initialValues: { opacity: 0, transform: [{ translateY: -160 }] },
    animations: {
      opacity: withTiming(1, { duration: 140 }),
      transform: [{ translateY: withTiming(0, { duration: 360, easing: Curve.decelerate }) }],
    },
  };
};
/** Legs light up this far apart as the trip screen opens; a leg not yet lit is this faint. */
const LIGHT_UP_MS = 140;
const UNLIT = 0.25;

/**
 * A trip in progress, like Google Maps' "Start": the next thing to do in a big banner, the map
 * following the rider, and the trip's steps below with the current one marked. The runner
 * (components/journey-runner) does the tracking; this screen only shows it.
 */
export default function JourneyScreen() {
  useKeepAwake();
  const { t } = useTranslation();
  const theme = useTheme();
  const locale = useLocale();
  const itinerary = useJourney((s) => s.itinerary);
  const state = useJourney((s) => s.state);
  const snap = useJourneySnapshot((s) => s.snap);
  const [follow, setFollow] = useState<TrackUserLocation | null>("heading");
  const geojson = useMemo(() => (itinerary ? itineraryGeoJson(itinerary) : null), [itinerary]);
  const adWanted = useWaitAd();
  const reduce = useReducedMotion();
  // The trip lights up leg by leg as the screen opens (docs/design/feedback, idea 1).
  const legCount = itinerary?.legs.length ?? 0;
  const [lit, setLit] = useState(reduce ? 999 : 0);
  useEffect(() => {
    if (reduce) return;
    let n = 0;
    const id = setInterval(() => {
      n += 1;
      setLit(n);
      if (n >= legCount) clearInterval(id);
    }, LIGHT_UP_MS);
    return () => clearInterval(id);
  }, [reduce, legCount]);
  // The bus card (hidden by the rider for this leg) and the MRT's doors (once per leg).
  const [hidden, setHidden] = useState(-1);
  const [doorsDone, setDoorsDone] = useState(-1);
  // Boarding: the banner pops as it turns to the ride.
  const pop = useSharedValue(1);
  const boarded = state?.stage === "ride" ? state.leg : -1;
  useEffect(() => {
    if (boarded < 0 || reduce) return;
    pop.value = withSequence(withTiming(0.96, { duration: 90, easing: Curve.press }), withSpring(1, spring(300, 0.3)));
  }, [boarded, reduce, pop]);
  const popStyle = useAnimatedStyle(() => ({ transform: [{ scale: pop.value }] }));
  // The sheet rises to show the ad when it appears at the peek, and goes back down when it leaves.
  const sheetAt = useRef(0);
  const raised = useRef(false);
  const [snapTo, setSnapTo] = useState<number>();
  // How much of the map the banner and the sheet cover, for the lifted view's framing (TransitMap).
  const { height: screen } = useWindowDimensions();
  const [sheetStop, setSheetStop] = useState(0);
  const [bannerBottom, setBannerBottom] = useState(0);
  const sheetTo = (stop: number) => {
    sheetAt.current = stop;
    setSheetStop(stop);
  };
  const adShown = (shown: boolean) => {
    if (shown && sheetAt.current === 0) {
      raised.current = true;
      sheetTo(1);
      setSnapTo(1);
    } else if (!shown && raised.current) {
      raised.current = false;
      const back = sheetAt.current === 1;
      if (back) sheetTo(0);
      setSnapTo(back ? 0 : undefined);
    }
  };

  // A YouBike leg needs the sheet higher, for its ride panel.
  const current = state ? snap?.legs[state.leg]?.leg : undefined;
  const bikeLeg = state?.stage === "walk" && current?.mode === "BICYCLE" && current.rentedBike ? state.leg : -1;
  useEffect(() => {
    if (bikeLeg >= 0 && sheetAt.current === 0) {
      sheetAt.current = 1;
      setSheetStop(1);
      setSnapTo(1);
    }
  }, [bikeLeg]);

  // Ended (here or from the notification): leave the screen.
  useEffect(() => {
    if (!itinerary && router.canGoBack()) router.back();
  }, [itinerary]);
  if (!itinerary || !state || !geojson) return <ThemedView style={styles.flex} />;

  const view = snap?.view;
  const legs = snap?.legs;
  const arrived = state.stage === "arrived";
  const end = itinerary.legs.at(-1)?.to;
  const bg = !view
    ? theme.tint
    : view.tone === "done"
      ? theme.liveDot
      : view.tone === "warn"
        ? theme.warning
        : theme.tint;
  const fix = snap?.fix;
  const p = legs?.[state.leg];
  const arrival = snap?.arrival;
  const waiting = state.stage === "wait" && p && isTransit(p.leg) ? p.leg : undefined;
  const hail = waiting && arrival?.bus && arrival.moment === "arrive" && hidden !== state.leg;
  const doors =
    waiting &&
    !reduce &&
    rideKind(waiting.mode, waiting.route?.id) === "mrt" &&
    arrival?.moment === "arrive" &&
    doorsDone !== state.leg;
  // After the return summary: on to the next leg, unless the trip has already moved on by itself.
  const bikeReturned = (leg: number) => {
    const j = useJourney.getState();
    if (j.state && legs && j.state.leg === leg) j.setState(skip(legs, j.state));
    j.returnBike();
  };

  const confirmEnd = () =>
    Alert.alert(t("journey.endConfirm"), undefined, [
      { text: t("journey.keepGoing"), style: "cancel" },
      { text: t("journey.end"), style: "destructive", onPress: () => useJourney.getState().end() },
    ]);
  const replan = () => {
    if (end) useDraft.getState().loadTrip(null, [], { lat: end.lat, lon: end.lon, label: end.name });
    useJourney.getState().end();
    router.replace("/plan");
  };
  const next = () => legs && useJourney.getState().setState(skip(legs, state));
  const skipLabel =
    state.stage === "wait" ? t("journey.onBoard") : state.stage === "ride" ? t("journey.gotOff") : t("journey.skip");

  return (
    <ThemedView type="map" style={styles.flex}>
      <TransitMap
        center={fix ? [fix.lon, fix.lat] : end ? [end.lon, end.lat] : DEFAULT_CENTER}
        zoom={17}
        showUser="heading"
        follow={follow}
        onFollowChange={setFollow}
        lift={state.stage === "walk" && current?.mode === "WALK"}
        ahead={view?.meters}
        covered={{ top: bannerBottom, bottom: (SHEET_STOPS[sheetStop] ?? 0) * screen }}
      >
        <GeoJSONSource id="trip" data={geojson}>
          <Layer
            id="trip-casing"
            type="line"
            filter={["!", ["get", "dashed"]]}
            layout={{ "line-cap": "round", "line-join": "round" }}
            paint={{
              "line-color": "#FFFFFF",
              "line-width": 10,
              "line-opacity": ["case", ["<", ["get", "leg"], lit], 1, UNLIT],
            }}
          />
          <Layer
            id="trip-line"
            type="line"
            filter={["!", ["get", "dashed"]]}
            layout={{ "line-cap": "round", "line-join": "round" }}
            paint={{
              "line-color": ["get", "color"],
              "line-width": 6,
              "line-opacity": ["case", ["<", ["get", "leg"], lit], 1, UNLIT],
            }}
          />
          <Layer
            id="trip-walk"
            type="line"
            filter={["get", "dashed"]}
            layout={{ "line-cap": "round" }}
            paint={{
              "line-color": theme.tint,
              "line-width": 4.5,
              "line-dasharray": [0.1, 1.8],
              "line-opacity": ["case", ["<", ["get", "leg"], lit], 1, UNLIT],
            }}
          />
        </GeoJSONSource>
        {snap?.ahead && snap.ahead.length > 1 && (
          <GeoJSONSource
            id="trip-ahead"
            data={{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: snap.ahead } }}
          >
            <Layer
              id="trip-ahead-casing"
              type="line"
              layout={{ "line-cap": "round", "line-join": "round" }}
              paint={{ "line-color": "#FFFFFF", "line-width": 10 }}
            />
            <Layer
              id="trip-ahead-line"
              type="line"
              layout={{ "line-cap": "round", "line-join": "round" }}
              paint={{ "line-color": theme.tint, "line-width": 6 }}
            />
          </GeoJSONSource>
        )}
        {snap?.onto && (
          <GeoJSONSource
            id="trip-onto"
            data={{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: snap.onto } }}
          >
            <Layer
              id="trip-onto-line"
              type="line"
              layout={{ "line-cap": "round" }}
              paint={{ "line-color": theme.tint, "line-width": 4.5, "line-dasharray": [0.1, 1.8] }}
            />
          </GeoJSONSource>
        )}
        {end && (
          <Marker lngLat={[end.lon, end.lat]} anchor="bottom">
            <View style={[styles.flag, { backgroundColor: theme.tint, shadowColor: theme.shadow }]}>
              <Icon name="flag" size={16} color="#FFFFFF" />
            </View>
          </Marker>
        )}
      </TransitMap>

      <SafeAreaView
        edges={["top"]}
        style={styles.top}
        pointerEvents="box-none"
        onLayout={(e) => setBannerBottom(e.nativeEvent.layout.height)}
      >
        <Animated.View
          entering={reduce ? undefined : DROP_IN}
          style={[styles.banner, { backgroundColor: bg, shadowColor: theme.shadow }, popStyle]}
          accessibilityLiveRegion="polite"
          accessibilityRole="header"
        >
          <Icon name={view?.icon ?? "walk"} size={40} color="#FFFFFF" />
          <View style={styles.flex}>
            {view?.meters !== undefined && <ThemedText style={styles.meters}>{formatDistance(view.meters)}</ThemedText>}
            <ThemedText style={styles.instruction} numberOfLines={3}>
              {view?.title ?? t("common.loading")}
            </ThemedText>
            {view?.detail && (
              <ThemedText type="small" style={styles.detail} numberOfLines={2}>
                {view.detail}
              </ThemedText>
            )}
          </View>
        </Animated.View>
      </SafeAreaView>

      <BottomSheet
        stops={SHEET_STOPS}
        initial={0}
        snap={snapTo}
        onSnap={sheetTo}
        // Bottom right, just above the sheet, where every other map keeps it.
        accessory={
          follow === null && (
            <MapButton icon="locate" onPress={() => setFollow("heading")} accessibilityLabel={t("walk.recenter")} />
          )
        }
        header={
          <View style={styles.head}>
            {view && !arrived && (
              <View>
                <ThemedText type="subtitle">
                  {t("walk.eta", { time: formatTime(new Date(view.arriveAt).toISOString(), locale) })}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {t("journey.left", { count: Math.max(1, Math.round((view.arriveAt - Date.now()) / 60_000)) })}
                </ThemedText>
              </View>
            )}
            {arrived ? (
              <PrimaryButton title={t("common.done")} onPress={() => useJourney.getState().end()} />
            ) : (
              <View style={styles.actions}>
                <View style={styles.flex}>
                  {state.missed ? (
                    <PrimaryButton
                      title={t("journey.replan")}
                      icon="refresh"
                      kind="tint"
                      large={false}
                      onPress={replan}
                    />
                  ) : (
                    <PrimaryButton title={skipLabel} kind="secondary" large={false} onPress={next} />
                  )}
                </View>
                <View style={styles.flex}>
                  <PrimaryButton title={t("journey.end")} kind="secondary" large={false} onPress={confirmEnd} />
                </View>
              </View>
            )}
          </View>
        }
      >
        <SheetScrollView contentContainerStyle={styles.steps}>
          {waiting && <WaitStrip leg={waiting} departAt={snap?.departAt} />}
          {p && bikeLeg === state.leg && (
            <BikeRide leg={p.leg} index={state.leg} onReturned={() => bikeReturned(state.leg)} />
          )}
          {adWanted && <WaitAd onShown={adShown} />}
          <Animated.View layout={adWanted ? MAKE_ROOM : CLOSE_GAP} style={styles.list}>
            {legs?.map((p, i) => (
              <Step key={legKey(p.leg, i)} p={p} index={i} state={state} />
            ))}
            <ThemedText type="caption" themeColor="textSecondary">
              {t("walk.safety")}
            </ThemedText>
          </Animated.View>
        </SheetScrollView>
      </BottomSheet>
      {hail && waiting && <HailCard leg={waiting} plate={arrival?.plate} onHide={() => setHidden(state.leg)} />}
      {doors && waiting && (
        <ArrivalDoors
          key={state.leg}
          color={legColor(waiting.mode, waiting.route?.color)}
          onDone={() => setDoorsDone(state.leg)}
        />
      )}
    </ThemedView>
  );
}

const legKey = (leg: Leg, i: number) => `${i}-${leg.mode}-${leg.start.scheduled}`;

/** One leg in the steps list: done, now (with the stops still to go on a ride), or later. */
function Step({ p, index, state }: { p: PreparedLeg; index: number; state: JourneyState }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const locale = useLocale();
  const leg = p.leg;
  const done = index < state.leg || state.stage === "arrived";
  const now = index === state.leg && state.stage !== "arrived";
  const transit = isTransit(leg);
  const text = transit
    ? `${lineName(t, leg, locale)} · ${t("leg.getOffAt", { place: leg.to.name })}`
    : t(leg.mode === "WALK" ? "journey.walkTo" : "journey.bikeTo", { place: leg.to.name });
  const stops = transit && now && state.stage === "ride" ? (leg.stops ?? []) : [];
  const passed = stops.length ? stops.length - rideLeft(p, state.along).stops : 0;
  return (
    <View
      style={[styles.step, now && { backgroundColor: theme.liveTint }, done && styles.done]}
      accessibilityState={{ selected: now }}
    >
      <Icon
        name={done ? "check" : modeIcon(leg.mode, leg.route?.id)}
        size={20}
        color={now ? theme.liveOnTint : theme.textSecondary}
      />
      <View style={styles.flex}>
        <ThemedText type="small" style={styles.bold} numberOfLines={2}>
          {text}
        </ThemedText>
        <ThemedText type="caption" themeColor="textSecondary">
          {[
            formatTime(new Date(legStart(leg)).toISOString(), locale),
            transit && leg.stops
              ? t("journey.stopsLeft", { count: leg.stops.length - 1 })
              : formatDistance(leg.distanceMeters),
          ].join(" · ")}
        </ThemedText>
        {stops.map((s, i) => (
          <ThemedText
            key={s.stopId}
            type="caption"
            themeColor={i < passed ? "textSecondary" : "text"}
            style={[styles.stop, i === stops.length - 1 && styles.bold, i < passed && styles.passed]}
          >
            {`${i === stops.length - 1 ? "◉" : "○"} ${s.name}${s.time ? `  ${formatTime(s.time, locale)}` : ""}`}
          </ThemedText>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  top: { position: "absolute", top: 0, left: 12, right: 12, paddingTop: 8 },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    borderRadius: Radii.sheet,
    paddingHorizontal: 18,
    paddingVertical: 16,
    shadowOpacity: 0.25,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  meters: { color: "#FFFFFF", fontSize: 30, lineHeight: 36, fontWeight: 800 },
  instruction: { color: "#FFFFFF", fontSize: 19, lineHeight: 25, fontWeight: 700 },
  detail: { color: "#FFFFFF", opacity: 0.85, marginTop: 4 },
  head: { gap: 12, paddingBottom: 8 },
  actions: { flexDirection: "row", gap: 10 },
  steps: { paddingBottom: 48 },
  list: { gap: 6 },
  step: { flexDirection: "row", gap: 12, padding: 12, borderRadius: Radii.card },
  done: { opacity: 0.5 },
  bold: { fontWeight: 700 },
  stop: { marginTop: 4 },
  passed: { textDecorationLine: "line-through" },
  flag: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 3,
    borderColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    shadowOpacity: 0.25,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
});
