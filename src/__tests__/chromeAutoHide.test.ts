/**
 * HIDING THE CHROME — the rule, and its wiring.
 *
 * Two halves, because this repo has paid for the second one six times: a rule
 * proven where it is DEFINED and not guarded where it is CALLED
 * (`chooseAutoSaveTarget`, `reDeductRestoredSessions`, `findParityGaps`,
 * `useUnsavedFormGuard`…). `nextChromeState` can be perfect and `CuratorApp`
 * never plug it in: the result would be a feature that does not exist, with
 * a green suite.
 *
 * WHAT BREAKING IT COSTS, clause by clause:
 *
 *  • scope — hiding on `catalogue` removes the BACK button while browsing a
 *    long list; on a form, the bar carries « Enregistrer ». This is the clause
 *    that protects an exit, not a comfort.
 *  • scrolling up — if an upward movement does not reveal, search and filters
 *    become unreachable except by going all the way to the top. The gesture
 *    by which one asks for them again would no longer work.
 *  • short page — without it, a three-row list sees its navigation flicker
 *    for zero gain.
 *  • top zone — without it, a one-pixel scroll from the top makes the bar
 *    disappear before any space has been gained.
 */

import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import {
  canAutoHideChrome, nextChromeState, initialChromeScrollState,
  CHROME_REVEAL_TOP_PX, CHROME_HIDE_DELTA_PX, CHROME_MIN_OVERFLOW_RATIO,
  type ChromeScrollState,
} from "../utils/chromeAutoHide";
import { shouldShowDock } from "../utils/dockVisibility";

/** A page clearly longer than the screen, far from the top. */
const LONG = { viewportH: 800, docH: 4000 };
const DEEP = CHROME_REVEAL_TOP_PX + 500;

/** Replays a SEQUENCE of positions as the hook would — one measurement per
 *  frame — and returns the final state.
 *
 *  The cases go through here rather than through a single call because the
 *  rule now applies to a TRAVEL and not to a step: a single-call case can no
 *  longer, by construction, distinguish "12 px at once" from "four times
 *  3 px", which is exactly the difference the shipped defect had let
 *  through. */
function replay(positions: number[], page = LONG, start?: ChromeScrollState): ChromeScrollState {
  let s = start ?? initialChromeScrollState(positions[0] ?? 0);
  for (const y of positions) s = nextChromeState(s, { ...page, scrollY: y });
  return s;
}

/** The REAL view identifiers, extracted from the views themselves.
 *
 *  WRITTEN AFTER A HOLLOW TEST, AND THAT IS THE REASON FOR THIS DERIVATION.
 *  The first version of this file asserted `canAutoHideChrome("catalogue")`
 *  — but the view is called `catalog`. The case therefore passed for the
 *  wrong reason: it measured a string that exists NOWHERE in the app, and it
 *  would have stayed green even if the real `catalog` had been added to the
 *  scope. It is the most important exclusion of the lot (its bar carries the
 *  only exit) and nothing guarded it.
 *
 *  A list rewritten by hand would have the same defect. So we read the views'
 *  guards (`view !== "x"` / `view === "x"`): an identifier that does not
 *  appear there does not exist. */
