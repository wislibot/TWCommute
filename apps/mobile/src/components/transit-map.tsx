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
import { androidPose, LOWERED, type Look, type LookEvent, lookCenter, lookStep } from "@/lib/lift";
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
/** Lift to look (lib/lift): the camera's zoom, and how long it takes to lift into the view and to come back. */
const LOOK_ZOOM = 17.5;
const ENTER_MS = 500;
const BACK_MS = 400;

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
  children,
}: Props) {
  const scheme = useColorScheme() === "dark" ? "dark" : "light";
  const [loads, setLoads] = useState(0);
  const ownCamera = useRef<CameraRef>(null);
  const camera = cameraRef ?? ownCamera;
  const look = useLook(lift, camera, onFollowChange);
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
      onRegionDidChange={onRegionDidChange}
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
      {look.buildings && look.view !== "map" && (
        <Layer
          id="look-buildings"
          type="fill-extrusion"
          source="buildings"
          source-layer="building"
          beforeId="waterway_line_label"
          minzoom={15}
          // Only buildings of known height: a guessed one would put a false skyline in view.
          filter={["any", ["has", "height"], ["has", "num_floors"]]}
          paint={{
            "fill-extrusion-color": scheme === "dark" ? DARK.building : "hsl(35,8%,85%)",
            "fill-extrusion-height": ["coalesce", ["get", "height"], ["*", ["get", "num_floors"], 3.2]],
            "fill-extrusion-base": ["coalesce", ["get", "min_height"], 0],
            "fill-extrusion-opacity": 0.8,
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

/**
 * Lift to look's camera (lib/lift). On a walk the phone's rotation sensor is read about 60 times a
 * second; held upright, the camera tilts, zooms in and turns with the phone, with the rider low on
 * the screen and the way ahead above. A gesture hands the camera to the rider until the phone is
 * lowered; lowering it eases the map back flat, and native tracking takes over again.
 */
function useLook(
  enabled: boolean,
  cameraRef: RefObject<CameraRef | null>,
  onFollowChange?: (follow: TrackUserLocation | null) => void,
) {
  const chosen = useSettings((s) => s.lift);
  const buildings = useSettings((s) => s.liftBuildings);
  const tiltFollow = useSettings((s) => s.liftTilt);
  const reduce = useReducedMotion();
  const active = useAppActive();
  // Android only: its sensor's axes are checked on a phone; iOS reports another reference frame.
  const on = enabled && chosen && Platform.OS === "android" && !reduce && active;
  const { height } = useWindowDimensions();
  const position = useCurrentPosition({ enabled: on });
  const [lifted, setLifted] = useState(false);
  const [view, setView] = useState<LookView>("map");
  const wanted = on && lifted;
  if (wanted && (view === "map" || view === "back")) setView("look");
  if (!wanted && (view === "look" || view === "held")) setView("back");
  // Off (the walk ended, the app went behind): the sensor starts again lowered, and so does this.
  if (!on && lifted) setLifted(false);

  // Read by the sensor's callbacks, which outlive a render.
  const now = useRef({ view, settles: 0, held: false });
  const aim = useRef({ heading: 0, pitch: 0 });
  const rider = useRef<{ lat: number; lon: number }>(undefined);
  const move = useCallback(
    (duration: number, easing: "linear" | "ease", zoom?: number) => {
      const { heading, pitch } = aim.current;
      const r = rider.current;
      cameraRef.current
        ?.setStop({
          ...(r && { center: lookCenter(r, heading, pitch, height, LOOK_ZOOM) }),
          ...(zoom !== undefined && { zoom }),
          bearing: heading,
          pitch,
          duration,
          easing,
        })
        .catch(() => undefined);
    },
    [cameraRef, height],
  );

  const onEvent = useCallback(
    (kind: LookEvent["kind"], heading: number, pitch: number, ms: number) => {
      aim.current = { heading, pitch };
      if (kind === "lift") setLifted(true);
      else if (kind === "drop") setLifted(false);
      else if (now.current.view === "look" && Date.now() >= now.current.settles) move(ms, "linear");
    },
    [move],
  );

  useEffect(() => {
    now.current.view = view;
    if (view === "held") now.current.held = true;
    if (view === "look") {
      now.current.held = false;
      now.current.settles = Date.now() + 50 + ENTER_MS;
      const lifted = aim.current;
      // A moment for native tracking to let go of the camera first.
      const enter = setTimeout(() => move(ENTER_MS, "ease", LOOK_ZOOM), 50);
      // Moves are held back while the camera lifts; if the phone turned meanwhile, catch up after.
      const catchUp = setTimeout(() => aim.current !== lifted && move(200, "linear"), 50 + ENTER_MS);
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
  }, [view, move, cameraRef]);

  // The rider walked on: the camera keeps them where they stand on the screen.
  useEffect(() => {
    if (!position) return;
    rider.current = { lat: position.coords.latitude, lon: position.coords.longitude };
    if (now.current.view === "look" && Date.now() >= now.current.settles) move(1000, "linear");
  }, [position, move]);

  const hand = useCallback(() => {
    if (now.current.view === "look") setView("held");
    onFollowChange?.(null);
  }, [onFollowChange]);

  const sensor = on ? <LiftSensor tiltFollow={tiltFollow} onEvent={onEvent} /> : null;
  return { view, sensor, buildings, hand };
}

/** The rotation sensor, mounted only while the map may lift: it reads the phone about 60 times a second. */
function LiftSensor({
  tiltFollow,
  onEvent,
}: {
  tiltFollow: boolean;
  onEvent: (kind: LookEvent["kind"], heading: number, pitch: number, ms: number) => void;
}) {
  const rotation = useAnimatedSensor(SensorType.ROTATION, { interval: 16, adjustToInterfaceOrientation: false });
  const look = useSharedValue<Look>(LOWERED);
  useAnimatedReaction(
    () => rotation.sensor.value,
    (v) => {
      const [next, e] = lookStep(look.value, androidPose(v.qx, v.qy, v.qz, v.qw), Date.now(), tiltFollow);
      look.value = next;
      if (e) scheduleOnRN(onEvent, e.kind, e.heading, e.pitch, e.ms);
    },
    [tiltFollow, onEvent],
  );
  return null;
}
