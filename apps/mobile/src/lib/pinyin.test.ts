import { describe, expect, it } from "vitest";
import { hasHan, rubySegments, rubyWidthChanged } from "./pinyin";

const readings = (text: string) =>
  rubySegments(text)
    .map((s) => s.reading ?? `[${s.text}]`)
    .join(" ");

describe("rubySegments", () => {
  it("reads Traditional characters in context", () => {
    expect(readings("新竹火車站")).toBe("xīn zhú huǒ chē zhàn");
    expect(readings("區間車")).toBe("qū jiān chē");
    expect(readings("重慶南路")).toBe("chóng qìng nán lù");
    expect(readings("銀行")).toBe("yín háng");
  });

  it("uses Taiwan readings", () => {
    expect(readings("星期一")).toBe("xīng qí yī");
    expect(readings("還車處")).toBe("huán chē chù");
    expect(readings("暫停服務")).toBe("zàn tíng fú wù");
  });

  it("keeps other text together, in order", () => {
    expect(rubySegments("往 竹北")).toEqual([
      { text: "往", reading: "wǎng" },
      { text: " " },
      { text: "竹", reading: "zhú" },
      { text: "北", reading: "běi" },
    ]);
    expect(readings("YouBike 2.0 新竹站(前站#2)")).toBe("[YouBike 2.0 ] xīn zhú zhàn [(] qián zhàn [#2)]");
  });

  it("finds Han characters", () => {
    expect(hasHan("5801 往 竹東")).toBe(true);
    expect(hasHan("Hsinchu Station")).toBe(false);
  });
});

describe("rubyWidthChanged", () => {
  it("does not take the cut's own narrowing for a new width", () => {
    // A box as wide as its two cells (35) that cut to "…" (11), then every cell again.
    expect(rubyWidthChanged({ shown: -1, width: 0 }, 2, 35.05)).toBe(false);
    expect(rubyWidthChanged({ shown: 2, width: 35.05 }, 0, 10.67)).toBe(false);
    expect(rubyWidthChanged({ shown: 0, width: 10.67 }, 2, 35.05)).toBe(false);
  });

  it("sees the same cells at a new width, to the nearest point", () => {
    expect(rubyWidthChanged({ shown: 3, width: 120 }, 3, 200)).toBe(true);
    expect(rubyWidthChanged({ shown: 5, width: 282.29 }, 5, 240)).toBe(true);
    expect(rubyWidthChanged({ shown: 3, width: 120.2 }, 3, 119.8)).toBe(false);
  });
});
