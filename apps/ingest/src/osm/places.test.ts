import { describe, expect, it } from "vitest";
import { type OsmFeature, placesFromFeatures } from "./places";

const point = (lon: number, lat: number) => ({ type: "Point", coordinates: [lon, lat] });
const line = (...pts: [number, number][]) => ({ type: "LineString", coordinates: pts });

describe("OSM places", () => {
  it("keeps named destinations, with their branch, English and other names", () => {
    const features: OsmFeature[] = [
      {
        geometry: point(120.9759, 24.8096),
        properties: { "@type": "node", "@id": 1, name: "星巴克", branch: "新竹巨城門市", amenity: "cafe" },
      },
      {
        geometry: {
          type: "Polygon",
          coordinates: [
            [
              [120.99, 24.79],
              [121.0, 24.79],
              [121.0, 24.8],
              [120.99, 24.8],
              [120.99, 24.79],
            ],
          ],
        },
        properties: {
          "@type": "way",
          "@id": 2,
          name: "國立清華大學",
          "name:en": "National Tsing Hua University",
          short_name: "清大",
          amenity: "university",
        },
      },
    ];
    expect(placesFromFeatures(features)).toEqual([
      ["osm:n1", "星巴克 新竹巨城門市", null, 24.8096, 120.9759, null],
      ["osm:w2", "國立清華大學", "National Tsing Hua University", 24.795, 120.995, "清大"],
    ]);
  });

  it("finds a place by its English short name and Wikidata's names, and shows Wikidata's label", () => {
    const at = point(120.9658, 24.8042);
    const wikidata = new Map([
      ["Q11084079", { en: "Hsinchu City God Temple", alt: ["Chenghuang Temple of Hsinchu"] }],
      ["Q43406", { en: "National Tsing Hua University", alt: ["NTHU", "清大"] }],
    ]);
    const places = placesFromFeatures(
      [
        {
          geometry: at,
          properties: {
            "@type": "way",
            "@id": 1,
            name: "新竹都城隍廟",
            "name:en": "Hsinchu Earth God Temple",
            amenity: "place_of_worship",
            wikidata: "Q11084079",
          },
        },
        {
          geometry: at,
          properties: {
            "@type": "relation",
            "@id": 2,
            name: "國立清華大學",
            "short_name:en": "NTHU",
            amenity: "university",
          },
        },
      ],
      wikidata,
    );
    expect(places).toEqual([
      [
        "osm:w1",
        "新竹都城隍廟",
        "Hsinchu City God Temple",
        24.8042,
        120.9658,
        "Hsinchu Earth God Temple;Chenghuang Temple of Hsinchu",
      ],
      ["osm:r2", "國立清華大學", null, 24.8042, 120.9658, "NTHU"],
    ]);
  });

  it("drops unnamed objects, parking and things that are not destinations", () => {
    const features: OsmFeature[] = [
      { geometry: point(121, 24.8), properties: { "@type": "node", "@id": 1, amenity: "cafe" } },
      { geometry: point(121, 24.8), properties: { "@type": "node", "@id": 2, name: "巨城停車場", amenity: "parking" } },
      { geometry: point(121, 24.8), properties: { "@type": "node", "@id": 3, name: "某電線", power: "line" } },
    ];
    expect(placesFromFeatures(features)).toEqual([]);
  });

  it("makes one place per stretch of a street mapped in pieces, and keeps far apart streets apart", () => {
    const piece = (id: number, lon: number) => ({
      geometry: line([lon, 24.8], [lon + 0.002, 24.8], [lon + 0.004, 24.8]),
      properties: { "@type": "way", "@id": id, name: "光復路一段", highway: "primary" },
    });
    const places = placesFromFeatures([
      piece(1, 120.99),
      piece(2, 120.995),
      piece(3, 121.0),
      piece(4, 121.3), // another town's 光復路一段
      {
        geometry: line([121, 24.8], [121.01, 24.8]),
        properties: { "@type": "way", "@id": 5, name: "國道一號", highway: "motorway" },
      },
    ]);
    expect(places).toEqual([
      ["osm:w2", "光復路一段", null, 24.8, 120.997, null],
      ["osm:w4", "光復路一段", null, 24.8, 121.302, null],
    ]);
  });
});
