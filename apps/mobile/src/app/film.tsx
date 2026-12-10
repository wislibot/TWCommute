import { type CameraRef, GeoJSONSource, Layer } from "@maplibre/maplibre-react-native";
import type { Itinerary, Leg, Locale } from "@twc/contracts";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import type { TFunction } from "i18next";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  cancelAnimation,
  Easing,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { goBack } from "@/components/form";
import { Icon, modeIcon } from "@/components/icon";
import { RouteLayers } from "@/components/route-layers";
import { TransitMap } from "@/components/transit-map";
import { useTheme } from "@/hooks/use-theme";
import { type Cue, type FilmKind, planFilm, poseAt, readSeconds, type Shot, shotAt } from "@/lib/film";
import { formatDistance, formatTime, routeName } from "@/lib/format";
import { itineraryGeoJson } from "@/lib/geo";
import { useLocale, usePlan } from "@/lib/hooks";
import { useDraft } from "@/lib/store";

/**
 * A planned trip played as a film on the map, from one tap on a route: `/film?index=<n>` plays that
 * route of the plan the routes screen holds. Reduced motion gets its steps to tap through instead.
 * At its end the film offers to play again or to go on to the route's own screen, where the trip starts.
 * For tests: `&at=<film second, paused>`, `&chase=0` (no chase camera on an HSR leg), `&walk=old` (the
 * rule for walks between rides before SHARE_PT), `&lead=<ms>` (how early a chase camera command is sent),
 * `&bare=1` (the map alone) or `&bare=2` (all but the vehicle), `&cam=<lon>,<lat>,<zoom>,<pitch>` (holds the
 * camera there with the vehicle pinned low). A dev build also plays two kept planner answers:
 * `twcommute://film?trip=every|museum`.
 */
const TRIPS: Record<string, Itinerary> = __DEV__
  ? { every: require("@/lib/film.every.fixture.json"), museum: require("@/lib/film.museum.fixture.json") }
  : {};

/** The map's vehicles seen from above (scripts/gen-vehicle-sprites.mjs): a body to tint, its details over it. */
const SPRITES = {
  bus: [require("../../assets/images/bus-body.png"), require("../../assets/images/bus-details.png")],
  metro: [require("../../assets/images/metro-body.png"), require("../../assets/images/metro-details.png")],
  train: [require("../../assets/images/train-body.png"), require("../../assets/images/train-details.png")],
  hsr: [require("../../assets/images/hsr-body.png"), require("../../assets/images/hsr-details.png")],
};
const SIZE: Record<FilmKind, number> = { walk: 36, bike: 38, bus: 44, metro: 50, train: 50, hsr: 62 };
const BOX = 72;
/** The vehicle fades in over this long as the camera lands, and the last one out as it leaves. */
const FADE_S = 0.12;
// shortcut: the panels' heights at the default text size, measure them with onLayout if large text must fit.
const TOP = 104;
const BOTTOM = 148;
/** A chase leg's camera tilt. */
const TILT = 50;
/**
 * A camera command shows on the map about this many display frames after JS sends it (measured:
 * about 65 ms at 60 Hz on the emulator, 30 ms at 120 Hz on a Xiaomi 14), so a playing chase sends
 * each command that much early.
 */
const LEAD_FRAMES = 3.5;
/** The ribbon's thumb, across. */
const THUMB = 18;
type Spot = [lon: number, lat: number];

const lineName = (l: Leg, locale: Locale, tr: TFunction) =>
  routeName(l.route?.shortName, l.route?.shortNameEn, locale) ?? tr(`leg.${l.mode}`);
/** A card's line: where to get off, what to board and when, or when the trip ends. */
function say(it: Itinerary, cue: Cue, locale: Locale, tr: TFunction): string {
  const l = it.legs[cue.leg] as Leg;
  if (cue.do === "arrive") return tr("walk.eta", { time: formatTime(l.end.scheduled, locale) });
  const bike = l.mode === "BICYCLE";
  if (cue.do === "board")
    return bike
      ? tr("leg.pickUpBike", { station: l.from.bikeStation?.name ?? l.from.name })
      : tr("film.board", {
          line: lineName(l, locale, tr),
          place: l.from.name,
          time: formatTime(l.start.scheduled, locale),
        });
  if (bike) return tr("leg.returnBike", { station: l.to.bikeStation?.name ?? l.to.name });
  return l.stops
    ? tr("film.offAtStop", { place: l.to.name, stop: l.stops.length - 1 })
    : tr("leg.getOffAt", { place: l.to.name });
}

