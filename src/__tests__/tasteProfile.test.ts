import { describe, it, expect } from "vitest";
import { computeTasteProfile } from "../utils/tasteProfile";

describe("computeTasteProfile", () => {
  it("returns an empty profile on invalid / empty input (never throws)", () => {
    const e = { families: [], aromas: [] };
    expect(computeTasteProfile(null, null)).toEqual(e);
    expect(computeTasteProfile([], [])).toEqual(e);
    // @ts-expect-error garbage
    expect(computeTasteProfile("x", 7)).toEqual(e);
  });

  it("ranks families by average tobacco rating", () => {
    const tobs = [
      { id: "1", category: "Anglais", rating: 5 },
      { id: "2", category: "Anglais", rating: 4 },
      { id: "3", category: "Aromatique", rating: 2 },
      { id: "4", category: "Virginia", rating: 0 }, // unrated → ignored
    ];
    const p = computeTasteProfile(tobs, []);
    expect(p.families).toHaveLength(2);       // the unrated family is not ranked
    expect(p.families[0]).toEqual({ category: "Anglais", avg: 4.5, count: 2 });
    expect(p.families[1]).toEqual({ category: "Aromatique", avg: 2, count: 1 });
  });

  it("builds signature aromas, preferring highly-rated sessions", () => {
    const tobs = [{ id: "1", category: "Anglais", rating: 5 }];
    const sessions = [
      { tobaccoId: "1", rating: 5, aromas: ["leather", "smoky"] },
      { tobaccoId: "1", rating: 4, aromas: ["leather"] },
      { tobaccoId: "1", rating: 4, aromas: ["smoky"] },
      // a low-rated session with a different aroma — excluded from the
      // favourite tally (>=3 favourites exist)
      { tobaccoId: "1", rating: 1, aromas: ["vanilla"] },
    ];
    const p = computeTasteProfile(tobs, sessions);
    const keys = p.aromas.map((a) => a.key);
    expect(keys).toContain("leather");
    expect(keys).toContain("smoky");
    expect(keys).not.toContain("vanilla"); // low-rated, dropped by fav tally
  });

  it("excludes trashed tobaccos from the family ranking", () => {
    const tobs = [
      { id: "1", category: "Anglais", rating: 5, deletedAt: "2026-01-01" },
      { id: "2", category: "Virginia", rating: 4 },
    ];
    const p = computeTasteProfile(tobs, []);
    expect(p.families.map((f) => f.category)).toEqual(["Virginia"]);
  });

  it("degrades gracefully with ratings but no aromas", () => {
    const tobs = [
      { id: "1", category: "Anglais", rating: 5 },
      { id: "2", category: "Virginia", rating: 3 },
    ];
    const p = computeTasteProfile(tobs, []);
    expect(p.aromas).toEqual([]);
    expect(p.families.map((f) => f.category)).toEqual(["Anglais", "Virginia"]);
  });

  it("returns the two fields the Home renders and nothing else", () => {
    // `top`, `ratedCount` and `aromaSessions` were computed for no reader and
    // removed on 29 Dec 2026; a field added back without a view reading it
    // fails here.
    const p = computeTasteProfile([{ id: "1", category: "Anglais", rating: 5 }], []);
    expect(Object.keys(p).sort()).toEqual(["aromas", "families"]);
  });
});
