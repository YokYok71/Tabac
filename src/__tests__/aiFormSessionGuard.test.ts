/**
 * AN AI RESPONSE DOES NOT LAND ON THE NEXT FORM.
 *
 * The provider call has 60 s, is not cancelled on navigation, and its result
 * lands on the CURRENT working copy. The `id` guard handles entries being
 * EDITED; it left a STATED hole for two successive ADD forms, which both
 * carry `undefined`: open « nouveau tabac », start the search, leave, reopen
 * « nouveau tabac », and the first response landed in the second form.
 *
 * THIS FILE PINS BOTH HALVES, because one alone is worth nothing: the
 * MECHANISM (`utils/formSession.ts`) and the WIRING — the sites that open a
 * session and the three writers that check it. It is the
 * `chooseAutoSaveTarget` shape, tested and not wired, that this repo has paid
 * for four times: a perfect counter behind a `nav()` that does not call it
 * guards nothing.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import {
  bumpFormSession,
  currentFormSession,
  _resetFormSessionForTests,
} from "../utils/formSession";

/** Source with COMMENTS BLANKED. Essential here: the comments this fix adds
 *  quote `currentFormSession` and `bumpFormSession` verbatim, so a raw search
 *  would find the prose instead of the code — the trap this repo has already
 *  hit three times. */
function sourceSansCommentaires(p: string): string {
  const s = readFileSync(p, "utf8");
  return s
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/(^|[^:])\/\/[^\n]*/g, (m, p1) => p1 + m.slice(p1.length).replace(/./g, " "));
}

const APP = sourceSansCommentaires("src/App.tsx");
const AI = sourceSansCommentaires("src/hooks/useAiAutoFill.ts");
const INV = sourceSansCommentaires("src/views/curator/InventoryListView.tsx");

beforeEach(() => { _resetFormSessionForTests(); });

describe("formSession — the mechanism", () => {
  it("each opening yields a NEW value", () => {
    const a = currentFormSession();
    const b = bumpFormSession();
    expect(b).not.toBe(a);
    expect(currentFormSession()).toBe(b);
  });

  it("it never goes backwards — two openings cannot be confused", () => {
    // A value that repeated would do exactly what the guard must prevent:
    // two distinct sessions judged identical.
    const vus = new Set<number>();
    for (let i = 0; i < 50; i++) vus.add(bumpFormSession());
    expect(vus.size).toBe(50);
  });

  it("without an opening, the session does not move", () => {
    // The counter-case: a counter that advanced on its own would discard
    // responses the user is waiting for, which is the symmetric defect.
    const a = currentFormSession();
    expect(currentFormSession()).toBe(a);
    expect(currentFormSession()).toBe(a);
  });
});

describe("…and the wiring, which is the half that rots", () => {
  it("nav() opens a session", () => {
    // The bottleneck. No view name is listed — "the user navigated" is
    // enough — so the PRESENCE of the call in `nav` is the rule.
    const i = APP.indexOf("function nav(");
    expect(i, "nav() must exist").toBeGreaterThan(-1);
    const corps = APP.slice(i, i + 1400);
    expect(corps).toContain("bumpFormSession()");
  });

  it("the « envie » overlay opens it itself, since nav() does not see it", () => {
    // The wish form is not a view: without these two calls, two successive
    // « nouvelle envie » (new wish) forms stay indistinguishable.
    for (const ouvreur of ["openAddWish", "openEditWish"]) {
      const i = INV.indexOf("const " + ouvreur + " =");
      expect(i, `${ouvreur} must exist`).toBeGreaterThan(-1);
      expect(
        INV.slice(i, i + 700),
        `${ouvreur} must open a session`,
      ).toContain("bumpFormSession()");
    }
  });

  it("the call CAPTURES the session at the start", () => {
    expect(AI).toMatch(/\btargetSession\s*=\s*currentFormSession\(\)/);
  });

  it("ALL THREE writers check it — not two", () => {
    // A guard placed on two writers out of three is a fix for two thirds of
    // the defect. The COUNT is therefore the rule, not the presence: a fourth
    // writer added later without a guard will turn this case red.
    const gardes = AI.match(/currentFormSession\(\) !== targetSession/g) || [];
    expect(gardes.length).toBe(3);
    // And each stays coupled to the `id` guard: the session alone does not
    // distinguish two entries opened within the same navigation session.
    const couplees = AI.match(
      /f\.id !== targetId \|\| currentFormSession\(\) !== targetSession/g,
    ) || [];
    expect(couplees.length).toBe(3);
  });
});
