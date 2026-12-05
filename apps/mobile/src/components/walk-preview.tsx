import { type CameraRef, GeoJSONSource, Layer, Marker } from "@maplibre/maplibre-react-native";
import { type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { Icon } from "@/components/icon";
import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { boundsOf, distanceMeters } from "@/lib/geo";
import { useCurrentPosition, useWalkRoute } from "@/lib/hooks";
import { WALK_BUBBLE } from "@/lib/map-style";
import { aheadLine, walkPath } from "@/lib/walk";

type Point = { lat: number; lon: number };
type LngLat = [number, number];

/** Farther than this, the walk is not drawn: framing both ends would zoom out past the place. */
const WALK_METERS = 2000;
/** The server guides walks up to this far (straight line); farther is a trip to plan. */
const GUIDE_METERS = 5000;

/**
 * Walking minutes from the straight-line distance, until the real walk comes back from the server
 * (or if it cannot): streets add about 30% to the straight line, and people walk about 75 m a minute.
 */
const walkMinutes = (meters: number) => Math.max(1, Math.round((meters * 1.3) / 75));

/**
 * The walk from where the rider is to a place (a stop, a station, a YouBike dock): the streets
 * OTP finds, how far and how long, and whether it can be guided. The walk is asked for once, from
 * where the rider was when the screen opened; the guided walk then follows them live.
 */
export function useWalkPreview(target: Point | null) {
  const { pos } = useCurrentPosition();
  const away = target && pos ? distanceMeters(pos, target) : undefined;
  const near = pos && away !== undefined && away <= WALK_METERS ? pos : null;
  const [origin, setOrigin] = useState<Point | null>(null);
  if (!origin && pos && away !== undefined && away <= GUIDE_METERS) setOrigin(pos);
  const route = useWalkRoute(origin, target);
  const path = useMemo(() => (route.data ? walkPath(route.data) : null), [route.data]);
  const line: LngLat[] | null =
    path?.line ??
    (target && near
      ? [
          [near.lon, near.lat],
          [target.lon, target.lat],
        ]
      : null);
  const [first, last] = [line?.[0], line?.at(-1)];
  const middle: LngLat | undefined = path
    ? aheadLine(path, path.distance / 2)[0]
    : first && last && [(first[0] + last[0]) / 2, (first[1] + last[1]) / 2];
  return {
    /** Where the rider is, once known. */
    pos,
    /** Close enough to draw the walk on the map. */
    shown: near !== null && line !== null,
    /** Close enough to guide the walk (the "Walk there" button). */
    guidable: origin !== null,
    line,
    middle,
    meters: route.data?.distance ?? away,
    minutes: route.data
      ? Math.max(1, Math.round(route.data.duration / 60))
      : away !== undefined
        ? walkMinutes(away)
        : undefined,
    /** The street walk is in, or will not come: the camera can stop following it. */
    settled: path !== null || route.isError,
  };
}

export type WalkPreview = ReturnType<typeof useWalkPreview>;

/**
 * Frames the place, then the whole walk once it is known, in the map left above a sheet. After
 * that the camera is the rider's to pan.
 */
export function useFrameWalk(
  camera: RefObject<CameraRef | null>,
  ready: boolean,
  target: Point | null,
  walk: WalkPreview,
  padding: { top: number; bottom: number; left: number; right: number },
) {
  const framed = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: frame once per place and walk, not on every GPS update.
  useEffect(() => {
    if (!ready || !target || framed.current) return;
    const box = walk.shown && walk.line && boundsOf(walk.line);
    if (box) camera.current?.fitBounds(box, { padding, duration: 600 });
    else camera.current?.easeTo({ center: [target.lon, target.lat], zoom: 16.5, padding, duration: 0 });
    if (box && walk.settled) framed.current = true;
  }, [ready, target?.lat, target?.lon, walk.shown, walk.settled]);
}

/** The walk on the map: a dotted line on the streets, and its time in a bubble at the middle. */
export function WalkPreviewLayers({ walk }: { walk: WalkPreview }) {
  const { t } = useTranslation();
  const theme = useTheme();
  if (!walk.shown || !walk.line) return null;
  return (
    <>
      <GeoJSONSource
        id="walk"
        data={{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: walk.line } }}
      >
        <Layer
          id="walk-line"
          type="line"
          layout={{ "line-cap": "round", "line-join": "round" }}
          paint={{ "line-color": theme.tint, "line-width": 4.5, "line-dasharray": [0.1, 1.8] }}
        />
      </GeoJSONSource>
      {walk.middle && walk.minutes !== undefined && (
        // The walk time in a bubble pointing at the middle of the walk, as Google Maps labels walks.
        <Marker lngLat={walk.middle} anchor="bottom" offset={[0, -4]}>
          <View style={styles.wrap} pointerEvents="none">
            <View style={[styles.bubble, { shadowColor: theme.shadow }]}>
              <Icon name="walk" size={15} color="#FFFFFF" />
              <ThemedText type="small" style={styles.text} numberOfLines={1}>
                {t("stop.walkShort", { minutes: walk.minutes })}
              </ThemedText>
            </View>
            <View style={styles.tail} />
          </View>
        </Marker>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: "center" },
  bubble: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    minHeight: 32,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: "#FFFFFF",
    backgroundColor: WALK_BUBBLE,
    paddingLeft: 8,
    paddingRight: 11,
    shadowOpacity: 0.3,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 5,
  },
  text: { color: "#FFFFFF", fontWeight: 700 },
  // A square turned 45° and half hidden under the bubble: its point is the bubble's tail.
  tail: {
    width: 10,
    height: 10,
    marginTop: -6,
    backgroundColor: WALK_BUBBLE,
    borderRightWidth: 2,
    borderBottomWidth: 2,
    borderColor: "#FFFFFF",
    transform: [{ rotate: "45deg" }],
    elevation: 5,
  },
});
