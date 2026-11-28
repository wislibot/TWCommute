import {
  Camera,
  type CameraRef,
  Map as MapLibreMap,
  type MapRef,
  type TrackUserLocation,
  UserLocation,
  useCurrentPosition,
  type ViewStateChangeEvent,
} from "@maplibre/maplibre-react-native";
import { type ReactNode, type Ref, useEffect, useState } from "react";
import { type NativeSyntheticEvent, StyleSheet } from "react-native";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { MAP_STYLES } from "@/lib/config";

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

interface Props {
  center: [number, number];
  zoom?: number;
  bounds?: [number, number, number, number] | null;
  cameraRef?: Ref<CameraRef>;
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
  children,
}: Props) {
  const scheme = useColorScheme() === "dark" ? "dark" : "light";
  // Resting: following the rider's heading, but they stand still, so the camera stays put.
  const turning = useTurning(follow === "heading");
  const resting = follow === "heading" && !turning;
  return (
    <MapLibreMap
      ref={mapRef}
      style={StyleSheet.absoluteFill}
      mapStyle={MAP_STYLES[scheme]}
      attribution
      logo={false}
      onRegionWillChange={(e) => {
        // Native tracking is off while resting, so a gesture then has to drop the follow here.
        if (resting && e.nativeEvent.userInteraction) onFollowChange?.(null);
        onRegionWillChange?.(e);
      }}
      onRegionDidChange={onRegionDidChange}
      onPress={onPress}
      onDidFinishLoadingMap={onReady}
    >
      <Camera
        ref={cameraRef}
        maxZoom={MAX_ZOOM}
        initialViewState={bounds ? { bounds, padding: { top: 60, bottom: 60, left: 40, right: 40 } } : { center, zoom }}
        trackUserLocation={resting ? undefined : (follow ?? undefined)}
        onTrackUserLocationChange={
          onFollowChange &&
          ((e) => {
            const mode = e.nativeEvent.trackUserLocation;
            // Resting echoes back as no tracking; only the rider's own gesture drops the follow.
            if (mode || !resting) onFollowChange(mode);
          })
        }
      />
      {showUser && <UserLocation heading={showUser === "heading"} minDisplacement={MIN_MOVE_METERS} />}
      {children}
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
