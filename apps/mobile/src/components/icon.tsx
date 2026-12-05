import type { LegMode } from "@twc/contracts";
import { type AndroidSymbol, type SFSymbol, SymbolView } from "expo-symbols";
import {
  type ColorValue,
  Image,
  type ImageStyle,
  Platform,
  type StyleProp,
  useWindowDimensions,
  type ViewStyle,
} from "react-native";

/** SF Symbols on iOS, the matching Material Symbols on Android. */
export const ICONS = {
  search: ["magnifyingglass", "search"],
  settings: ["gearshape.fill", "settings"],
  tune: ["slider.horizontal.3", "tune"],
  route: ["point.topleft.down.to.point.bottomright.curvepath", "route"],
  back: ["chevron.left", "arrow_back_ios_new"],
  flag: ["flag.fill", "flag"],
  navigate: ["location.north.line.fill", "navigation"],
  move: ["arrow.up.and.down.and.arrow.left.and.right", "open_with"],
  refresh: ["arrow.clockwise", "refresh"],
  offline: ["wifi.slash", "wifi_off"],
  key: ["key.fill", "key"],
  arrow: ["arrow.right", "arrow_forward"],
  locate: ["location.fill", "near_me"],
  chevron: ["chevron.right", "chevron_right"],
  chevronDown: ["chevron.down", "expand_more"],
  mic: ["mic.fill", "mic"],
  send: ["arrow.up", "arrow_upward"],
  stop: ["stop.fill", "stop"],
  sparkle: ["sparkles", "auto_awesome"],
  swap: ["arrow.up.arrow.down", "swap_vert"],
  plus: ["plus.circle.fill", "add_circle"],
  minus: ["minus.circle.fill", "do_not_disturb_on"],
  close: ["xmark.circle.fill", "cancel"],
  x: ["xmark", "close"],
  warning: ["exclamationmark.triangle.fill", "warning"],
  clock: ["clock", "schedule"],
  origin: ["circle.circle.fill", "trip_origin"],
  pin: ["mappin.circle.fill", "location_on"],
  map: ["map", "map"],
  check: ["checkmark", "check"],
  hand: ["hand.raised.fill", "back_hand"],
  wifi: ["wifi", "wifi"],
  walk: ["figure.walk", "directions_walk"],
  bike: ["bicycle", "pedal_bike"],
  bus: ["bus.fill", "directions_bus"],
  coach: ["bus.doubledecker.fill", "airport_shuttle"],
  rail: ["tram.fill", "train"],
  subway: ["tram.fill.tunnel", "subway"],
  hsr: ["train.side.front.car", "train"],
  tram: ["cablecar.fill", "tram"],
  ferry: ["ferry.fill", "directions_boat"],
  plane: ["airplane", "flight"],
  transit: ["arrow.triangle.turn.up.right.circle.fill", "directions_transit"],
  // Turns, for walking directions.
  straight: ["arrow.up", "straight"],
  turnLeft: ["arrow.turn.up.left", "turn_left"],
  turnRight: ["arrow.turn.up.right", "turn_right"],
  slightLeft: ["arrow.up.left", "turn_slight_left"],
  slightRight: ["arrow.up.right", "turn_slight_right"],
  uturnLeft: ["arrow.uturn.left", "u_turn_left"],
  uturnRight: ["arrow.uturn.right", "u_turn_right"],
  roundClockwise: ["arrow.clockwise", "roundabout_right"],
  roundCounterclockwise: ["arrow.counterclockwise", "roundabout_left"],
  elevator: ["arrow.up.arrow.down", "elevator"],
  signs: ["signpost.right.fill", "signpost"],
  account: ["person.crop.circle.fill", "account_circle"],
  // The rider's saved places.
  home: ["house.fill", "home"],
  work: ["briefcase.fill", "work"],
  school: ["graduationcap.fill", "school"],
  expand: ["arrow.up.left.and.arrow.down.right", "open_in_full"],
  // Planning a trip: a place searched before, the best match's key, the trip's pencil, the usual way's pin.
  history: ["clock.arrow.circlepath", "history"],
  enter: ["return", "keyboard_return"],
  edit: ["pencil", "edit"],
  pinned: ["pin.fill", "push_pin"],
  locationOff: ["location.slash.fill", "location_off"],
} as const satisfies Record<string, readonly [SFSymbol, AndroidSymbol]>;