function realViewIds(): Set<string> {
  const out = new Set<string>();
  for (const f of readdirSync("src/views/curator")) {
    if (!f.endsWith(".tsx")) continue;
    const src = readFileSync("src/views/curator/" + f, "utf8");
    for (const m of src.matchAll(/view\s*[!=]==\s*"([a-zA-Z]+)"/g)) out.add(m[1]!);
    // Documentation pages are not guarded by `view !== "x"`: they go through
    // a registry and are reached by `nav("changelog")`. Without this second
    // source, they would count as ghosts.
    for (const m of src.matchAll(/nav\(\s*"([a-zA-Z]+)"/g)) out.add(m[1]!);
  }
  return out;
}

describe("canAutoHideChrome — the scope is the DOCK's", () => {
  const REAL = realViewIds();

  it("auto-hide applies EXACTLY where the chrome is shown", () => {
    // THE ASSERTION THAT REPLACES A LIST, and removes a whole class of bug.
    // I kept an `AUTO_HIDE_VIEWS` by hand for three commits; it produced
    // THREE ghost strings — « catalogue » (the view is `catalog`), then
    // « detail »/« pipeDet »/« accDet » (sub-states, not views) — the last of
    // which shipped the very defect the scope existed to prevent. A copied
    // list always agrees with itself. Here we no longer compare against a
    // list: we compare the TWO decisions over every identifier the app
    // declares, and over both states of the wishlist overlay.
    expect(REAL.size, "no identifier read — the comparison would be hollow")
      .toBeGreaterThan(10);
    const mismatches: string[] = [];
    for (const v of REAL) {
      for (const g of [{}, { showWishForm: true }, { editWishId: 7 }]) {
        if (canAutoHideChrome(v, g) !== shouldShowDock(v, g)) mismatches.push(v + " " + JSON.stringify(g));
      }
    }
    expect(mismatches, "auto-hide and the dock no longer agree").toEqual([]);
  });

  it("the pages THAT CARRY the menus auto-hide — detail pages and catalogue included", () => {
    // The criterion is the user's: « toutes les pages où se trouvent les
    // menus » (every page that has the menus). The catalogue is one of them,
    // and so are the detail entries — they do not change view, they render
    // under `inv`/`pipes`/`acc`, so their list covers them with no extra clause.
    for (const v of ["home", "inv", "pipes", "acc", "journal", "stats", "catalog"]) {
      expect(REAL.has(v), `« ${v} » is not a real view identifier`).toBe(true);
      expect(canAutoHideChrome(v), v).toBe(true);
    }
  });

  it("the pages WITHOUT menus do not auto-hide — there is nothing to clear away", () => {
    for (const v of ["tasting", "addT", "editT", "addP", "editP", "addA", "editA",
                     "addJ", "editJ", "help", "changelog", "privacy", "licenses"]) {
      expect(REAL.has(v), `« ${v} » is not a real view identifier`).toBe(true);
      expect(canAutoHideChrome(v), v).toBe(false);
    }
  });

  it("the wishlist overlay suspends auto-hide", () => {
    // It covers the screen like a form — and since it already hides the dock,
    // the derivation gives this for free.
    expect(canAutoHideChrome("inv", { showWishForm: true })).toBe(false);
    expect(canAutoHideChrome("inv", { editWishId: 42 })).toBe(false);
    expect(canAutoHideChrome("inv", { showWishForm: false, editWishId: null })).toBe(true);
  });
});

describe("nextChromeState — the rule", () => {
  it("a clear downward scroll hides", () => {
    expect(replay([DEEP, DEEP + CHROME_HIDE_DELTA_PX + 1]).hidden).toBe(true);
  });

  it("A SLOW SWIPE hides too — the threshold is a DISTANCE, not a speed", () => {
    // THE SHIPPED DEFECT, AND THE ONLY CASE THAT WOULD HAVE SEEN IT. The
    // threshold was compared against the step of ONE FRAME; since the hook
    // measures only once per frame, it had become ~720 px/s. Four 3 px steps
    // do go down 12 px and crossed nothing. Each step below is INDIVIDUALLY
    // under the threshold: that is what makes the case non-trivial.
    const step = 3;
    expect(step).toBeLessThan(CHROME_HIDE_DELTA_PX);
    const sequence = [DEEP, DEEP + step, DEEP + 2 * step, DEEP + 3 * step, DEEP + 4 * step, DEEP + 5 * step];
    expect(replay(sequence).hidden).toBe(true);
  });

  it("ANY upward movement reveals, even by one pixel AFTER a long descent", () => {
    // The half that makes the chrome recoverable. A symmetric threshold would
    // look consistent and would be the defect: you would have to scroll up
    // decisively to recover a bar that left at the slightest tremor.
    //
    // "AFTER A LONG DESCENT" IS THE PART THAT MATTERS, and it is new. With an
    // accumulated travel, a single reference point was no longer enough: down
    // 300 px then up 1, the total stays +299 and the bar would have stayed
    // hidden. That is the trap the second reference point (`anchorY`, reset on
    // reversal) exists to avoid, and this case is what attests it.
    const scrolledDown = replay([DEEP, DEEP + 300]);
    expect(scrolledDown.hidden).toBe(true);
    expect(nextChromeState(scrolledDown, { ...LONG, scrollY: DEEP + 299 }).hidden).toBe(false);
  });

  it("a descent BELOW the threshold changes nothing — no oscillation", () => {
    expect(replay([DEEP, DEEP + CHROME_HIDE_DELTA_PX]).hidden).toBe(false);
    const cache = { hidden: true, anchorY: DEEP, lastY: DEEP };
    expect(replay([DEEP + CHROME_HIDE_DELTA_PX], LONG, cache).hidden).toBe(true);
  });

  it("near the top, always visible — even while scrolling down", () => {
    const cache = { hidden: true, anchorY: 0, lastY: 0 };
    expect(replay([CHROME_REVEAL_TOP_PX], LONG, cache).hidden).toBe(false);
    // And the bound does bite: one pixel lower, the descent takes over again.
    expect(replay([
      CHROME_REVEAL_TOP_PX + 1,
      CHROME_REVEAL_TOP_PX + CHROME_HIDE_DELTA_PX + 2,
    ]).hidden).toBe(true);
  });

  it("the zones where nothing hides START AGAIN FROM ZERO", () => {
    // THIS CASE IS ABOUT THE STATE, NOT ABOUT `hidden`, AND THAT IS
    // DELIBERATE — written this way after a probe rejected the first version.
    // I had claimed that without this reset "starting again from the top and
    // going down two pixels would hide at once"; that is FALSE, the reversal
    // rule re-anchors on the first change of direction, so the `hidden`
    // output is identical in both forms. A case that measured `hidden` would
    // have stayed green with the defect reintroduced: it did.
    //
    // What the reset really guarantees is more modest and worth pinning: the
    // state keeps NO memory of a travel begun where hiding does not apply —
    // it is the same normalisation the idle timer uses to reveal.
    expect(replay([DEEP, DEEP + 300, 40])).toEqual(initialChromeScrollState(40));
    const short = { viewportH: 800, docH: 900 };
    expect(replay([DEEP, DEEP + 300], short)).toEqual(initialChromeScrollState(DEEP + 300));
  });

  it("a page that is too short NEVER auto-hides", () => {
    const short = { viewportH: 800, docH: 800 + 800 * CHROME_MIN_OVERFLOW_RATIO };
    expect(replay([DEEP, DEEP + 500], short).hidden).toBe(false);
    // Non-vacuity: the SAME descent on a long page does hide. Without this
    // half, a rule that never hides would pass the case above.
    expect(replay([DEEP, DEEP + 500]).hidden).toBe(true);
  });

  it("the iOS bounce (negative scroll) reveals instead of hiding", () => {
    const cache = { hidden: true, anchorY: 0, lastY: 0 };
    expect(replay([-60], LONG, cache).hidden).toBe(false);
  });
});

describe("…and the shell does WIRE the rule", () => {
  const shell = readFileSync("src/CuratorApp.tsx", "utf8");

  it("CuratorApp composes auto-hide WITH shouldShowDock, not alongside it", () => {
    // Dock visibility keeps ONE definition. A second source of truth would
    // diverge silently — the class this repo paid for on the low-stock
    // threshold (six copies) and on the collections predicate (four).
    expect(shell).toContain("shouldShowDock(view,");
    expect(shell).toContain("canAutoHideChrome(view,");
    expect(shell).toContain("useChromeAutoHide(");
    // THE SAME GATE FOR BOTH CALLS. The derivation only holds if the call
    // site gives both functions the SAME state: passing them different gates
    // would make them diverge despite a derived rule, and it would be all the
    // harder to see because the code would look correct.
    const gateOf = (re: RegExp) => (shell.match(re) || [])[1];
    const gDock = gateOf(/shouldShowDock\(view,\s*(\{[^}]*\})/);
    const gChrome = gateOf(/canAutoHideChrome\(view,\s*(\{[^}]*\})/);
    expect(gDock, "shouldShowDock call not found").toBeTruthy();
    expect(gChrome, "canAutoHideChrome call not found").toBeTruthy();
    expect(gChrome, "the dock and auto-hide do not receive the same state").toBe(gDock);
  });

  it("the top bar AND the dock receive auto-hide", () => {
    // BOTH HALVES ARE REQUIRED. Wiring the dock alone would leave the feature
    // half-done with a green suite, and it is exactly the half the user asked
    // to have added.
    expect(shell, "the shell does not set --chrome-shift for the TopBar")
      .toContain("--chrome-shift");
    expect(shell, "the dock does not receive hidden — it is in a portal, it cannot inherit")
      .toMatch(/hidden=\{chromeHidden\}/);
  });

  it("Home has its OWN header, and it honours the variable too", () => {
    // `HomeViewV2` does not use the `TopBar` primitive: it builds its header by
    // hand, with the same sticky, blurred recipe. It is therefore a SECOND
    // call site, invisible from `primitives.tsx` — and the kind of place where
    // a feature stops without anything saying so. It inherits
    // `--chrome-shift` because its header is a descendant of `<main>`.
    const home = readFileSync("src/views/curator/HomeViewV2.tsx", "utf8");
    expect(home, "the Home header does not honour --chrome-shift: the page does not auto-hide")
      .toContain("var(--chrome-shift, none)");
  });

  it("the TopBar honours the variable, and the dock COMPOSES its translateZ", () => {
    const topbar = readFileSync("src/components/curator/primitives.tsx", "utf8");
    expect(topbar).toContain("var(--chrome-shift, none)");
    const dock = readFileSync("src/components/curator/BottomDock.tsx", "utf8");
    // `translateZ(0)` is deliberate (the backdrop-blur root): overwriting it
    // would break a hard-won invariant, so the translation is added to it.
    expect(dock, "the dock's translateZ(0) was replaced instead of composed")
      .toContain('"translateZ(0) translateY(140%)"');
  });
});
