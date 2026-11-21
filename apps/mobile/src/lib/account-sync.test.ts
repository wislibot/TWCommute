import { describe, expect, it } from "vitest";
import { type AccountDoc, readDoc, resolve } from "./account-sync";

const place = (id: string, name: string, lat: number, lon: number) => ({ id, name, lat, lon, label: name });
const doc = (places: AccountDoc["places"], prefs: Partial<AccountDoc["prefs"]> = {}): AccountDoc => ({
  v: 1,
  places,
  trips: places.map((p) => ({ id: p.id, hour: 8 })),
  prefs: { locale: null, tpassId: null, pinyin: null, homeLayout: null, ...prefs },
});
const home = place("a1", "Home", 25.0478, 121.517);
const office = place("b2", "Office", 25.0339, 121.5645);
const gym = place("c3", "Gym", 25.0421, 121.5081);
const school = place("d4", "School", 25.0173, 121.5397);

describe("resolve", () => {
  it("uploads this phone's copy when the account is new", () => {
    expect(resolve(doc([home]), 5, null, true, 3)).toEqual({ doc: doc([home]), push: true, dropped: 0 });
  });

  it("first time on a phone: keeps both, the account's first, without doubling the same place", () => {
    const sameHomeOtherId = place("x9", "home ", 25.0479, 121.5171);
    const r = resolve(doc([sameHomeOtherId, gym]), 5, { doc: doc([home, office]), changedAt: 1 }, true, 3);
    expect(r.doc.places.map((p) => p.id)).toEqual(["a1", "b2", "c3"]);
    expect(r.push).toBe(true);
    expect(r.dropped).toBe(0);
  });

  it("first time on a phone: a place within 50 m counts as the same even with another name", () => {
    const nearHome = place("y8", "Apartment", 25.04782, 121.51702);
    expect(resolve(doc([nearHome]), 5, { doc: doc([home]), changedAt: 1 }, true, 3).doc.places).toEqual([home]);
  });

  it("first time on a phone: stops at the free limit and says how many did not fit", () => {
    const r = resolve(doc([gym, school]), 5, { doc: doc([home, office]), changedAt: 1 }, true, 3);
    expect(r.doc.places.map((p) => p.id)).toEqual(["a1", "b2", "c3"]);
    expect(r.dropped).toBe(1);
    expect(r.doc.trips.every((t) => ["a1", "b2", "c3"].includes(t.id))).toBe(true);
  });

  it("first time on a phone: the account's settings win, this phone fills the gaps", () => {
    const r = resolve(
      doc([], { locale: "ja", tpassId: "taipei" }),
      5,
      { doc: doc([], { locale: "en", pinyin: true }), changedAt: 1 },
      true,
      3,
    );
    expect(r.doc.prefs).toEqual({ locale: "en", tpassId: "taipei", pinyin: true, homeLayout: null });
  });

  it("afterwards the copy changed last wins whole, so a deletion sticks", () => {
    const cloud = { doc: doc([home]), changedAt: 200 };
    expect(resolve(doc([home, office]), 100, cloud, false, 3)).toEqual({ doc: doc([home]), push: false, dropped: 0 });
    expect(resolve(doc([office]), 300, cloud, false, 3)).toEqual({ doc: doc([office]), push: true, dropped: 0 });
    expect(resolve(doc([home]), 200, cloud, false, 3).push).toBe(false);
  });
});

describe("readDoc", () => {
  it("accepts only documents this app wrote", () => {
    expect(readDoc(doc([home]))).not.toBeNull();
    expect(readDoc({})).toBeNull();
    expect(readDoc(null)).toBeNull();
    expect(readDoc({ v: 2, places: [], trips: [], prefs: {} })).toBeNull();
  });
});
