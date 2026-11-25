import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@react-native-async-storage/async-storage", () => ({
  default: { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() },
}));
vi.spyOn(console, "log").mockImplementation(() => {});

const {
  QUIET_MS,
  finderFor,
  keepLook,
  missionDone,
  missionsFor,
  registerFinder,
  showLook,
  skipIntro,
  startIntro,
  stir,
  useIntro,
} = await import("./intro");
const { useSettings } = await import("./store");

const place = { lat: 25.04, lon: 121.5, label: "Taipei 101" };

beforeEach(() => {
  useSettings.setState({ homeLayout: null, savedPlaces: [] });
  startIntro("map");
});

describe("missionsFor", () => {
  it("gives each look its own missions", () => {
    expect(missionsFor("map", 0)).toEqual(["vehicle", "sheetUp"]);
    expect(missionsFor("map", 2)).toEqual(["vehicle", "place", "sheetUp"]);
    expect(missionsFor("commute", 0)).toEqual(["savePlace", "go"]);
    expect(missionsFor("commute", 1)).toEqual(["place", "go"]);
  });
});

describe("picking a look", () => {
  it("asks to keep one only after both were seen", () => {
    expect(useIntro.getState().seen).toEqual(["map"]);
    showLook("commute");
    showLook("map");
    expect(useIntro.getState().seen).toEqual(["map", "commute"]);
    expect(useIntro.getState().look).toBe("map");
  });

  it("keeps the look on screen and starts its missions", () => {
    showLook("commute");
    keepLook();
    expect(useSettings.getState().homeLayout).toBe("commute");
    expect(useIntro.getState()).toMatchObject({ phase: "missions", missions: ["savePlace", "go"], step: 0 });
  });

  it("skips the missions for a screen reader", () => {
    keepLook(true);
    expect(useSettings.getState().homeLayout).toBe("map");
    expect(useIntro.getState().phase).toBe("off");
  });

  it("keeps the look on screen when skipped while picking", () => {
    showLook("commute");
    skipIntro();
    expect(useSettings.getState().homeLayout).toBe("commute");
    expect(useIntro.getState().phase).toBe("off");
  });
});

describe("missions", () => {
  it("move on only for the current one, and end with a last win", () => {
    keepLook();
    expect(missionDone("sheetUp")).toBe(false);
    expect(missionDone("vehicle", { key: "intro.win.vehicle" })).toBe(true);
    expect(useIntro.getState()).toMatchObject({ step: 1, win: { key: "intro.win.vehicle" } });
    expect(missionDone("sheetUp")).toBe(true);
    expect(useIntro.getState()).toMatchObject({ phase: "off", win: { key: "intro.win.done" } });
    expect(missionDone("sheetUp")).toBe(false);
  });

  it("finish saving a place when one is saved", () => {
    showLook("commute");
    keepLook();
    useSettings.getState().savePlace("new", place);
    expect(useIntro.getState()).toMatchObject({
      step: 1,
      win: { key: "intro.win.savePlace", values: { place: "Taipei 101" } },
    });
  });

  it("do not count a place saved outside its mission", () => {
    keepLook();
    useSettings.getState().savePlace("new", place);
    expect(useIntro.getState().step).toBe(0);
  });
});

describe("stir", () => {
  it("hides the controls while anything moves, and brings them back after a quiet second", () => {
    vi.useFakeTimers();
    stir("touch", true);
    stir("map", true);
    expect(useIntro.getState().calm).toBe(false);
    // The map took the drag over: the finger's touch ended while the pan goes on.
    stir("touch", false);
    vi.advanceTimersByTime(QUIET_MS * 3);
    expect(useIntro.getState().calm).toBe(false);
    stir("map", false);
    vi.advanceTimersByTime(QUIET_MS - 1);
    expect(useIntro.getState().calm).toBe(false);
    vi.advanceTimersByTime(1);
    expect(useIntro.getState().calm).toBe(true);
    vi.useRealTimers();
  });

  it("does nothing once the look is kept", () => {
    keepLook();
    stir("touch", true);
    expect(useIntro.getState().calm).toBe(true);
  });
});

describe("registerFinder", () => {
  it("falls back to the one still mounted when the latest goes", () => {
    const map = () => null;
    const commute = () => null;
    registerFinder("place", map);
    const dropCommute = registerFinder("place", commute);
    expect(finderFor("place")).toBe(commute);
    dropCommute();
    expect(finderFor("place")).toBe(map);
  });
});
