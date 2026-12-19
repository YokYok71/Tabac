/**
 * The 30-day trash purge — the third sibling, and the one with no lock.
 *
 * A critical closure bug was fixed in THREE startup effects at once: the
 * orphan-photo GC, the lot-integrity probe, and this one. Each was
 * `useEffect(fn, [])` reading `data` from the mount-time closure, which is
 * the empty `INIT` shell (load() is async). Two of the three got a
 * regression lock — `imgGcGating.test.tsx` and `lotIntegrityProbeGating.test.tsx`
 * — because they had been extracted into hooks and could be mounted. This one
 * stayed inline in App.tsx and got none.
 *
 * Audited, measured rather than assumed. Four separate re-injections
 * against the full suite, all SURVIVED with 3760/3760 green:
 *   • removing `if (loading) return;`           → purge runs against INIT
 *   • reverting the dep array to `[]`           → bound to the mount snapshot
 *   • reading `data` instead of the ref         → the bug verbatim
 *   • flipping the cutoff sign to `Date.now() +`→ hard-deletes EVERY trashed
 *     row on the next launch, 30 days early, with no user action
 *
 * The last one is why this file exists rather than a TODO. The purge is the
 * only code path in the app that permanently removes user data without the
 * user asking; a sign flip there is unrecoverable and silent, and nothing in
 * 3760 tests noticed.
 *
 * App.tsx's own comment already claims "the regression test
 * (trashPurgeGating.test) locks the loading-gated form". Until this file it
 * did not exist — a cited guard that was never written, which reads as
 * verified to anyone who checks by reading.
 *
 * WHY SOURCE-LEVEL, and what that does NOT buy. The effect lives inside the
 * App component behind ~50 hooks, so mounting it to observe one setTimeout
 * would test the harness more than the wiring; the repo's established answer
 * is a source assertion (invariantWiring, navScrollGuard, iosPwaDockGuard,
 * docCheckWiring all do this). The honest limitation: this locks the SHAPE of
 * the four invariants, not their behaviour — a semantically-equivalent rewrite
 * would fail here even though it is correct, and a novel way to break the
 * purge would pass. The strong version is the extraction its two siblings got
 * (`useOrphanPhotoGC`, `useLotIntegrityProbe`), which would let the real code
 * be mounted; that is a production change and a CLAUDE.md structure entry, so
 * it is recorded here as the next step rather than taken.
 */

import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import * as U from "../utils";

const APP_SRC = fs.readFileSync(path.resolve(__dirname, "../App.tsx"), "utf8");

// Blank comments while preserving length, so an assertion can never be
// satisfied by prose ABOUT the code — the exact case docCheckWiring relies on,
// and the one that matters most here, since App.tsx describes this effect at
// length directly above it.
function stripComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/(^|[^:])\/\/[^\n]*/g, (m, p1) => p1 + " ".repeat(m.length - p1.length));
}

// The effect, from its refs down to and including its dependency array.
function extractPurgeEffect(src: string): string | null {
  const start = src.indexOf("var trashPurgeRanRef");
  if (start < 0) return null;
  const tail = src.slice(start);
  const endM = tail.match(/\n {2}\}, \[[^\]]*\]\);/);
  if (!endM) return null;
  return tail.slice(0, (endM.index as number) + endM[0].length);
}

const EFFECT = extractPurgeEffect(APP_SRC);
const BODY = EFFECT === null ? "" : stripComments(EFFECT);

describe("startup trash purge — the gating invariants", () => {
  it("App.tsx still contains the purge effect this guard inspects", () => {
    // Guards the guard: a rename or an extraction into a hook must fail HERE,
    // loudly, rather than turn every assertion below into a vacuous pass.
    expect(EFFECT).not.toBeNull();
    expect(BODY).toMatch(/sweepExpiredTrash\s*\(/);
  });

  it("is gated on loading === false, so it never runs against the INIT shell", () => {
    // Without this the purge fires during load(), sees an empty cellar, and
    // `changed` is always false — the 30-day retention silently never runs
    // (the symptom: soft-deleted rows lived forever in every backup).
    expect(BODY).toMatch(/if\s*\(\s*loading\s*\)\s*return\s*;/);
  });

  it("depends on [loading] — never [] , which binds it to the mount snapshot", () => {
    const dep = BODY.match(/\n {2}\}, \[([^\]]*)\]\);/);
    expect(dep).not.toBeNull();
    expect(dep![1]!.trim()).toBe("loading");
  });

  it("reads the LATEST data through the ref, not the effect's closure", () => {
    expect(BODY).toMatch(/sweepExpiredTrash\s*\(\s*trashPurgeDataRef\.current/);
    // And the ref is actually kept current on every render.
    expect(stripComments(APP_SRC)).toMatch(
      /useEffect\s*\(\s*function\s*\(\)\s*\{\s*trashPurgeDataRef\.current\s*=\s*data;\s*\}\s*\)\s*;/,
    );
  });

  it("computes the cutoff in the PAST — a sign flip would purge everything", () => {
    // `<clock> + retention` makes every trashed row "older than the cutoff",
    // so the next launch hard-deletes the entire trash 30 days early. This is
    // the only unprompted permanent deletion in the app.
    //
    // REPOINTED, and the reversal is recorded here rather than in a commit.
    // This case pinned `Date.now() - TRASH_RETENTION_DAYS`, and it went RED
    // the day the sweep's clock became bounded — that is, the wiring check
    // worked. What it protects is the SIGN, not where the clock comes from:
    // the cutoff must be IN THE PAST. That property is intact; only the source
    // changed, and it now has its own cases further down. Do not bring it
    // back to `Date.now()`: that would re-require the bare clock the fix
    // removes.
    const line = BODY.split("\n").find((l) => /cutoffMs\s*=/.test(l));
    expect(line).toBeTruthy();
    expect(line!).toMatch(/-\s*TRASH_RETENTION_DAYS/);
    expect(line!).not.toMatch(/\+\s*TRASH_RETENTION_DAYS/);
  });

  it("saves only when the sweep actually changed something", () => {
    // An unconditional save() would rewrite localStorage on every launch and,
    // worse, persist a payload the sweep never touched.
    expect(BODY).toMatch(/if\s*\(\s*res\.changed\s*\)\s*save\s*\(\s*res\.next\s*\)/);
  });

  it("runs once — the ran-ref guard survives a later loading toggle", () => {
    expect(BODY).toMatch(/if\s*\(\s*trashPurgeRanRef\.current\s*\)\s*return\s*;/);
    expect(BODY).toMatch(/trashPurgeRanRef\.current\s*=\s*true\s*;/);
  });

  it("clears its timer on unmount", () => {
    expect(BODY).toMatch(/clearTimeout\s*\(/);
  });
});

