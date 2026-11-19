import { describe, expect, it, vi } from "vitest";

vi.mock("@react-native-async-storage/async-storage", () => ({
  default: { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() },
}));

const { draftToRequest, FREE_PLACES, FREE_STOPS, fromSlots, useDraft, useSettings } = await import("./store");

describe("draft", () => {
  const here = { lat: 25.0478, lon: 121.517 };
  const there = { lat: 25.1677, lon: 121.4456, label: "Tamsui" };

  it("needs a destination", () => {
    expect(
      draftToRequest({ from: null, to: null, vias: [], time: null, arriveBy: false, bikeShare: true }, here, {
        locale: "en",
        tpassId: null,
      }),
    ).toBeNull();
  });

  it("uses the current location and skips empty vias", () => {
    const req = draftToRequest(
      {
        from: null,
        to: there,
        vias: [
          { id: "a", place: null, dwellMinutes: 30 },
          { id: "b", place: here, dwellMinutes: 90 },
        ],
        time: null,
        arriveBy: false,
        bikeShare: true,
      },
      here,
      { locale: "ja", tpassId: "kpntp" },
    );
    expect(req).toMatchObject({
      from: here,
      to: there,
      vias: [{ place: here, dwellMinutes: 90 }],
      locale: "ja",
      tpassId: "kpntp",
    });
  });

  it("caps vias at the free stops and clamps dwell time", () => {
    const s = useDraft.getState();
    for (let i = 0; i < 7; i++) s.addVia();
    expect(useDraft.getState().vias).toHaveLength(FREE_STOPS);
    useDraft.getState().setDwell(0, 9999);
    expect(useDraft.getState().vias[0]?.dwellMinutes).toBe(720);
    useDraft.getState().setPlace("via:1", here);
    expect(useDraft.getState().vias[1]?.place).toEqual(here);
  });
});

describe("saved places", () => {
  const here = { lat: 24.8, lon: 120.97, label: "新竹站" };

  it("adds up to the free places, named after the place, and keeps a renamed name when moved", () => {
    const s = useSettings.getState();
    for (let i = 0; i < 5; i++) s.savePlace("new", { ...here, label: `P${i}` });
    const saved = useSettings.getState().savedPlaces;
    expect(saved.map((p) => p.name)).toEqual(["P0", "P1", "P2"]);
    expect(saved).toHaveLength(FREE_PLACES);
    const id = saved[0]?.id as string;
    useSettings.getState().renamePlace(id, "宿舍");
    useSettings.getState().savePlace(id, { lat: 25, lon: 121.5, label: "Taipei" });
    expect(useSettings.getState().savedPlaces[0]).toMatchObject({ id, name: "宿舍", lat: 25, label: "Taipei" });
    useSettings.getState().noteTrip(id, 8);
    useSettings.getState().removePlace(id);
    expect(useSettings.getState().savedPlaces).toHaveLength(2);
    expect(useSettings.getState().placeTrips).toEqual([]);
  });

  it("turns the old Home/Work/School slots into named places", () => {
    const work = { lat: 24.78, lon: 121.0, label: "TSMC" };
    expect(fromSlots({ work, home: here }, (k) => `name:${k}`)).toEqual([
      { ...here, id: "home", name: "name:home" },
      { ...work, id: "work", name: "name:work" },
    ]);
    expect(fromSlots(undefined, (k) => k)).toEqual([]);
  });
});
