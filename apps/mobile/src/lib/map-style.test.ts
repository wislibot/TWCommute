import { describe, expect, it } from "vitest";
import { DARK, darkStyle, lightStyle, WALK_BUBBLE } from "./map-style";

const light = lightStyle() as unknown as { layers: { id: string; paint?: Record<string, unknown> }[] };

/** WCAG 2 relative luminance and contrast ratio of two #RRGGBB colours. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

describe("dark map", () => {
  const style = darkStyle() as unknown as { layers: { id: string; paint?: Record<string, unknown> }[] };
  const dark = new Set<string>(Object.values(DARK));

  it("recolours every layer of the light map", () => {
    expect(style.layers.length).toBe(light.layers.length);
    const leftover = style.layers.flatMap((l) =>
      Object.entries(l.paint ?? {})
        .filter(([k, v]) => k.endsWith("-color") && !dark.has(v as string))
        .map(([k]) => `${l.id}.${k}`),
    );
    expect(leftover).toEqual([]);
  });

  it("draws buildings at every zoom, light and dark", () => {
    for (const layers of [light.layers, style.layers]) {
      const building = layers.find((l) => l.id === "building") as { maxzoom?: number } | undefined;
      expect(building).toBeDefined();
      expect(building?.maxzoom).toBeUndefined();
    }
  });

  it("draws no light patterns on the dark map", () => {
    expect(style.layers.filter((l) => l.paint && "fill-pattern" in l.paint).map((l) => l.id)).toEqual([]);
  });

  // WCAG 1.4.11 asks 3:1 of graphics people need to read; side streets stay quieter so the main ones lead.
  it.each([
    ["main roads", DARK.major, DARK.land, 3],
    ["motorways", DARK.motorway, DARK.land, 4],
    ["side streets", DARK.minor, DARK.land, 1.8],
    ["railways", DARK.rail, DARK.land, 2.5],
    ["water", DARK.waterway, DARK.water, 1.5],
    ["street names", DARK.roadLabel, DARK.land, 7],
    ["place names", DARK.label, DARK.land, 7],
    ["building edges", DARK.buildingEdge, DARK.land, 1.5],
    ["water names", DARK.waterLabel, DARK.water, 7],
  ])("%s reach their contrast", (_, fg, bg, min) => {
    expect(contrast(fg, bg)).toBeGreaterThanOrEqual(min);
  });

  // Pins are mode-coloured with a white ring; the ring is what must stand off the brightest road.
  it("keeps the white ring of pins clear of every road", () => {
    for (const road of [DARK.minor, DARK.major, DARK.motorway, DARK.rail])
      expect(contrast("#FFFFFF", road), road).toBeGreaterThanOrEqual(3);
  });
});

describe("walk bubble", () => {
  // The light map's land: Liberty's background.
  const land = light.layers.find((l) => l.id === "background")?.paint as { "background-color": string } | undefined;
  const LIGHT_LAND = land?.["background-color"] ?? "";

  it("carries white words people can read (WCAG AA, 4.5:1)", () => {
    expect(contrast("#FFFFFF", WALK_BUBBLE)).toBeGreaterThanOrEqual(4.5);
  });

  // The old bubble was the sheet's white on the light map (1.1:1) and the sheet's grey on the dark one.
  it("stands off the land of both maps (WCAG 1.4.11, 3:1)", () => {
    expect(contrast(WALK_BUBBLE, LIGHT_LAND)).toBeGreaterThanOrEqual(3);
    expect(contrast(WALK_BUBBLE, DARK.land)).toBeGreaterThanOrEqual(3);
  });
});