describe("the two sibling startup effects keep their own gates", () => {
  // Stated here as well as in their own files because the three were ONE bug
  // and are only ever re-broken as a set: whoever "simplifies" one dep array
  // reaches for the others in the same pass.
  const GC_SRC = stripComments(
    fs.readFileSync(path.resolve(__dirname, "../hooks/useOrphanPhotoGC.ts"), "utf8"),
  );
  const PROBE_SRC = stripComments(
    fs.readFileSync(path.resolve(__dirname, "../hooks/useLotIntegrityProbe.ts"), "utf8"),
  );

  it("useOrphanPhotoGC is loading-gated and keyed on [loading]", () => {
    expect(GC_SRC).toMatch(/if\s*\(\s*loading\s*\)\s*return\s*;/);
    expect(GC_SRC).toMatch(/\}, \[loading\]\);/);
  });

  it("useLotIntegrityProbe is loading-gated and keyed on [loading]", () => {
    expect(PROBE_SRC).toMatch(/if\s*\(\s*loading\s*\)\s*return\s*;/);
    expect(PROBE_SRC).toMatch(/\}, \[loading\]\);/);
  });
});

/**
 * THE SWEEP'S CLOCK IS BOUNDED, AND THAT IS A CHOICE RATHER THAN A DETECTION.
 *
 * The defect stayed written in CLAUDE.md — « DISCLOSED AND NOT FIXED » —
 * because the obvious guard is wrong: refusing to sweep when the cutoff is
 * past every stamp would break the user who simply has not opened the app for
 * two months. NO local data separates that case from a clock running ahead:
 * both put `Date.now()` far ahead of every stamp.
 *
 * So we do not distinguish, we BOUND — see the block above
 * `TRASH_RETENTION_DAYS` (constants.ts). What is locked here is the PROPERTY
 * that matters: a row deleted since the previous launch cannot be purged by a
 * clock jump.
 */
describe("trustedSweepNow — bounding without claiming to detect", () => {
  const DAY = 24 * 3600 * 1000;
  const CAP = 30 * DAY;

  it("normal use is not throttled: the mark follows the clock", () => {
    // By FAR the most frequent case, pinned first: anyone who opens the app
    // more often than once a month must see behaviour identical down to the
    // byte.
    const hier = 1_000_000_000_000;
    expect(U.trustedSweepNow(hier + DAY, hier, CAP)).toBe(hier + DAY);
    expect(U.trustedSweepNow(hier + 29 * DAY, hier, CAP)).toBe(hier + 29 * DAY);
  });

  it("THE DEFECT: a clock one year ahead cannot get past the mark", () => {
    const dernier = 1_000_000_000_000;
    const folle = dernier + 365 * DAY;
    const trusted = U.trustedSweepNow(folle, dernier, CAP);
    expect(trusted).toBe(dernier + CAP);
    // What it gives in practice: the cutoff does not go past the previous
    // launch, so nothing deleted SINCE that launch is purgeable.
    const coupure = trusted - 30 * DAY;
    expect(coupure).toBe(dernier);
    const suppriméeApres = dernier + DAY;
    expect(suppriméeApres > coupure).toBe(true);
  });

  it("a real absence converges, it is not blocked", () => {
    // The half the naive guard broke. Two months away: the first launch
    // advances by the bound, the second catches up.
    const dernier = 1_000_000_000_000;
    const now = dernier + 60 * DAY;
    const premier = U.trustedSweepNow(now, dernier, CAP);
    expect(premier).toBe(dernier + CAP);
    expect(U.trustedSweepNow(now, premier, CAP)).toBe(now);
  });

  it("a clock that goes BACKWARDS is absorbed — the mark follows it down", () => {
    // The NTP correction after an aberrant boot. Without the `min`, a single
    // bad reading would stay engraved and throttle the sweep forever.
    const aberrante = 1_000_000_000_000 + 365 * DAY;
    const vraie = 1_000_000_000_000;
    expect(U.trustedSweepNow(vraie, aberrante, CAP)).toBe(vraie);
  });

  it("first run: no mark, no basis for bounding", () => {
    const now = 1_000_000_000_000;
    for (const vide of [null, undefined, 0, NaN, -1]) {
      expect(U.trustedSweepNow(now, vide as any, CAP), String(vide)).toBe(now);
    }
  });

  it("an unreadable `now` purges nothing rather than purging everything", () => {
    // The cutoff would be `NaN - 30d`, and every comparison against NaN is
    // false — hence « nothing gets purged ». Pinned so that it stays the fallback.
    expect(U.trustedSweepNow(NaN as any, 1_000, CAP)).toBe(0);
  });
});

