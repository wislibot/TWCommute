import "@/global.css";

import { Platform } from "react-native";

/**
 * TWCommute design tokens: the "Live Line" direction (Figma, Layout explorations · 2), light and
 * dark. Ink navy and white like the LED strips in Taiwanese buses and trains; every text pair passes
 * WCAG 2.1 AA. Status colour always comes with a word or an icon, never colour alone.
 *
 * - `background` full-page screens, `map` behind map tiles, `sheet` the sheet over the map,
 *   `surface` cards and list groups, `fill` search fields and segmented tracks, `backgroundSelected`
 *   the raised segment, `border` hairlines and card outlines (`cardEdge`).
 * - `tint` ink navy: primary buttons, the "You" stop, chosen chips; `brandTint`/`brandOnTint` the
 *   soft chip and the text on it; `inkSoft` a button inside an ink bar.
 * - `lineAhead` the part of a route still to come (after your stop); `stopNode` a stop's dot on it;
 *   `urgent` a ride leaving in 2 min.
 * - `success` live times; `warning` lateness; `danger` not running; `notice` caution glyphs, with
 *   `cautionBg`/`cautionText` for caution notices.
 */
export const Colors = {
  light: {
    text: "#111827",
    textSecondary: "#4B5563",
    textTertiary: "#6B7280",
    /** Chevrons and other quiet glyphs. */
    icon: "#9CA3AF",
    background: "#F6F7F9",
    map: "#EEF0F3",
    sheet: "#FFFFFF",
    surface: "#FFFFFF",
    backgroundElement: "#FFFFFF",
    backgroundSelected: "#FFFFFF",
    fill: "#EEF0F3",
    /** Text on `fill` tags. */
    onFill: "#374151",
    border: "#E5E7EB",
    tint: "#13294B",
    inkSoft: "#2B4A7A",
    brandTint: "#E6ECF5",
    brandOnTint: "#13294B",
    lineAhead: "#D1D5DB",
    /** A stop's dot on a route line: white in both modes, as stations are on a line diagram. */
    stopNode: "#FFFFFF",
    urgent: "#C8102E",
    success: "#0A7A3D",
    liveDot: "#16A34A",
    liveTint: "#E5F5EA",
    liveOnTint: "#0B6B34",
    warning: "#C2410C",
    danger: "#B42318",
    dangerBg: "#FDECEC",
    notice: "#B45309",
    cautionBg: "#FFF4DB",
    cautionText: "#5A3A00",
    cautionBody: "#7A4300",
    /** Card outline: Live Line cards are outlined, not shadowed. */
    cardEdge: "#E5E7EB",
    shadow: "#111827",
  },
  dark: {
    text: "#F2F4F8",
    textSecondary: "#A3AAB8",
    textTertiary: "#9AA3B2",
    icon: "#6B7383",
    background: "#0E1320",
    map: "#16191E",
    sheet: "#151B29",
    surface: "#1A2131",
    backgroundElement: "#1A2131",
    backgroundSelected: "#33405A",
    fill: "#242C3D",
    onFill: "#C9D0DC",
    border: "#2A3345",
    tint: "#4A72C4",
    inkSoft: "#5B82D2",
    brandTint: "#4A72C433",
    brandOnTint: "#BFD2F5",
    lineAhead: "#3A4458",
    stopNode: "#FFFFFF",
    urgent: "#FF7A85",
    success: "#4ADE80",
    liveDot: "#22C55E",
    liveTint: "#22C55E29",
    liveOnTint: "#4ADE80",
    warning: "#FB923C",
    danger: "#FCA5A5",
    dangerBg: "#F8717124",
    notice: "#F5A524",
    cautionBg: "#33260A",
    cautionText: "#FFD58A",
    cautionBody: "#FFC56B",
    cardEdge: "#2A3345",
    shadow: "#000000",
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const Fonts = Platform.select({
  ios: {
    /** iOS `UIFontDescriptorSystemDesignDefault` */
    sans: "system-ui",
    /** iOS `UIFontDescriptorSystemDesignSerif` */
    serif: "ui-serif",
    /** iOS `UIFontDescriptorSystemDesignRounded` */
    rounded: "ui-rounded",
    /** iOS `UIFontDescriptorSystemDesignMonospaced` */
    mono: "ui-monospace",
    /** Archivo at 72% width, embedded by the expo-font plugin: countdowns, durations and counts only. */
    numbers: "Archivo Condensed",
  },
  default: {
    sans: "normal",
    serif: "serif",
    rounded: "normal",
    mono: "monospace",
    numbers: "Archivo Condensed",
  },
  web: {
    sans: "var(--font-display)",
    serif: "var(--font-serif)",
    rounded: "var(--font-rounded)",
    mono: "var(--font-mono)",
    numbers: "var(--font-display)",
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

/** Corner radii by role (Foundations: small tags 7 … sheet top 28). */
export const Radii = {
  tag: 7,
  badge: 9,
  chip: 10,
  input: 14,
  button: 16,
  card: 18,
  hero: 22,
  sheet: 28,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
