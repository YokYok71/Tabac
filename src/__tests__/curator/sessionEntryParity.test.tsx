/**
 * THE TWO ENTRY POINTS OF A SESSION MUST BEHAVE THE SAME —
 * AND THAT WAS ASSERTED IN PROSE, CHECKED BY NOTHING.
 *
 * `SessionFormView` (manual entry) and `TastingView` (live tasting) call the
 * SAME three rules, and the source says so at each site: « identical to
 * SessionFormView so both session entry points behave the same », « mirror
 * of SessionFormView », « identical intent to SessionFormView ». That phrase
 * appears four times. Nobody checked it.
 *
 * MEASURED, by probing `TastingView` rule by rule against the WHOLE suite
 * (5813 cases):
 *
 *   pickSessionLot            → RED    (untrackedLotUsable.test.ts)
 *   estimateSessionWeight     → GREEN  ← not guarded
 *   computePipeGhostingRisk   → GREEN  ← not guarded
 *   pipeHoursSinceLastSession → GREEN  ← not guarded
 *
 * One in four. The other three could disappear from the tasting side without
 * a single assertion moving: the weight falling back to the global default
 * (hence a wrong debit on the lot with every bowl), the rest warning and the
 * ghosting warning simply absent. It is the shape this repo keeps paying for
 * — `chooseAutoSaveTarget`, `reDeductRestoredSessions`, `findParityGaps` — a
 * rule proven where it is DEFINED and not guarded where it is CALLED, except
 * that here there are TWO call sites and it is their AGREEMENT that is the
 * contract.
 *
 * WHY ONE FILE RATHER THAN ONE CASE PER VIEW. One case per view locks two
 * behaviours; it does not lock that they are THE SAME. Here the same fixture
 * runs through both views and the two results are compared with each other —
 * it is the only shape that can go red when one of the two drifts.
 *
 * WHAT IS DELIBERATELY NOT REQUIRED, because these are real differences and
 * an over-strict guard would get correct code rewritten:
 *
 *  - the GATE differs (`view === "addJ"` versus `stage === "setup"`): the
 *    form in EDIT mode keeps the recorded weight, a tasting has no
 *    equivalent;
 *  - the reference INSTANT for rest differs (the entered session's date+time
 *    versus `Date.now()`): a tasting starts now, by definition;
 *  - the form EXCLUDES the session being edited from the rest computation;
 *    a tasting edits nothing.
 *
 * What is required is the shared half: both consult the rule, and both show
 * its result.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderWithCtx } from "../viewTestUtils";
import { CuratorSessionFormView } from "../../views/curator/SessionFormView";
import { CuratorTastingView } from "../../views/curator/TastingView";
import { estimateSessionWeight } from "../../utils/bowlEstimate";

// ── The fixture, a single one, run through both views ───────────────────────
//
// Invented names: this repo no longer ships a catalogue and its test prose
// names no real blend.

/** 19 × 40 mm chamber — enough to produce an estimate that DIFFERS from the
 *  global default, which is the only way to tell "the view estimated" from
 *  "the view left the fallback". */
const PIPE = {
  id: 1, brand: "Halvorsen", name: "Foxtrot", shape: "Billiard",
  chamberDiameter: "19", chamberDepth: "40", status: "active",
};

/** Latakia — one of the `GHOSTING_FAMILIES`. Three sessions of this tobacco in
 *  the pipe are enough to declare it dedicated (MIN_TOTAL 3, DOMINANT_SHARE 0.6). */
const TOB_LATAKIA = {
  id: 10, brand: "R.T. Mallow", name: "Nightfall", category: "Latakia", cut: "Flake",
  lots: [{ id: "L10", status: "jar", weightG: "50", weightInitial: "50", dateOpened: "2024-01-15" }],
};

/** Virginia — a DIFFERENT family, and not ghosting itself: it is the incoming
 *  tobacco that triggers the warning in a Latakia pipe. */
const TOB_VIRGINIA = {
  id: 11, brand: "Vondel", name: "Goldleaf", category: "Virginia", cut: "Ribbon",
  lots: [{ id: "L11", status: "jar", weightG: "50", weightInitial: "50", dateOpened: "2024-02-01" }],
};

const TOBACCOS = [TOB_LATAKIA, TOB_VIRGINIA];

/** History that makes the pipe DEDICATED to Latakia, dated far enough back not
 *  to trigger the rest warning as well — the two rules must be observable
 *  separately. */