export type IconName = keyof typeof ICONS;

export const MODE_ICONS: Record<LegMode, IconName> = {
  WALK: "walk",
  BICYCLE: "bike",
  SUBWAY: "subway",
  RAIL: "rail",
  BUS: "bus",
  COACH: "coach",
  TRAM: "tram",
  FERRY: "ferry",
  GONDOLA: "tram",
  AIRPLANE: "plane",
  OTHER: "transit",
};

/** A ride's icon by its route or stop id too: HSR runs as RAIL like TRA, and only the id tells them apart. */
export const modeIcon = (mode: LegMode, id?: string): IconName =>
  mode === "RAIL" && id?.includes("THSR") ? "hsr" : MODE_ICONS[mode];

/**
 * Our own glyphs for the kinds of transport (scripts/gen-vehicle-sprites.mjs), so a bus, a train and
 * a YouBike look the same on every screen, on iOS and Android, and on the map's stop badges.
 */
export const GLYPHS = {
  bus: require("../../assets/images/glyph-bus.png"),
  train: require("../../assets/images/glyph-train.png"),
  metro: require("../../assets/images/glyph-metro.png"),
  hsr: require("../../assets/images/glyph-hsr.png"),
  bike: require("../../assets/images/glyph-bike.png"),
};
/** The same glyphs as distance fields, for map layers that tint them (`icon-color`). */
export const MAP_GLYPHS = {
  "glyph-bus": { source: require("../../assets/images/glyph-bus-sdf.png"), sdf: true },
  "glyph-train": { source: require("../../assets/images/glyph-train-sdf.png"), sdf: true },
  "glyph-metro": { source: require("../../assets/images/glyph-metro-sdf.png"), sdf: true },
  "glyph-hsr": { source: require("../../assets/images/glyph-hsr-sdf.png"), sdf: true },
  "glyph-bike": { source: require("../../assets/images/glyph-bike-sdf.png"), sdf: true },
  // The way a picked bus stop's buses drive off (not a kind of transport; it rides with the glyphs).
  "glyph-heading": { source: require("../../assets/images/heading-sdf.png"), sdf: true },
};
const GLYPH_OF: Partial<Record<IconName, keyof typeof GLYPHS>> = {
  bus: "bus",
  coach: "bus",
  rail: "train",
  subway: "metro",
  tram: "metro",
  hsr: "hsr",
  bike: "bike",
};

export function Icon({
  name,
  size = 20,
  color,
  style,
}: {
  name: IconName;
  size?: number;
  color: ColorValue;
  style?: StyleProp<ViewStyle>;
}) {
  const { fontScale } = useWindowDimensions();
  const glyph = GLYPH_OF[name];
  if (glyph)
    return (
      <Image
        source={GLYPHS[glyph]}
        style={[{ width: size, height: size, tintColor: color }, style as StyleProp<ImageStyle>]}
        accessibilityIgnoresInvertColors
      />
    );
  const [ios, android] = ICONS[name];
  // Android draws the symbol as text, which grows with the system font size while its box does not:
  // at 1.3 the glyph was cut off. Asking for size / fontScale draws it at exactly `size` again.
  if (Platform.OS === "android")
    return (
      <SymbolView
        name={{ ios, android }}
        size={size / fontScale}
        tintColor={color}
        style={[{ width: size, height: size }, style]}
      />
    );
  return <SymbolView name={{ ios, android }} size={size} tintColor={color} style={style} />;
}
