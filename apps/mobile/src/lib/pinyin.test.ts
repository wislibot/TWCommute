import { describe, expect, it } from "vitest";
import { hasHan, rubySegments } from "./pinyin";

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