const SESSIONS_DEDICATED = [
  { id: 1, date: "2024-03-01", time: "20:00", pipeId: 1, tobaccoId: 10, weightG: "2.5", lotId: "L10" },
  { id: 2, date: "2024-03-05", time: "20:00", pipeId: 1, tobaccoId: 10, weightG: "2.5", lotId: "L10" },
  { id: 3, date: "2024-03-09", time: "20:00", pipeId: 1, tobaccoId: 10, weightG: "2.5", lotId: "L10" },
];

/** A single session, two hours ago: under the 24 h rest, and too few to
 *  declare a dedication. */
function sessionsSmokedHoursAgo(h: number) {
  const d = new Date(FIXED_NOW - h * 3600 * 1000);
  const iso = d.toISOString().slice(0, 10);
  const hhmm = String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  return [{ id: 1, date: iso, time: hhmm, pipeId: 1, tobaccoId: 10, weightG: "2.5", lotId: "L10" }];
}

/** Frozen clock. Rest is computed against `Date.now()` on the tasting side,
 *  and a test that lets the real clock run flips on its own over the course
 *  of the day — this repo has already been caught by a case whose verdict
 *  depended on the UTC hour. */
const FIXED_NOW = Date.UTC(2026, 5, 15, 21, 0, 0);

const SESS_DEFAULT_WEIGHT = "3";

function dataWith(sessions: any[]) {
  return {
    tobaccos: TOBACCOS, pipes: [PIPE],
    accessories: [], wishlist: [], sessions,
  };
}

/** FORM context, add mode.
 *
 *  The keys are `sessForm` / `setSessForm` — the view renames them while
 *  destructuring (`sessForm: form`). A first version passed `form` and
 *  `setForm`: the view rendered NOTHING and three cases blamed the code when
 *  the fault lay with the reader. It is the third time this repo has paid
 *  for this lesson — dumping the DOM once costs thirty seconds. */
function formCtx(over: Record<string, any> = {}) {
  const setForm = vi.fn();
  const form = {
    date: "2026-06-15", time: "21:00",
    tobaccoId: "", pipeId: "", lotId: "",
    weightG: "", duration: "", rating: 0, notes: "",
    ...(over.form || {}),
  };
  return {
    setForm,
    ctx: {
      view: "addJ",
      sessForm: form, setSessForm: setForm,
      BJ: { date: "", time: "", tobaccoId: "", pipeId: "", lotId: "", weightG: "", duration: "", rating: 0, notes: "" },
      sessDefaultWeight: SESS_DEFAULT_WEIGHT,
      weightUnit: "g",
      accountingEnabled: true,
      data: dataWith(over.sessions || []),
      addSession: vi.fn(), updateSession: vi.fn(), nav: vi.fn(),
      changeLotStatus: vi.fn(),
    },
  };
}

