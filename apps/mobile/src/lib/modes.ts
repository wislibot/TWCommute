import type { LegMode } from "@twc/contracts";

/**
 * Default colors per mode (design tokens `mode.*`); a route's own color (e.g. an MRT line) wins when
 * present. Bus keeps its green in dark mode so white text stays at 5:1.
 */
export const MODE_COLORS: Record<LegMode, string> = {
  WALK: "#6B7280",
  BICYCLE: "#F5B400",
  SUBWAY: "#5B6472",
  RAIL: "#1D4E9E",
  BUS: "#0F7B3F",
  COACH: "#0F7B3F",
  TRAM: "#7C3AED",
  FERRY: "#0891B2",
  GONDOLA: "#B45309",
  AIRPLANE: "#475569",
  OTHER: "#5B6472",
};

/** TRA blue is too dark against the dark sheet. */
const DARK_MODE_COLORS: Partial<Record<LegMode, string>> = { RAIL: "#3A6BC4" };

export function legColor(mode: LegMode, routeColor?: string, dark?: boolean): string {
  if (routeColor && /^#[0-9a-f]{6}$/i.test(routeColor)) return routeColor;
  return (dark && DARK_MODE_COLORS[mode]) || MODE_COLORS[mode];
}

/** Pick black or white text for a background color (WCAG relative luminance). */
export function textOn(hex: string): "#000000" | "#FFFFFF" {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return "#FFFFFF";
  const [r, g, b] = [m[1], m[2], m[3]].map((h) => {
    const c = Number.parseInt(h ?? "0", 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.4 ? "#000000" : "#FFFFFF";
}