describe("…and the wiring, which is the half that rots", () => {
  it("App.tsx goes through trustedSweepNow, not a bare Date.now()", () => {
    // The pure function can be perfect while the effect still calls
    // `Date.now()` directly — the `chooseAutoSaveTarget` shape, tested and
    // not wired, that this repo has already paid for.
    // BODY is the effect with COMMENTS BLANKED — essential here, since the
    // comments I just wrote quote `Date.now()` in full.
    expect(BODY).toContain("trustedSweepNow(");
    expect(BODY).toMatch(/cutoffMs\s*=\s*trustedNow\s*-/);
    // And above all: no more `Date.now()` serving directly as the cutoff.
    expect(BODY).not.toMatch(/cutoffMs\s*=\s*Date\.now\(\)\s*-/);
  });

  it("the mark is read back AND rewritten, otherwise the bound bounds nothing", () => {
    expect(BODY).toContain("lsGet(SWEEP_CLOCK_KEY)");
    expect(BODY).toContain("lsSet(SWEEP_CLOCK_KEY");
  });

  it("the BOUND is TRASH_RETENTION_DAYS, the same constant as the cutoff", () => {
    // The one thing none of the cases above can see: they all pass `CAP` as
    // a literal, because the bound is a PARAMETER. A caller writing
    // `60 * 24 * 3600 * 1000` would leave them all green while silently
    // breaking the guarantee — the cutoff would go past the previous mark,
    // and a row deleted since the launch before would become purgeable again
    // through a clock jump.
    //
    // This is also what replaces the `SWEEP_CLOCK_MAX_ADVANCE_DAYS` alias:
    // knip flagged it as a duplicate export, but the reason to remove it is
    // that a separate name gets tuned without seeing what it breaks. The
    // equality is structural now, and pinned here.
    const appel = BODY.match(/trustedSweepNow\(([\s\S]*?)\);/);
    expect(appel, "the trustedSweepNow call cannot be found").toBeTruthy();
    expect(appel![1]).toMatch(/TRASH_RETENTION_DAYS\s*\*\s*24\s*\*\s*3600\s*\*\s*1000/);
    // And the cutoff reads the SAME constant, otherwise the two can diverge.
    expect(BODY).toMatch(
      /cutoffMs\s*=\s*trustedNow\s*-\s*TRASH_RETENTION_DAYS\s*\*\s*24\s*\*\s*3600\s*\*\s*1000/,
    );
  });

  it("the FIRST run seeds the mark and does not sweep", () => {
    // The last hole in the bound, and the only launch it did not protect:
    // without a mark there is nothing to bound. This is not a lab case — it
    // is the first launch AFTER the update, full cellar and no mark.
    //
    // THE ORDER IS THE WHOLE RULE: the mark must be WRITTEN before the
    // return, otherwise the next launch in turn finds itself without a mark
    // and the hole never closes — it moves by one launch each time.
    const iMarque = BODY.indexOf("lsSet(SWEEP_CLOCK_KEY");
    const iRetour = BODY.search(/if\s*\(!\s*aUneMarque\s*\)\s*return\s*;/);
    const iBalayage = BODY.indexOf("sweepExpiredTrash(");
    expect(iMarque, "the mark must be written").toBeGreaterThan(-1);
    expect(iRetour, "the first run must exit before the sweep").toBeGreaterThan(-1);
    expect(iBalayage, "the sweep must be there").toBeGreaterThan(-1);
    expect(iMarque).toBeLessThan(iRetour);
    expect(iRetour).toBeLessThan(iBalayage);
    // And the mark must be DERIVED from the value read back. Without this
    // line, writing `var aUneMarque = false;` would leave everything above
    // green while the sweep would NEVER run AGAIN — the silent failure this
    // whole area exists to avoid, obtained by « simplifying » it.
    expect(BODY).toMatch(/aUneMarque\s*=\s*isFinite\(\s*lastTrusted\s*\)\s*&&\s*lastTrusted\s*>\s*0/);
  });
});