/** TASTING context, setup stage. */
function tastingCtx(over: Record<string, any> = {}) {
  const tastingSetupUpdate = vi.fn();
  const tasting = {
    stage: "setup",
    tobaccoId: "", pipeId: "", lotId: "", weightG: "",
    ...(over.tasting || {}),
  };
  return {
    tastingSetupUpdate,
    ctx: {
      view: "tasting",
      tasting, tastingSetupUpdate,
      tastingIgnite: vi.fn(), tastingCancel: vi.fn(),
      tastingStart: vi.fn(), tastingSetLocation: vi.fn(),
      sessDefaultWeight: SESS_DEFAULT_WEIGHT,
      weightUnit: "g",
      accountingEnabled: true,
      data: dataWith(over.sessions || []),
      changeLotStatus: vi.fn(),
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(FIXED_NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// ── 1. The estimated weight ─────────────────────────────────────────────────

describe("the weight is ESTIMATED on both sides, never left at the global default", () => {
  /** The value the rule produces for this pipe and this tobacco. Computed by
   *  the real function rather than hard-coded: the density table has moved
   *  several times and a number frozen here would go red on the next pass
   *  without saying anything useful. It is not circular — the view may call
   *  nothing, or call with the wrong arguments (the millimetres-taken-for-
   *  inches defect), and the comparison catches it. */
  const EXPECTED = estimateSessionWeight(PIPE, TOB_LATAKIA, SESS_DEFAULT_WEIGHT, "g");

  it("NON-VACUITY: the estimate DIFFERS from the global default", () => {
    // Without this guard, a view that completely ignores the estimate and
    // leaves the fallback would pass every case below. It is exactly the
    // probe that stayed green: `String(sessDefaultWeight)` instead of the
    // call.
    expect(EXPECTED).not.toBe(SESS_DEFAULT_WEIGHT);
    expect(parseFloat(EXPECTED)).toBeGreaterThan(0);
  });

  it("the session form writes it into its working copy", () => {
    const { setForm, ctx } = formCtx({
      form: { pipeId: "1", tobaccoId: "10", lotId: "L10" },
    });
    renderWithCtx(<CuratorSessionFormView />, ctx);
    const written = setForm.mock.calls.map((c) => c[0] && c[0].weightG).filter(Boolean);
    expect(written, "the form wrote no weight").not.toHaveLength(0);
    expect(written[written.length - 1]).toBe(EXPECTED);
  });

  it("the tasting writes THE SAME value", () => {
    const { tastingSetupUpdate, ctx } = tastingCtx({
      tasting: { pipeId: "1", tobaccoId: "10", lotId: "L10" },
    });
    renderWithCtx(<CuratorTastingView />, ctx);
    const written = tastingSetupUpdate.mock.calls
      .map((c) => c[0] && c[0].weightG)
      .filter((v: any) => v !== undefined && v !== "");
    expect(written, "the tasting wrote no weight").not.toHaveLength(0);
    expect(written[written.length - 1]).toBe(EXPECTED);
  });
});

// ── 2. The rest warning ─────────────────────────────────────────────────────

describe("the rest warning shows on BOTH sides", () => {
  const RECENT = sessionsSmokedHoursAgo(2);

  it("the form shows it when the pipe was smoked 2 h ago", () => {
    const { ctx } = formCtx({
      form: { pipeId: "1", tobaccoId: "10", lotId: "L10" },
      sessions: RECENT,
    });
    const { container } = renderWithCtx(<CuratorSessionFormView />, ctx);
    expect(container.textContent).toContain("pipe_rest_warn");
  });

  it("the tasting too", () => {
    const { ctx } = tastingCtx({
      tasting: { pipeId: "1", tobaccoId: "10", lotId: "L10" },
      sessions: RECENT,
    });
    const { container } = renderWithCtx(<CuratorTastingView />, ctx);
    expect(container.textContent).toContain("pipe_rest_warn");
  });

  it("and NEITHER shows it when the pipe has rested", () => {
    // The counter-case. Without it, a view that always displayed the warning
    // would satisfy both cases above — a check that always shouts says
    // nothing.
    const rested = sessionsSmokedHoursAgo(72);
    const f = formCtx({ form: { pipeId: "1", tobaccoId: "10", lotId: "L10" }, sessions: rested });
    const g = tastingCtx({ tasting: { pipeId: "1", tobaccoId: "10", lotId: "L10" }, sessions: rested });
    expect(renderWithCtx(<CuratorSessionFormView />, f.ctx).container.textContent)
      .not.toContain("pipe_rest_warn");
    expect(renderWithCtx(<CuratorTastingView />, g.ctx).container.textContent)
      .not.toContain("pipe_rest_warn");
  });
});

// ── 3. The ghosting warning ─────────────────────────────────────────────────

describe("the ghosting warning shows on BOTH sides", () => {
  it("the form shows it: a pipe dedicated to Latakia, Virginia going into it", () => {
    const { ctx } = formCtx({
      form: { pipeId: "1", tobaccoId: "11", lotId: "L11" },
      sessions: SESSIONS_DEDICATED,
    });
    const { container } = renderWithCtx(<CuratorSessionFormView />, ctx);
    expect(container.textContent).toContain("ghost_warn_body");
  });

  it("the tasting too", () => {
    const { ctx } = tastingCtx({
      tasting: { pipeId: "1", tobaccoId: "11", lotId: "L11" },
      sessions: SESSIONS_DEDICATED,
    });
    const { container } = renderWithCtx(<CuratorTastingView />, ctx);
    expect(container.textContent).toContain("ghost_warn_body");
  });

  it("and NEITHER shows it when the same tobacco goes back in", () => {
    // Counter-case: same history, but the incoming tobacco IS the Latakia the
    // pipe is dedicated to. There is nothing to warn about.
    const f = formCtx({ form: { pipeId: "1", tobaccoId: "10", lotId: "L10" }, sessions: SESSIONS_DEDICATED });
    const g = tastingCtx({ tasting: { pipeId: "1", tobaccoId: "10", lotId: "L10" }, sessions: SESSIONS_DEDICATED });
    expect(renderWithCtx(<CuratorSessionFormView />, f.ctx).container.textContent)
      .not.toContain("ghost_warn_body");
    expect(renderWithCtx(<CuratorTastingView />, g.ctx).container.textContent)
      .not.toContain("ghost_warn_body");
  });
});
