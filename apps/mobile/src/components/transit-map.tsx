import {
  Camera,
  type CameraRef,
  Layer,
  Map as MapLibreMap,
  type MapRef,
  type TrackUserLocation,
  UserLocation,
  useCurrentPosition,
  type ViewStateChangeEvent,
} from "@maplibre/maplibre-react-native";
import { type ReactNode, type Ref, type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { type NativeSyntheticEvent, Platform, StyleSheet, useWindowDimensions } from "react-native";
import {
  SensorType,
  useAnimatedReaction,
  useAnimatedSensor,
  useReducedMotion,
  useSharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { StyleLoads } from "@/components/stop-badges";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { MAP_STYLES } from "@/lib/config";
import { useAppActive } from "@/lib/hooks";
import {
  androidPose,
  enterMs,
  LOWERED,
  type Look,
  type LookEvent,
  lookCenter,
  lookFrame,
  lookStep,
  lookZoom,
  turnBetween,
} from "@/lib/lift";
import { DARK } from "@/lib/map-style";
import { useSettings } from "@/lib/store";

/**
 * The basemap's tiles stop at z14, so past about z19 nothing new appears, but MapLibre rebuilds each
 * z14 tile at ever larger scale: on a Xiaomi 14 dragging fell to 40 fps at z24 and the app grew by
 * 230 MB, enough to make Android kill other apps.
 */
const MAX_ZOOM = 19;
/**
 * GPS jitter under this many meters doesn't move the rider's dot: each move is a one-second
 * animation that redraws the map 120 times, every few seconds while standing still.
 */
const MIN_MOVE_METERS = 2;
/** Walking pace, in m/s, at which a heading-follow map turns with the rider. */
const WALKING = 0.5;
/** A heading-follow map keeps turning this long after the rider's last step, or after a recenter. */
const TURN_MS = 10_000;
/** Lift to look (lib/lift): how long the camera takes to come back flat, and to move when the sheet does. */
const BACK_MS = 400;
const REFRAME_MS = 300;
/** The look view's zoom follows the distance to the next turn no faster than this many levels a second. */
const ZOOM_PER_SECOND = 0.5;
/**
 * The look view's buildings fade in as the camera lifts and out as it flattens: a fade is the calm
 * way to bring in something that fills the screen (Apple's motion guidance), and it costs the
 * phone nothing, where growing them would rebuild every building on each frame. A little
 * see-through, so a tower beside the rider does not hide the streets behind it.
 */
const BUILDINGS_FADE_MS = 500;
const BUILDINGS_OPACITY = 0.8;
/**
 * A floor's height in meters, and the floors of a building whose height nobody has recorded
 * (three in four in Taipei, nearly all elsewhere). Where floors are recorded their median is 4 and
 * a quarter have 3 or fewer (7,517 buildings in five downtown tiles, Nov 2026); unrecorded ones are
 * more often ordinary homes, so 3. OpenMapTiles, whose style this map is built on, assumes 5 m.
 */
const FLOOR_METERS = 3.2;
const UNKNOWN_FLOORS = 3;

interface Props {
  center: [number, number];
  zoom?: number;
  bounds?: [number, number, number, number] | null;
  cameraRef?: RefObject<CameraRef | null>;
  mapRef?: Ref<MapRef>;
  /** Show the rider's position; "heading" adds the way they are facing. */
  showUser?: boolean | "heading";
  /** Keep the camera on the rider (a guided walk); the map drops it when the rider pans. */
  follow?: TrackUserLocation | null;
  onFollowChange?: (follow: TrackUserLocation | null) => void;
  onRegionWillChange?: (e: NativeSyntheticEvent<ViewStateChangeEvent>) => void;
  onRegionDidChange?: (e: NativeSyntheticEvent<ViewStateChangeEvent>) => void;
  /** A tap on the map; a source that handles its own taps stops them reaching here. */
  onPress?: () => void;
  /** The map has loaded; camera moves requested before this are dropped. */
  onReady?: () => void;
  /** Lift to look, when on in Settings: holding the phone upright turns the map to the way ahead (lib/lift). */
  lift?: boolean;
  /** For that view: meters to the next turn, and the points of the map's top and bottom the screen covers. */
  ahead?: number;
  covered?: { top: number; bottom: number };
  /**
   * The same view asked for (the map's locate button), however the phone is held and whatever
   * Settings say, until a gesture hands the camera back; "soon" only gets its buildings ready.
   */
  look?: boolean | "soon";
  children?: ReactNode;
}

/** MapLibre map with our light or dark style and attribution on (required by OpenStreetMap). */
export function TransitMap({
  center,
  zoom = 15,
  bounds,
  cameraRef,
  mapRef,
  showUser,
  follow,
  onFollowChange,
  onRegionWillChange,
  onRegionDidChange,
  onPress,
  onReady,
  lift = false,
  ahead,
  covered,
  look: asked = false,
  children,
}: Props) {
  const scheme = useColorScheme() === "dark" ? "dark" : "light";
  const [loads, setLoads] = useState(0);
  const ownCamera = useRef<CameraRef>(null);
  const camera = cameraRef ?? ownCamera;
  const look = useLook(lift, camera, { follow, onFollowChange, ahead, covered, look: asked });
  // Resting: following the rider's heading, but they stand still, so the camera stays put.
  const turning = useTurning(follow === "heading");
  const resting = follow === "heading" && !turning;
  // Native tracking is off while resting, and while the look camera has the map.
  const untracked = resting || look.view !== "map";
  return (
    <MapLibreMap
      ref={mapRef}
      style={StyleSheet.absoluteFill}
      mapStyle={MAP_STYLES[scheme]}
      attribution
      logo={false}
      onRegionWillChange={(e) => {
        // Native tracking is off then, so a gesture has to drop the follow here.
        if (e.nativeEvent.userInteraction && look.view !== "map") look.hand();
        else if (e.nativeEvent.userInteraction && resting) onFollowChange?.(null);
        onRegionWillChange?.(e);
      }}
      onRegionDidChange={(e) => {
        look.seen(e.nativeEvent.bearing);
        onRegionDidChange?.(e);
      }}
      onPress={onPress}
      onDidFinishLoadingMap={onReady}
      onDidFinishLoadingStyle={() => setLoads((n) => n + 1)}
    >
      <Camera
        ref={camera}
        maxZoom={MAX_ZOOM}
        initialViewState={bounds ? { bounds, padding: { top: 60, bottom: 60, left: 40, right: 40 } } : { center, zoom }}
        trackUserLocation={untracked ? undefined : (follow ?? undefined)}
        onTrackUserLocationChange={
          onFollowChange &&
          ((e) => {
            const mode = e.nativeEvent.trackUserLocation;
            // Turning tracking off echoes back as none; only the rider's own gesture drops the follow.
            if (mode || !untracked) onFollowChange(mode);
          })
        }
      />
      {look.sensor}
      {look.buildings && (
        // In the style from the start of the walk, unseen, so lifting only has to fade them in.
        // Keyed by the style's loads: a change of light or dark mode drops a layer on the style's own source.
        <Layer
          key={loads}
          id="look-buildings"
          type="fill-extrusion"
          source="buildings"
          source-layer="building"
          beforeId="waterway_line_label"
          minzoom={15}
          filter={["!=", ["get", "is_underground"], true]}
          paint={{
            "fill-extrusion-opacity-transition": { duration: BUILDINGS_FADE_MS, delay: 0 },
            "fill-extrusion-opacity": look.view === "look" || look.view === "held" ? BUILDINGS_OPACITY : 0,
            // Dark: the lighter edge colour, as MapLibre shades a wall to half its colour, and half
            // of the flat buildings' colour is the land's.
            "fill-extrusion-color": scheme === "dark" ? DARK.buildingEdge : "hsl(35,8%,85%)",
            "fill-extrusion-height": [
              "coalesce",
              ["get", "height"],
              ["*", ["coalesce", ["get", "num_floors"], UNKNOWN_FLOORS], FLOOR_METERS],
            ],
            "fill-extrusion-base": ["coalesce", ["get", "min_height"], 0],
          }}
        />
      )}
      {showUser && <UserLocation heading={showUser === "heading"} minDisplacement={MIN_MOVE_METERS} />}
      <StyleLoads.Provider value={loads}>{children}</StyleLoads.Provider>
    </MapLibreMap>
  );
}

/**
 * Whether a heading-follow map should turn with the rider now. Tracking the heading turns the
 * camera on every compass tick, even standing still: on a Xiaomi 14 the map and the screen redrew
 * 120 times a second at 150% CPU. So it turns while the rider walks, and for TURN_MS after their
 * last step or a recenter; standing still, the map rests as it last turned.
 */
function useTurning(on: boolean) {
  const position = useCurrentPosition({ enabled: on });
  const step = position && (position.coords.speed ?? 0) >= WALKING ? position.timestamp : undefined;
  const [lastStep, setLastStep] = useState(step);
  if (step !== undefined && step !== lastStep) setLastStep(step);
  const [turning, setTurning] = useState(true);
  // biome-ignore lint/correctness/useExhaustiveDependencies: each new step restarts the countdown.
  useEffect(() => {
    if (!on) return;
    setTurning(true);
    const id = setTimeout(() => setTurning(false), TURN_MS);
    return () => clearTimeout(id);
  }, [on, lastStep]);
  return on && turning;
}

type LookView = "map" | "look" | "held" | "back";

/** Whether this phone can show the look view: Android only (its sensor's axes are checked on a phone; iOS reports another reference frame), and not with reduced motion. */
export function useCanLook() {
  const reduce = useReducedMotion();
  return Platform.OS === "android" && !reduce;
}

/**
 * Lift to look's camera (lib/lift). On a walk the phone's rotation sensor is read about 60 times a
 * second; held upright, the camera tilts, zooms in and turns with the phone, with the rider low on
 * the screen and the way ahead above. A gesture hands the camera to the rider until the phone is
 * lowered; lowering it eases the map back flat, and native tracking takes over again.
 */
function useLook(
  enabled: boolean,
  cameraRef: RefObject<CameraRef | null>,
  {
    follow,
    onFollowChange,
    ahead,
    covered,
    look: asked,
  }: Pick<Props, "follow" | "onFollowChange" | "ahead" | "covered" | "look">,
) {
  const chosen = useSettings((s) => s.lift);
  const buildings = useSettings((s) => s.liftBuildings);
  const tiltFollow = useSettings((s) => s.liftTilt);
  const can = useCanLook();
  const active = useAppActive();
  // By lifting the phone where the screen and Settings allow it, or asked for outright.
  const on = ((enabled && chosen) || asked === true) && can && active;
  const { height } = useWindowDimensions();
  const position = useCurrentPosition({ enabled: on });
  const [lifted, setLifted] = useState(false);
  const [view, setView] = useState<LookView>("map");
  const wanted = on && lifted;
  if (wanted && (view === "map" || view === "back")) setView("look");
  if (!wanted && (view === "look" || view === "held")) setView("back");
  // Recenter while lifted: the rider took the camera with a gesture, and now asks to be followed again.
  if (wanted && view === "held" && follow) setView("look");
  // Off (the walk ended, the app went behind): the sensor starts again lowered, and so does this.
  if (!on && lifted) setLifted(false);

  // Read by the sensor's callbacks, which outlive a render.
  const now = useRef({ view, settles: 0, held: false, bearing: 0, zoom: 0, moved: 0 });
  const aim = useRef({ heading: 0, pitch: 0 });
  const rider = useRef<{ lat: number; lon: number }>(undefined);
  const top = covered?.top ?? 0;
  const bottom = covered?.bottom ?? 0;
  const turnAhead = useRef(ahead);
  useEffect(() => {
    turnAhead.current = ahead;
  }, [ahead]);
  /** Moves the camera to the look view; `lifting` goes straight to the zoom that frames the next turn. */
  const move = useCallback(
    (duration: number, easing: "linear" | "ease", lifting = false) => {
      const { heading, pitch } = aim.current;
      const r = rider.current;
      if (!r) {
        cameraRef.current?.setStop({ bearing: heading, pitch, duration, easing }).catch(() => undefined);
        return;
      }
      const frame = lookFrame(height, top, bottom);
      const fitted = lookZoom(turnAhead.current, r.lat, pitch, height, frame);
      // Between lifts the zoom creeps to the fitted one, however often the camera moves.
      const step = (ZOOM_PER_SECOND * Math.min(1000, Date.now() - now.current.moved)) / 1000;
      // No look zoom yet (the lift came before the first position): start at the fitted one, not at 0.
      const from = now.current.zoom || fitted;
      const zoom = lifting ? fitted : from + Math.max(-step, Math.min(step, fitted - from));
      now.current.zoom = zoom;
      now.current.moved = Date.now();
      cameraRef.current
        ?.setStop({
          center: lookCenter(r, heading, pitch, height, zoom, frame.rider),
          zoom,
          bearing: heading,
          pitch,
          duration,
          easing,
        })
        .catch(() => undefined);
    },
    [cameraRef, height, top, bottom],
  );
  // The latest one, for the timers and the sensor's callback.
  const moveNow = useRef(move);
  useEffect(() => {
    moveNow.current = move;
  }, [move]);

  const onEvent = useCallback((kind: LookEvent["kind"], heading: number, pitch: number, ms: number) => {
    aim.current = { heading, pitch };
    if (kind === "lift") setLifted(true);
    else if (kind === "drop") setLifted(false);
    else if (now.current.view === "look" && Date.now() >= now.current.settles) moveNow.current(ms, "linear");
  }, []);

  useEffect(() => {
    now.current.view = view;
    if (view === "held") now.current.held = true;
    if (view === "look") {
      now.current.held = false;
      const lifted = aim.current;
      const ms = enterMs(turnBetween(now.current.bearing, lifted.heading));
      now.current.settles = Date.now() + 50 + ms;
      // A moment for native tracking to let go of the camera first.
      const enter = setTimeout(() => moveNow.current(ms, "ease", true), 50);
      // Moves are held back while the camera lifts; if the phone turned meanwhile, catch up after.
      const catchUp = setTimeout(() => aim.current !== lifted && moveNow.current(200, "linear"), 50 + ms);
      return () => {
        clearTimeout(enter);
        clearTimeout(catchUp);
      };
    }
    if (view === "back") {
      // Flat again, over the rider, unless they had taken the camera.
      const r = now.current.held ? undefined : rider.current;
      cameraRef.current
        ?.setStop({ ...(r && { center: [r.lon, r.lat] }), pitch: 0, duration: BACK_MS, easing: "ease" })
        .catch(() => undefined);
      const id = setTimeout(() => {
        // A gesture can cut the ease short; the map must not stay tilted under native tracking.
        cameraRef.current?.setStop({ pitch: 0, duration: 0 }).catch(() => undefined);
        setView("map");
      }, BACK_MS);
      return () => clearTimeout(id);
    }
  }, [view, cameraRef]);

  // The rider walked on: the camera keeps them where they stand on the screen.
  useEffect(() => {
    if (!position) return;
    rider.current = { lat: position.coords.latitude, lon: position.coords.longitude };
    if (now.current.view === "look" && Date.now() >= now.current.settles) moveNow.current(1000, "linear");
  }, [position]);

  // The sheet moved, which makes move anew: the rider stays in the map it leaves free.
  useEffect(() => {
    if (now.current.view === "look" && Date.now() >= now.current.settles) move(REFRAME_MS, "ease");
  }, [move]);

  const hand = useCallback(() => {
    // Set here too: when the screen stops asking for the view in the same breath, "held" never gets its effect.
    now.current.held = true;
    if (now.current.view === "look") setView("held");
    onFollowChange?.(null);
  }, [onFollowChange]);

  /** The map's bearing after each camera move: how far the lift has to turn it. */
  const seen = useCallback((bearing: number) => {
    now.current.bearing = bearing;
  }, []);

  // Asked for, the view keeps its own tilt: a phone held low to read would lay it flat.
  const sensor = on ? (
    <LiftSensor tiltFollow={tiltFollow && asked !== true} always={asked === true} onEvent={onEvent} />
  ) : null;
  return { view, sensor, buildings: (on || (asked === "soon" && can)) && buildings, hand, seen };
}

/** The rotation sensor, mounted only while the map may lift: it reads the phone about 60 times a second. */
function LiftSensor({
  tiltFollow,
  always,
  onEvent,
}: {
  tiltFollow: boolean;
  always: boolean;
  onEvent: (kind: LookEvent["kind"], heading: number, pitch: number, ms: number) => void;
}) {
  const rotation = useAnimatedSensor(SensorType.ROTATION, { interval: 16, adjustToInterfaceOrientation: false });
  const look = useSharedValue<Look>(LOWERED);
  useAnimatedReaction(
    () => rotation.sensor.value,
    (v) => {
      // Before the sensor's first reading the value is all zeros, which would read as facing north.
      if (v.qw === 0 && v.qx === 0 && v.qy === 0 && v.qz === 0) return;
      const [next, e] = lookStep(look.value, androidPose(v.qx, v.qy, v.qz, v.qw), Date.now(), tiltFollow, always);
      look.value = next;
      if (e) scheduleOnRN(onEvent, e.kind, e.heading, e.pitch, e.ms);
    },
    [tiltFollow, always, onEvent],
  );
  return null;
}
