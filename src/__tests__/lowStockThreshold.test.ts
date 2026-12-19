/**
 * THE LOW-STOCK THRESHOLD HAS ONLY ONE DEFINITION.
 *
 * The expression `parseFloat(watchLowWeight) || (weightUnit === "oz" ? 0.9 : 25)`
 * existed in FIVE copies — `App.tsx`, `HomeViewV2`, `InventoryListView` (twice)
 * and `ShoppingModal` — plus a SIXTH that had already diverged.
 *
 * The five agreed, and that is precisely what makes the class dangerous:
 * nothing flags the copy that drifts. The day one of them changes, the
 * « Stock bas » chip, its counter, the shopping list and the Home's « À
 * surveiller » section select DIFFERENT sets while claiming to name the same
 * one — a control that lies about what it selects, the defect this
 * repository has already paid for on the « À fumer rapidement » chip and on
 * the « At peak » one. It is the duplication already paid for on the
 * collections predicate (four copies), on `FAMILY_AGING_MAX` and on `CATS`.
 *
 * THE SIXTH HAD ALREADY DIVERGED, AND NOBODY COULD SEE IT. The Settings field
 * displayed `watchLowWeight || "25"` — a hard-coded 25, BLIND TO THE UNIT. In
 * ounces, the setting therefore showed 25 while the five consumers applied
 * 0.9: the setting lied about the value in force, by a factor of 28.
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  lowStockThreshold,
  isLowStock,
  LOW_STOCK_DEFAULT_G,
  LOW_STOCK_DEFAULT_OZ,
} from "../utils/shopping";

describe("lowStockThreshold — the rule", () => {
  it("returns the stored value when it is readable and positive", () => {
    expect(lowStockThreshold("40", "g")).toBe(40);
    expect(lowStockThreshold("1.5", "oz")).toBe(1.5);
    expect(lowStockThreshold(40, "g"), "a number, not only a string").toBe(40);
  });

  it("falls back to THE UNIT'S fallback when nothing is stored", () => {
    expect(lowStockThreshold("", "g")).toBe(LOW_STOCK_DEFAULT_G);
    expect(lowStockThreshold("", "oz")).toBe(LOW_STOCK_DEFAULT_OZ);
    expect(lowStockThreshold(undefined, "oz")).toBe(LOW_STOCK_DEFAULT_OZ);
    // The half that matters: the two fallbacks DIFFER. Without this, a
    // unit-blind resolver would pass every case above.
    expect(LOW_STOCK_DEFAULT_G).not.toBe(LOW_STOCK_DEFAULT_OZ);
  });

  it("ZERO falls back to the fallback — and that is the guard that matters", () => {
    // `isLowStock` requires `w > 0 && w <= threshold`, so a threshold of 0
    // NEVER selects anything again: the « Stock bas » chip disappears and its
    // counter drops to zero, with nobody knowing why. A `??` or a plain
    // `isFinite` test would let that 0 through.
    expect(lowStockThreshold("0", "g")).toBe(LOW_STOCK_DEFAULT_G);
    expect(lowStockThreshold(0, "oz")).toBe(LOW_STOCK_DEFAULT_OZ);
    const presqueVide = { lots: [{ status: "jar", weightG: "5" }] };
    expect(
      isLowStock(presqueVide, lowStockThreshold("0", "g")),
      "with a mis-resolved threshold of 0, nothing is ever low on stock any more",
    ).toBe(true);
  });

  it("an unreadable or negative value falls back too", () => {
    for (const v of ["", "  ", "abc", "-5", null, {}, NaN, Infinity]) {
      expect(lowStockThreshold(v as any, "g"), String(v)).toBe(LOW_STOCK_DEFAULT_G);
    }
  });
});

describe("…and there is only ONE implementation", () => {
  /** Production sources, comments blanked out: this fix's comments QUOTE the
   *  old expression to explain what it cost, and a raw search would find the
   *  prose instead of the code — the trap this repository has already met
   *  four times. */
  function sansCommentaires(p: string): string {
    return readFileSync(p, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
      .replace(/(^|[^:])\/\/[^\n]*/g, (m, p1) => p1 + " ".repeat(m.length - p1.length));
  }

  const CONSOMMATEURS = [
    "src/App.tsx",
    "src/views/curator/HomeViewV2.tsx",
    "src/views/curator/InventoryListView.tsx",
    "src/views/curator/ShoppingModal.tsx",
    "src/views/curator/SettingsModal.tsx",
  ];

  it("no consumer resolves `watchLowWeight` by hand", () => {
    // THE RULE IS ABOUT THE PREFERENCE, NOT ABOUT THE SHAPE OF THE TERNARY —
    // and the first version of this case got that wrong. It forbade every
    // `weightUnit === "oz" ? … : …` ternary, which flagged `lowLotThreshold`
    // in `HomeViewV2`: a DIFFERENT threshold (the nearly empty jar), at a
    // single site, hence not the same class. A guard that gets correct code
    // rewritten is worse than no guard; what must be forbidden is resolving
    // `watchLowWeight` anywhere other than through the resolver.
    const fautifs: string[] = [];
    for (const p of CONSOMMATEURS) {
      for (const l of sansCommentaires(p).split("\n")) {
        if (!l.includes("watchLowWeight")) continue;
        if (l.includes("lowStockThreshold(")) continue;   // the right way
        if (/watchLowWeight\s*\)?\s*(\|\||\?\?)/.test(l) || /parseFloat\(\s*watchLowWeight/.test(l)) {
          fautifs.push(`${p} :: ${l.trim().slice(0, 70)}`);
        }
      }
    }
    expect(fautifs, "`watchLowWeight` is resolved by hand").toEqual([]);
  });

  it("…and they all go through the resolver", () => {
    // Non-vacuity: without it, deleting the threshold everywhere would satisfy
    // the case above by having no consumer left at all.
    for (const p of CONSOMMATEURS) {
      expect(sansCommentaires(p), p + " does not call lowStockThreshold")
        .toContain("lowStockThreshold(");
    }
  });
});