export default function FilmScreen() {
  const { index, trip } = useLocalSearchParams<{ index?: string; trip?: string }>();
  const plan = usePlan(useDraft((s) => s.submitted));
  const itinerary = TRIPS[trip ?? ""] ?? plan.data?.itineraries[Number(index)];
  return itinerary ? <TripFilm it={itinerary} /> : <Redirect href="/" />;
}

function TripFilm({ it }: { it: Itinerary }) {
  const params =
    useLocalSearchParams<
      Partial<Record<"index" | "trip" | "at" | "cam" | "bare" | "chase" | "walk" | "lead", string>>
    >();
  // `t` is the film's time here, so the words come from `tr`.
  const { t: tr } = useTranslation();
  const locale = useLocale();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const calm = useReducedMotion();
  // Reduced motion: no chase, an HSR leg is a step like the others.
  const chase = !calm && params.chase !== "0";
  const oldWalks = params.walk === "old";
  const film = useMemo(
    () =>
      planFilm(
        it,
        { width, height, top: insets.top + TOP, bottom: insets.bottom + BOTTOM },
        // Each card holds the scene for as long as its words take to read in this language.
        {
          chase,
          oldWalks,
          read: (card) => readSeconds(card.map((cue) => say(it, cue, locale, tr)).join(" "), locale),
        },
      ),
    [it, width, height, insets.top, insets.bottom, chase, oldWalks, locale, tr],
  );
  const { shots, seconds } = film;
  const route = useMemo(() => itineraryGeoJson(it), [it]);
  const camera = useRef<CameraRef>(null);

  const t = useSharedValue(0);
  const playing = useSharedValue(0);
  const [ready, setReady] = useState(false);
  const [on, setOn] = useState(false);
  /** The film has played to its end: its controls give way to what comes next. */
  const [done, setDone] = useState(false);
  /** The display's frame period in ms while the film plays: each frame moves it a quarter ms toward its own, which settles on the median. */
  const period = useSharedValue(1000 / 60);
  const frames = useFrameCallback(({ timeSincePreviousFrame: dt }) => {
    if (dt) period.value += dt > period.value ? 0.25 : -0.25;
  }, false);
  useEffect(() => frames.setActive(on), [frames, on]);
  const lead = params.lead === undefined ? null : Number(params.lead);
  /** The film second a chase camera command is for: LEAD_FRAMES ahead while playing. */
  const ahead = useDerivedValue(() => t.value + (playing.value * (lead ?? LEAD_FRAMES * period.value)) / 1000);
  /** The shot on screen: -1 is the whole trip before the first. */
  const [stage, setStage] = useState(-1);
  const [hud, setHud] = useState({ clock: formatTime(it.start, locale), kmh: 0, stop: 0, card: false });
  const shot = shots[Math.max(0, stage)] as Shot;
  const leg = it.legs[Math.max(0, stage)] as Leg;

  /** A chase leg's camera on a point of its line: tilted, the point held low in the frame, under the vehicle. */
  const aim = (zoom: number, center: Spot) => ({ center, zoom, pitch: TILT, padding: { top: height * 0.24 } });
  /** A chase leg's camera for film second `now`: put where the vehicle is then. */
  const follow = (now: number) => {
    const s = shots[shotAt(shots, now)] as Shot;
    if (!s.chase) return;
    const { zoom, pts } = s.chase;
    const at = Math.min(pts.length - 1.000001, Math.max(0, ((now - s.from) / (s.to - s.from)) * (pts.length - 1)));
    const [a, b, f] = [pts[Math.floor(at)] as Spot, pts[Math.floor(at) + 1] as Spot, at % 1];
    camera.current
      ?.setStop({ ...aim(zoom, [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]), duration: 0 })
      .catch(() => undefined);
  };
  const goto = (i: number, glide: boolean) => {
    if (params.cam) {
      const [lon, lat, zoom, pitch] = params.cam.split(",").map(Number) as [number, number, number, number];
      // The held point sits low in the frame, where a chase camera keeps its vehicle.
      camera.current
        ?.setStop({ center: [lon, lat], zoom, pitch, padding: { top: height * 0.24 }, duration: 0 })
        .catch(() => undefined);
      return setStage(i);
    }
    const to = i < 0 ? film.overview : (shots[i] as Shot);
    const move = i < 0 ? 0 : ((shots[i] as Shot).land - (shots[i] as Shot).glide) * 1000;
    const view = i < 0 ? undefined : (shots[i] as Shot).chase;
    const stop = view
      ? aim(view.zoom, view.pts[0] as Spot)
      : { center: to.center, zoom: to.zoom, pitch: 0, bearing: 0 };
    camera.current?.setStop({ ...stop, duration: glide ? move : 0, easing: "ease" }).catch(() => undefined);
    setStage(i);
  };
  /** The film's end. A test trip says so, with the frame period it measured. */
  const end = (ms: number) => {
    if (params.trip) console.log("film:end", ms.toFixed(2));
    setOn(false);
    setDone(true);
  };
  /** On to the route's own screen: back to it when the film was opened from there, in the film's place otherwise. */
  const proceed = () =>
    params.index === undefined
      ? goBack()
      : router.dismissTo({ pathname: "/itinerary/[index]", params: { index: params.index } });
  const play = (from = t.value >= seconds ? 0 : t.value) => {
    // A test trip says when it starts, for the tools that time its frames.
    if (params.trip) console.log("film:play");
    t.value = from;
    playing.value = 1;
    setOn(true);
    setDone(false);
    t.value = withTiming(seconds, { duration: (seconds - from) * 1000, easing: Easing.linear }, (done) => {
      if (!done) return;
      playing.set(0);
      runOnJS(end)(period.value);
    });
  };
  const pause = () => {
    cancelAnimation(t);
    playing.value = 0;
    setOn(false);
  };

  // Each stage's map is fetched before the film starts, so no camera move lands on blank tiles.
  const warm = async () => {
    // Not in the map's first moments: its own children are still mounting.
    await new Promise((r) => setTimeout(r, 500));
    for (const s of shots) {
      await camera.current?.setStop({ center: s.center, zoom: s.zoom, duration: 0 }).catch(() => undefined);
      await new Promise((r) => setTimeout(r, 350));
    }
    // A chase leg's own views, at five points of its line.
    for (const { chase: view } of shots)
      for (const p of view ? view.pts.filter((_, n) => n % 60 === 0) : []) {
        await camera.current?.setStop({ ...aim(view?.zoom ?? 0, p), duration: 0 }).catch(() => undefined);
        await new Promise((r) => setTimeout(r, 350));
      }
    goto(-1, false);
    await new Promise((r) => setTimeout(r, 600));
    setReady(true);
    // The film starts with the map warm: here, not in an effect, so the cover lifts in the same render.
    if (params.at !== undefined) t.set(Number(params.at));
    else if (calm) t.set((shots[0] as Shot).from);
    else play(0);
  };

  useAnimatedReaction(
    () => (t.value < (shots[0] as Shot).glide ? -1 : shotAt(shots, t.value)),
    (i, before) => {
      // Not on its first run: that one is during the first render.
      if (before !== null && i !== before) runOnJS(goto)(i, playing.value === 1);
    },
  );
  // A chase leg: the camera is sent after the vehicle each time the film's time changes.
  useAnimatedReaction(
    () => {
      const s = shots[shotAt(shots, t.value)] as Shot;
      return s.chase && ahead.value >= s.from ? ahead.value : null;
    },
    (now, before) => {
      if (now !== null && now !== before) runOnJS(follow)(now);
    },
  );
  useAnimatedReaction(
    () => {
      const s = shots[shotAt(shots, t.value)] as Shot;
      const p = poseAt(s, t.value);
      const d = new Date(p.clockMs + 8 * 3600_000);
      let stop = 0;
      for (const at of s.stops) if (at <= p.share + 1e-6) stop++;
      return {
        clock: `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`,
        kmh: p.kmh < 30 ? Math.round(p.kmh) : Math.round(p.kmh / 10) * 10,
        stop,
        card: t.value >= s.glide && t.value <= s.cardTo,
      };
    },
    (now, before) => {
      if (!before) return;
      if (now.clock !== before.clock || now.kmh !== before.kmh || now.stop !== before.stop || now.card !== before.card)
        runOnJS(setHud)(now);
    },
  );

  /** A held camera (`cam`) is not the stage the vehicle was placed for: the vehicle is pinned low instead. */
  const pinned = !!params.cam;
  // The vehicle: placed on the still map from the film's time alone, on the UI thread.
  const place = useAnimatedStyle(() => {
    const i = shotAt(shots, t.value);
    let s = shots[i] as Shot;
    if (pinned)
      return {
        opacity: 1,
        transform: [{ translateX: width / 2 - BOX / 2 }, { translateY: height * 0.62 - BOX / 2 }, { scale: 1 }],
      };
    let opacity = t.value < (shots[0] as Shot).glide ? 0 : 1;
    if (t.value < s.land) {
      // The camera is moving: the last vehicle fades where it stopped, then this one fades in as the camera lands.
      const leaving = t.value - s.glide < FADE_S && i > 0;
      opacity = leaving ? 1 - (t.value - s.glide) / FADE_S : Math.max(0, 1 - (s.land - t.value) / FADE_S);
      if (leaving) s = shots[i - 1] as Shot;
    }
    // On a chase leg the vehicle stays where the camera holds its point of the line.
    const p = s.chase ? { x: width / 2, y: height * 0.62 } : poseAt(s, t.value);
    // A walker bobs with each step; every vehicle settles from a little large as it sets off.
    const bob = s.kind === "walk" && t.value > s.from && t.value < s.to ? Math.sin(t.value * 19) * 2 : 0;
    const pop = 1 + 0.18 * Math.max(0, 1 - Math.abs(t.value - s.from) / 0.22);
    return { opacity, transform: [{ translateX: p.x - BOX / 2 }, { translateY: p.y - BOX / 2 + bob }, { scale: pop }] };
  });
  const turn = useAnimatedStyle(() => {
    const i = shotAt(shots, t.value);
    // The last vehicle keeps its heading while it fades where it stopped.
    const leaving = t.value < (shots[i] as Shot).land && t.value - (shots[i] as Shot).glide < FADE_S && i > 0;
    const s = (leaving ? shots[i - 1] : shots[i]) as Shot;
    const p = poseAt(s, t.value);
    const u = Math.min(1, Math.max(0, (t.value - s.from) / (s.to - s.from)));
    const moving = u > 0 && u < 1 ? 1 : 0;
    if (s.kind === "walk") return { transform: [{ rotate: "0deg" }, { scaleY: 1 }] };
    // A bike leans from side to side; a bus sways on its springs; the HSR stretches at speed.
    if (s.kind === "bike")
      return { transform: [{ rotate: `${Math.sin(t.value * 12) * 7 * moving}deg` }, { scaleY: 1 }] };
    const sway = s.kind === "bus" ? Math.sin(t.value * 16) * 2.5 * moving : 0;
    // On a chase leg the map is tilted, so the line's direction on the screen leans toward the horizontal.
    const rad = (p.bearing * Math.PI) / 180;
    const flat = Math.cos((TILT * Math.PI) / 180);
    const bearing = s.chase ? (Math.atan2(Math.sin(rad), Math.cos(rad) * flat) * 180) / Math.PI : p.bearing;
    return {
      transform: [
        { rotate: `${bearing + sway}deg` },
        { scaleY: s.kind === "hsr" ? 1 + 0.22 * Math.sin(Math.PI * u) : 1 },
      ],
    };
  });

  /** The ribbon's width, as laid out: the row less its buttons. */
  const [track, setTrack] = useState(width - 32 - 56);
  /** The film's whole time runs along the ribbon's rail, which ends half a thumb inside each end: the thumb never leaves it. */
  const rail = track - THUMB;
  const thumb = useAnimatedStyle(() => ({ transform: [{ translateX: (t.value / seconds) * rail }] }));
  /** A tap on a leg: play from its start, or stand on it when motion is reduced. */
  const jump = (i: number) => {
    const s = shots[Math.min(shots.length - 1, Math.max(0, i))] as Shot;
    if (calm) t.set(s.from);
    else play(s.glide);
  };
  const scrub = Gesture.Pan()
    .minDistance(0)
    .onBegin((e) => {
      cancelAnimation(t);
      playing.set(0);
      runOnJS(setOn)(false);
      t.set(Math.min(seconds, Math.max(0, ((e.x - THUMB / 2) / rail) * seconds)));
    })
    .onUpdate((e) => {
      t.set(Math.min(seconds, Math.max(0, ((e.x - THUMB / 2) / rail) * seconds)));
    });

  const ends = useMemo<GeoJSON.FeatureCollection<GeoJSON.Point>>(() => {
    const [a, b] = stage < 0 ? [(it.legs[0] as Leg).from, (it.legs.at(-1) as Leg).to] : [leg.from, leg.to];
    return {
      type: "FeatureCollection",
      features: [a, b].map((p) => ({
        type: "Feature",
        properties: {},
        geometry: { type: "Point", coordinates: [p.lon, p.lat] },
      })),
    };
  }, [it, leg, stage]);
  const ride = shot.kind !== "walk" && shot.kind !== "bike";
  const step = Math.max(0, stage);

  return (
    <View style={styles.fill}>
      <TransitMap center={film.overview.center} zoom={film.overview.zoom} cameraRef={camera} onReady={warm}>
        <RouteLayers data={route} />
        <GeoJSONSource id="film-ends" data={ends}>
          <Layer
            id="film-ends"
            type="circle"
            paint={{
              "circle-radius": 6,
              "circle-color": "#FFFFFF",
              "circle-stroke-width": 3,
              "circle-stroke-color": stage < 0 ? theme.tint : shot.color,
            }}
          />
        </GeoJSONSource>
      </TransitMap>

      <Animated.View pointerEvents="none" style={[styles.vehicle, place, !!params.bare && styles.gone]}>
        <Animated.View style={[styles.center, turn]}>
          {ride ? (
            (SPRITES[shot.kind as keyof typeof SPRITES] as number[]).map((source, n) => (
              <Image
                key={source}
                source={source}
                style={[
                  styles.sprite,
                  { width: SIZE[shot.kind], height: SIZE[shot.kind] },
                  n === 0 && { tintColor: shot.color },
                ]}
              />
            ))
          ) : (
            <View
              style={[
                styles.badge,
                {
                  width: SIZE[shot.kind],
                  height: SIZE[shot.kind],
                  backgroundColor: shot.kind === "bike" ? shot.color : theme.tint,
                },
              ]}
            >
              <Icon
                name={shot.kind as "walk" | "bike"}
                size={22}
                color={shot.kind === "bike" ? "#111827" : "#FFFFFF"}
              />
            </View>
          )}
        </Animated.View>
        {hud.kmh > 0 && (
          <View style={[styles.speed, { backgroundColor: theme.sheet, borderColor: theme.border }]}>
            <Text style={[styles.speedText, { color: theme.text }]}>{hud.kmh} km/h</Text>
          </View>
        )}
      </Animated.View>

      <View
        style={[
          styles.top,
          { top: insets.top + 8, backgroundColor: theme.sheet, borderColor: theme.border },
          params.bare === "1" && styles.gone,
        ]}
      >
        <View style={styles.row}>
          <Text style={[styles.clock, { color: theme.text }]}>{hud.clock}</Text>
          <Text style={[styles.what, { color: theme.textSecondary }]} numberOfLines={1}>
            {stage < 0
              ? tr("walk.left", {
                  minutes: Math.round(it.durationSeconds / 60),
                  distance: formatDistance(it.legs.reduce((m, l) => m + l.distanceMeters, 0)),
                })
              : `${lineName(leg, locale, tr)} · ${ride && shot.stops.length ? tr("film.stopOf", { n: hud.stop, total: shot.stops.length }) : formatDistance(shot.meters)}`}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={tr("vehicle.close")}
            hitSlop={10}
            onPress={goBack}
            style={[styles.close, { backgroundColor: theme.fill }]}
          >
            <Icon name="x" size={14} color={theme.onFill} />
          </Pressable>
        </View>
        <View style={styles.row}>
          {shots.map((s, i) => (
            <Pressable
              // biome-ignore lint/suspicious/noArrayIndexKey: the legs of one trip never reorder
              key={i}
              accessibilityRole="button"
              accessibilityLabel={lineName(it.legs[i] as Leg, locale, tr)}
              onPress={() => jump(i)}
              style={[styles.chip, { backgroundColor: i === stage ? s.color : theme.fill }]}
            >
              <Icon
                name={modeIcon((it.legs[i] as Leg).mode, (it.legs[i] as Leg).route?.id)}
                size={16}
                color={i === stage ? (s.kind === "bike" ? "#111827" : "#FFFFFF") : theme.onFill}
              />
            </Pressable>
          ))}
        </View>
      </View>

      <View
        style={[
          styles.bottom,
          { paddingBottom: insets.bottom + 10, backgroundColor: theme.sheet, borderColor: theme.border },
          params.bare === "1" && styles.gone,
        ]}
      >
        <View style={styles.card}>
          {hud.card && shot.card ? (
            shot.card.map((cue, n) => (
              <Text
                key={cue.do}
                numberOfLines={2}
                style={[n ? styles.cardNext : styles.cardFirst, { color: n ? theme.textSecondary : theme.text }]}
              >
                {say(it, cue, locale, tr)}
              </Text>
            ))
          ) : (
            <Text style={[styles.cardNext, { color: theme.textTertiary }]}>
              {stage < 0
                ? tr("film.whole")
                : tr("common.minutes", { count: Math.round((shot.endMs - shot.startMs) / 60_000) })}
            </Text>
          )}
        </View>
        {calm ? (
          <View style={styles.row}>
            <Pressable style={[styles.button, { backgroundColor: theme.fill }]} onPress={() => jump(step - 1)}>
              <Text style={{ color: theme.text }}>{tr("common.back")}</Text>
            </Pressable>
            <Text style={[styles.what, { color: theme.textSecondary }]}>
              {tr("film.step", { n: step + 1, total: shots.length })}
            </Text>
            {step < shots.length - 1 ? (
              <>
                <Pressable
                  accessibilityRole="button"
                  style={[styles.button, { backgroundColor: theme.fill }]}
                  onPress={proceed}
                >
                  <Text style={{ color: theme.text }}>{tr("film.skip")}</Text>
                </Pressable>
                <Pressable style={[styles.button, { backgroundColor: theme.tint }]} onPress={() => jump(step + 1)}>
                  <Text style={{ color: "#FFFFFF" }}>{tr("journey.skip")}</Text>
                </Pressable>
              </>
            ) : (
              <Pressable style={[styles.button, { backgroundColor: theme.tint }]} onPress={proceed}>
                <Text style={{ color: "#FFFFFF" }}>{tr("film.continue")}</Text>
              </Pressable>
            )}
          </View>
        ) : done ? (
          <View style={styles.row}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={tr("film.replay")}
              style={[styles.button, { backgroundColor: theme.fill }]}
              onPress={() => play(0)}
            >
              <Icon name="refresh" size={20} color={theme.onFill} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              style={[styles.button, styles.grow, { backgroundColor: theme.tint }]}
              onPress={proceed}
            >
              <Text style={styles.playText}>{tr("film.continue")}</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.row}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={tr(on ? "film.pause" : "film.play")}
              style={[styles.button, { backgroundColor: theme.tint }]}
              onPress={() => (on ? pause() : play())}
            >
              <Text style={styles.playText}>{on ? "II" : "▶"}</Text>
            </Pressable>
            <GestureDetector gesture={scrub}>
              <View style={[styles.track, styles.grow]} onLayout={(e) => setTrack(e.nativeEvent.layout.width)}>
                {/* The rail under the legs: the film's time is all on it. A leg's own line is only the time its
                    vehicle moves, so the thumb is on a line exactly while something moves along one on the map;
                    the camera's moves and the still moments for reading show as bare rail. */}
                <View style={[styles.rail, { width: rail, backgroundColor: theme.border }]} />
                {shots.map((s, i) => (
                  <View
                    // biome-ignore lint/suspicious/noArrayIndexKey: the legs of one trip never reorder
                    key={i}
                    style={{
                      position: "absolute",
                      left: THUMB / 2 + (s.from / seconds) * rail,
                      width: Math.max(2, ((s.to - s.from) / seconds) * rail),
                      height: s.kind === "walk" ? 3 : 7,
                      borderRadius: 4,
                      backgroundColor: s.kind === "walk" ? theme.icon : s.color,
                    }}
                  />
                ))}
                <Animated.View
                  style={[styles.thumb, { backgroundColor: theme.text, borderColor: theme.sheet }, thumb]}
                />
              </View>
            </GestureDetector>
            {/* Where Continue comes at the film's end: the way on is always in this corner. */}
            <Pressable
              accessibilityRole="button"
              hitSlop={{ top: 4, bottom: 4, right: 8 }}
              style={[styles.button, styles.skip, { backgroundColor: theme.fill }]}
              onPress={proceed}
            >
              <Text style={[styles.skipText, { color: theme.text }]}>{tr("film.skip")}</Text>
            </Pressable>
          </View>
        )}
      </View>

      {!ready && (
        <View style={[styles.fill, styles.cover, { backgroundColor: theme.background }]}>
          <ActivityIndicator color={theme.textSecondary} />
          <Text style={{ color: theme.textSecondary }}>{tr("common.loading")}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0 },
  /** `&bare=1`: the map alone, for stills; `&bare=2`: all but the vehicle. */
  gone: { display: "none" },
  cover: { alignItems: "center", justifyContent: "center", gap: 12 },
  close: { width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  vehicle: {
    position: "absolute",
    left: 0,
    top: 0,
    width: BOX,
    height: BOX,
    alignItems: "center",
    justifyContent: "center",
  },
  center: { alignItems: "center", justifyContent: "center" },
  sprite: { position: "absolute" },
  badge: { borderRadius: 999, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: "#FFFFFF" },
  speed: {
    position: "absolute",
    top: BOX - 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 9,
    borderWidth: StyleSheet.hairlineWidth,
  },
  speedText: { fontSize: 11, fontWeight: "600", fontVariant: ["tabular-nums"] },
  top: {
    position: "absolute",
    left: 12,
    right: 12,
    padding: 12,
    gap: 8,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
  },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  clock: { fontSize: 24, fontWeight: "700", fontVariant: ["tabular-nums"] },
  what: { flex: 1, fontSize: 14 },
  chip: { width: 32, height: 28, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  bottom: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 16,
    paddingTop: 12,
    gap: 10,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
  },
  card: { minHeight: 58, justifyContent: "center", gap: 2 },
  cardFirst: { fontSize: 16, fontWeight: "700" },
  cardNext: { fontSize: 14 },
  button: {
    minWidth: 48,
    height: 44,
    paddingHorizontal: 14,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  grow: { flex: 1 },
  playText: { color: "#FFFFFF", fontSize: 16, fontWeight: "700" },
  track: { height: 44, justifyContent: "center" },
  rail: { position: "absolute", left: THUMB / 2, height: 2, borderRadius: 1 },
  thumb: { position: "absolute", left: 0, width: THUMB, height: THUMB, borderRadius: THUMB / 2, borderWidth: 3 },
  /** Clear of the ribbon's end, so a reach for the thumb there does not skip the film. */
  skip: { marginLeft: 8 },
  skipText: { fontSize: 15, fontWeight: "600" },
});
