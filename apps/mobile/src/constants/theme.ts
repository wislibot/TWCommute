import "@/global.css";

import { Platform } from "react-native";

/**
 * TWCommute design tokens (the Claude Design "Foundations" board), light and dark. Every text pair
 * passes WCAG 2.1 AA. Status colour always comes with a word or an icon, never colour alone.
 *
 * - `background` full-page screens, `map` behind map tiles, `sheet` the sheet over the map,
 *   `surface` cards and list groups, `fill` search fields and segmented tracks, `backgroundSelected`
 *   the raised segment, `border` hairlines.
 * - `tint` Magpie Blue; `brandTint`/`brandOnTint` the soft chip and the text on it.
 * - `success` live times; `warning` lateness; `danger` not running; `notice` caution glyphs, with
 *   `cautionBg`/`cautionText` for caution notices.
 */
export const Colors = {
  light: {
    text: "#0E1424",
    textSecondary: "#576071",
    textTertiary: "#5D6577",
    /** Chevrons and other quiet glyphs. */
    icon: "#8B93A0",
    background: "#F2F4F7",
    map: "#EEF0F3",
    sheet: "#FFFFFF",
    surface: "#FFFFFF",
    backgroundElement: "#FFFFFF",
    backgroundSelected: "#FFFFFF",
    fill: "#EEF0F4",
    /** Text on `fill` tags. */
    onFill: "#3C4455",
    border: "#E4E7EC",
    tint: "#2453E8",
    brandTint: "#E8EEFF",
    brandOnTint: "#1C44C9",
    success: "#0B7A3B",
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
    /** Card outline in dark mode; light cards use a shadow instead. */
    cardEdge: "transparent",
    shadow: "#0E1424",
  },
  dark: {
    text: "#F2F4F8",
    textSecondary: "#A3AAB8",
    textTertiary: "#9AA3B2",
    icon: "#6B7383",
    background: "#111318",
    map: "#16191E",
    sheet: "#181A20",
    surface: "#1C1F26",
    backgroundElement: "#1C1F26",
    backgroundSelected: "#3A3F4A",
    fill: "#262A33",
    onFill: "#C9D0DC",
    border: "#2A2E36",
    tint: "#3F66F5",
    brandTint: "#5B7CFF2E",
    brandOnTint: "#B5C4FF",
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
    cardEdge: "#FFFFFF0F",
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
