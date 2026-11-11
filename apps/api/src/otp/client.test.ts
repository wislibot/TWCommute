import { describe, expect, it } from "vitest";
import { decodeEntities, OtpClient } from "./client";

describe("decodeEntities", () => {
  it("decodes the entities TDX leaves in English names", () => {
    expect(decodeEntities("Hsinchu Girls&#39; High School")).toBe("Hsinchu Girls' High School");
    expect(decodeEntities("A &amp; B &quot;C&quot; &apos;D&apos;&#160;E &#x41;")).toBe(`A & B "C" 'D' E A`);
    expect(decodeEntities("新竹站")).toBe("新竹站");
    expect(decodeEntities("&bogus; &#0;")).toBe("&bogus; &#0;");
  });

  it("decodes every string in an OTP response", async () => {
    const body = { data: { stop: { name: "新竹女中", nameEn: "Hsinchu Girls&#39; High School" } } };
    const otp = new OtpClient({ url: "http://otp", fetch: async () => new Response(JSON.stringify(body)) });
    const data = await otp.query<typeof body.data>("q", {});
    expect(data.stop.nameEn).toBe("Hsinchu Girls' High School");
  });
});
