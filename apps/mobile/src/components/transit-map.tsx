import {
  Camera,
  type CameraRef,
  Map as MapLibreMap,
  type MapRef,
  type TrackUserLocation,
  UserLocation,
  type ViewStateChangeEvent,
} from "@maplibre/maplibre-react-native";
import type { ReactNode, Ref } from "react";
import { type NativeSyntheticEvent, StyleSheet } from "react-native";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { MAP_STYLES } from "@/lib/config";

/**
 * The basemap's tiles stop at z14, so past about z19 nothing new appears, but MapLibre rebuilds each
 * z14 tile at ever larger scale: on a Xiaomi 14 dragging fell to 40 fps at z24 and the app grew by
 * 230 MB, enough to make Android kill other apps.
 */
const MAX_ZOOM = 19;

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
  return (
    <MapLibreMap
      ref={mapRef}
      style={StyleSheet.absoluteFill}
      mapStyle={MAP_STYLES[scheme]}
      attribution
      logo={false}
      onRegionWillChange={onRegionWillChange}
      onRegionDidChange={onRegionDidChange}
      onPress={onPress}
      onDidFinishLoadingMap={onReady}
    >
      <Camera
        ref={cameraRef}
        maxZoom={MAX_ZOOM}
        initialViewState={bounds ? { bounds, padding: { top: 60, bottom: 60, left: 40, right: 40 } } : { center, zoom }}
        trackUserLocation={follow ?? undefined}
        onTrackUserLocationChange={onFollowChange && ((e) => onFollowChange(e.nativeEvent.trackUserLocation))}
      />
      {showUser && <UserLocation heading={showUser === "heading"} />}
      {children}
    </MapLibreMap>
  );
}
