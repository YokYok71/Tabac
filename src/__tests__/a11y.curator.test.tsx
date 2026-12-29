// Automated a11y smoke tests using axe-core. Runs the WCAG 2.1 A/AA
// ruleset on the rendered DOM of sixteen surfaces (the cases below — the
// lists, the Statistics page, the three fiches and the five forms; not the
// catalogue, the tasting or the modals) and fails on ANY
// violation of the enabled rules, whatever its impact.
//
// Goal: catch regressions of the kind we hand-fixed
// (missing labels, removed focus rings, div onClick patterns, missing
// ARIA on modals). The static audit was done once; this keeps the
// guarantee live in CI.

import { describe, it, expect, vi } from "vitest";
import { axe, toHaveNoViolations } from "jest-axe";
import { renderWithCtx } from "./viewTestUtils";
import { CuratorHomeViewV2 } from "../views/curator/HomeViewV2";
import { CuratorInventoryListView } from "../views/curator/InventoryListView";
import { CuratorPipesListView } from "../views/curator/PipesListView";
import { CuratorAccListView } from "../views/curator/AccListView";
import { CuratorJournalView } from "../views/curator/JournalView";
import { CuratorTermsGate } from "../views/curator/TermsGate";
import { CuratorStatsView } from "../views/curator/StatsView";
import { CuratorInventoryDetailView } from "../views/curator/InventoryDetailView";
import { CuratorPipesDetailView } from "../views/curator/PipesDetailView";
import { CuratorAccessoryDetailView } from "../views/curator/AccessoryDetailView";
import { CuratorTobaccoFormView } from "../views/curator/TobaccoFormView";
import { CuratorPipeFormView } from "../views/curator/PipeFormView";
import { CuratorAccessoryFormView } from "../views/curator/AccessoryFormView";
import { CuratorSessionFormView } from "../views/curator/SessionFormView";
import { CuratorWishFormView } from "../views/curator/WishFormView";
import { BT, BP, BA, BJ, BW } from "../constants";
import { computeStats } from "../utils";
import { computeChartStats, computeTopTobaccos, computeTopPipes } from "../utils/stats";

expect.extend(toHaveNoViolations);

// axe options:
//  - WCAG 2.1 A/AA only (we don't target AAA)
//  - Disable rules that don't make sense in jsdom or that apply at the
//    document level (page-has-heading-one fires per fragment).
const axeOpts = {
  runOnly: {
    type: "tag" as const,
    values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
  },
  rules: {
    // jsdom can't compute layered backgrounds reliably; we hand-audited
    // contrast for the palette in theme-curator.ts.
    "color-contrast": { enabled: false },
    // Fragment renders don't include a <main> landmark by design.
    "region": { enabled: false },
    // Single-h1-per-page is enforced at document level, not per view.
    "page-has-heading-one": { enabled: false },
    // The terms gate intentionally lives outside landmarks.
    "landmark-one-main": { enabled: false },
  },
};

// ── EVERY VIEW WAS AUDITED WITH AN EMPTY CELLAR ────────────────────────────
//
// All six cases passed `[]` for every collection, so each list rendered its
// EMPTY STATE and axe examined a sentence and a button. Not one card, chip,
// status badge, star row, photo column, rating control or filter dropdown —
// i.e. none of the controls a11y defects actually live in — had ever been
// looked at. The suite's own header says it exists to catch "missing labels,
// div onClick patterns, missing ARIA", and an empty list contains none of
// those to get wrong.
//
// It is the same finding the browser checks hit twice: a green run over an
// empty state is the most reassuring way to miss a screen. The seed is a
// GATE, not decoration.
//
// The fixture below deliberately exercises the branches that carry ARIA: a
// lot in each status (so every maturity/status badge renders), a no-rebuy
// tobacco (the third badge), a retired accessory and a finished pipe (the
// whole-card variants), a rated session with aromas, and a wishlist row.
const A11Y_TOB = {
  id: 1, uid: "u-t1", brand: "Brackwater", name: "Duskfall",
  category: "Virginia", cut: "Flake", blend: "Virginia, Perique",
  force: 3, roomNote: 2, taste: 4, rating: 4, rebuy: true,
  agingMax: "10", tags: ["voyage"], tastingNotes: "", description: "",
  lots: [
    { id: 101, uid: "u-l1", status: "cellar", originalStatus: "cellar",
      weightG: "50", weightInitial: "50", datePurchased: "2020-02-01",
      boxNumber: "1", price: "12", seller: "", disposed: false },
    { id: 102, uid: "u-l2", status: "jar", originalStatus: "jar",
      weightG: "20", weightInitial: "50", datePurchased: "2024-01-01",
      dateOpened: "2024-06-01", boxNumber: "2", price: "12", seller: "", disposed: false },
    { id: 103, uid: "u-l3", status: "finished", originalStatus: "cellar",
      weightG: "0", weightInitial: "50", datePurchased: "2019-01-01",
      dateOpened: "2019-06-01", dateFinished: "2021-01-01",
      boxNumber: "3", price: "12", seller: "", disposed: false },
  ],
};
const A11Y_TOB2 = {
  id: 2, uid: "u-t2", brand: "Vondel", name: "Kade 12",
  category: "Anglais", cut: "Ribbon", blend: "Latakia, Virginia",
  force: 4, roomNote: 4, taste: 3, rating: 2, rebuy: false, // the ✕ badge
  agingMax: "", tags: [], tastingNotes: "", description: "",
  lots: [{ id: 201, uid: "u-l4", status: "jar", originalStatus: "jar",
    weightG: "5", weightInitial: "50", datePurchased: "2025-01-01",
    dateOpened: "2025-02-01", boxNumber: "", price: "9", seller: "", disposed: false }],
};
const A11Y_PIPES = [
  { id: 1, uid: "u-p1", brand: "Halvorsen", name: "Early Tide", shape: "Billiard",
    courbure: "Droite", bowlMaterial: "Bruyère", stemMaterial: "Ébonite",
    finish: "Lisse", rating: 5, status: "active", maintenance: [], photos: [], tags: [] },
  { id: 2, uid: "u-p2", brand: "Østergaard", name: "Rivière", shape: "Bulldog",
    courbure: "Courbée", bowlMaterial: "Bruyère", stemMaterial: "Cumberland",
    finish: "Sablée", rating: 3, status: "finished", maintenance: [], photos: [], tags: [] },
];
const A11Y_ACC = [
  { id: 1, uid: "u-a1", brand: "Corvane", name: "Tempête", type: "Briquet",
    fuel: "Gaz", rating: 4, status: "active", notes: "", tags: [] },
  { id: 2, uid: "u-a2", brand: "Marlow", name: "Sac", type: "Blague à tabac",
    rating: 2, status: "retired", notes: "", tags: [] },
];
const A11Y_SESSIONS = [
  { id: 1, uid: "u-s1", date: "2026-05-10", time: "18:30", tobaccoId: 1, pipeId: 1,
    lotId: "102", duration: "45", rating: 5, notes: "calme", weightG: "2.5",
    aromas: ["vanilla", "leather"] },
  { id: 2, uid: "u-s2", date: "2026-05-02", tobaccoId: 2, pipeId: 2,
    lotId: "", duration: "30", rating: 3, notes: "", weightG: "2" },
];
const A11Y_WISH = [
  { id: 1, uid: "u-w1", brand: "Aldwych", name: "Coin de rue",
    category: "Balkan", cut: "Plug", priority: "medium", notes: "" },
];
const A11Y_DATA = {
  tobaccos: [A11Y_TOB, A11Y_TOB2],
  pipes: A11Y_PIPES,
  accessories: A11Y_ACC,
  sessions: A11Y_SESSIONS,
  wishlist: A11Y_WISH,
  nxT: 3, nxP: 3, nxA: 3, nxJ: 3, nxW: 2,
};

describe("a11y smoke — Curator views", () => {
  it("HomeView has no serious/critical a11y violations", async () => {
    const { container } = renderWithCtx(<CuratorHomeViewV2 />, {
      view: "home",
      stats: { activeRefs: 2, pipesActive: 1, avg: "4.0" },
      chartData: {},
      data: A11Y_DATA,
    });
    const results = await axe(container, axeOpts);
    expect(results).toHaveNoViolations();
  });

  it("InventoryListView has no serious/critical a11y violations", async () => {
    const { container } = renderWithCtx(<CuratorInventoryListView />, {
      view: "inv",
      data: A11Y_DATA,
      filtered: A11Y_DATA.tobaccos,
      statusFilter: "all",
      tobGrouped: false,
    });
    const results = await axe(container, axeOpts);
    expect(results).toHaveNoViolations();
  });

  it("the WISHLIST mode of the inventory list is clean too", async () => {
    // A different card component (`WishCard`) on the same view — reachable
    // only through `statusFilter`, so the tobacco case above never renders it.
    const { container } = renderWithCtx(<CuratorInventoryListView />, {
      view: "inv",
      data: A11Y_DATA,
      filtered: [],
      statusFilter: "wish",
      wishGrouped: false,
    });
    const results = await axe(container, axeOpts);
    expect(results).toHaveNoViolations();
  });

  it("PipesListView has no serious/critical a11y violations", async () => {
    const { container } = renderWithCtx(<CuratorPipesListView />, {
      view: "pipes",
      data: A11Y_DATA,
      filteredPipes: A11Y_PIPES,
      stats: { pipeVal: 0 },
      pipesGrouped: false,
    });
    const results = await axe(container, axeOpts);
    expect(results).toHaveNoViolations();
  });

  it("AccListView has no serious/critical a11y violations", async () => {
    const { container } = renderWithCtx(<CuratorAccListView />, {
      view: "acc",
      data: A11Y_DATA,
      accsGrouped: false,
    });
    const results = await axe(container, axeOpts);
    expect(results).toHaveNoViolations();
  });

  it("JournalView has no serious/critical a11y violations", async () => {
    const { container } = renderWithCtx(<CuratorJournalView />, {
      view: "journal",
      data: A11Y_DATA,
      sessGrouped: false,
    });
    const results = await axe(container, axeOpts);
    expect(results).toHaveNoViolations();
  });

  it("StatsView is clean with every chart family on screen", async () => {
    // The page with the most hand-built controls in the app — every bar of
    // every chart is a button with a composed aria-label — and it was in no
    // case of this file until 29 Dec 2026.
    //
    // The seed is the gate here too, and on this page it is dated: the
    // monthly charts cover the last twelve months and the yearly one the last
    // ten years, so sessions with a fixed date would empty those cards one day
    // and leave this case green over less and less. They are stamped in the
    // CURRENT month, and placed (a commune and a country) so the two location
    // cards render. The ageing curve needs three rated sessions on dated lots
    // spread over two age bands, or it shows a sentence instead of a chart: the
    // lots are re-dated 6, 30 and 60 months back, mid-band each. `chartData`
    // and `stats` come from the same pure functions App.tsx calls, never from
    // a hand-written literal that could drift.
    const now = new Date();
    const monthsAgo = (m: number) => {
      const d = new Date(now.getFullYear(), now.getMonth() - m, 1);
      return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-01";
    };
    const lotAgeMonths: Record<number, number> = { 101: 60, 102: 6, 201: 30 };
    const tobaccos = A11Y_DATA.tobaccos.map((tb) => ({
      ...tb,
      lots: tb.lots.map((l) => (lotAgeMonths[l.id] ? { ...l, datePurchased: monthsAgo(lotAgeMonths[l.id]!) } : l)),
    }));
    const sessions = [
      { ...A11Y_SESSIONS[0]!, lotId: "102" },
      { ...A11Y_SESSIONS[1]!, lotId: "201" },
      { ...A11Y_SESSIONS[0]!, id: 3, uid: "u-s3", lotId: "101", rating: 4 },
    ].map((s, i) => ({
      ...s, date: monthsAgo(0),
      locationName: i === 1 ? "Salon" : "Terrasse",
      locationCity: i === 1 ? "Oberwil" : "Vauxmont",
      locationCountry: i === 1 ? "Suisse" : "France",
    }));
    const data = { ...A11Y_DATA, tobaccos, sessions };
    const chartData = computeChartStats(
      data.tobaccos, data.pipes, sessions,
      computeTopTobaccos(data.tobaccos, sessions), computeTopPipes(data.pipes, sessions), now,
    );
    const { container } = renderWithCtx(<CuratorStatsView />, {
      view: "stats", data, chartData, stats: computeStats(data),
    });

    // Non-vacuity, one probe per chart family: horizontal bars, the paired
    // yearly bars, the activity heatmap, and bars that are real controls.
    expect(container.querySelectorAll("svg").length, "charts on screen").toBeGreaterThanOrEqual(10);
    expect(container.querySelectorAll("svg g[data-vbar-slot]"), "the yearly card").toHaveLength(10);
    // Counted by ROLE alone, on purpose: whether each one has a name is axe's
    // question below, and a probe that strips the names must fail THERE.
    expect(container.querySelectorAll('[role="button"]').length, "bars that open a filtered list").toBeGreaterThanOrEqual(10);
    expect(container.textContent || "").toMatch(/Vauxmont/);
    expect(container.textContent || "", "the ageing curve, not its empty sentence").not.toMatch(/stat_aging_empty/);
    // Every card title is a heading (they were spans until 29 Dec 2026, which
    // axe does not flag: a page with one `<h1>` and no `<h2>` breaks no rule).
    const headings = Array.from(container.querySelectorAll("h2")).map((h) => h.textContent || "");
    for (const key of ["stat_chart_cat", "stat_chart_brands", "stat_chart_ratings", "stat_aging_title",
      "aroma_profile_title", "stat_chart_shapes", "stat_chart_bowl", "stat_chart_stem", "stat_avg_duration",
      "stat_taste_profile", "stat_calendar_heatmap", "stat_chart_commune", "stat_chart_country",
      "stat_chart_session_month", "stat_chart_month_weight", "stat_chart_year_both", "stat_chart_spending",
      "stat_cps_title", "stat_chart_top_tobaccos", "stat_chart_top_pipes"]) {
      expect(headings.some((h) => h.startsWith(key)), "an <h2> for " + key).toBe(true);
    }

    const results = await axe(container, axeOpts);
    expect(results).toHaveNoViolations();
  });

  // ── THE FICHES ────────────────────────────────────────────────────────────
  // Each on the richest row of the fixture, so the lot rows, the session
  // history, the maintenance list and the action bar are all on screen.
  //
  // The hero has two shapes and both are covered: WITH a photo it is a button
  // that opens the lightbox (the tobacco fiche below), WITHOUT one it is a
  // plain block (the pipe and the accessory). The second is the one that was
  // wrong: it carried an `aria-label` and no role.
  it("the tobacco fiche is clean", async () => {
    const tob = { ...A11Y_TOB, imageUrl: "local-photo-a11y" };
    const { container } = renderWithCtx(<CuratorInventoryDetailView />, {
      view: "inv", detail: tob, data: { ...A11Y_DATA, tobaccos: [tob, A11Y_TOB2] },
      imgLocal: { "local-photo-a11y": "data:image/png;base64,iVBORw0KGgo=" }, setLightbox: vi.fn(),
    });
    expect(container.textContent || "").toMatch(/Duskfall/);
    expect(container.querySelectorAll('button, [role="button"]').length, "controls on the fiche").toBeGreaterThanOrEqual(5);
    const results = await axe(container, axeOpts);
    expect(results).toHaveNoViolations();
  });

  it("the pipe fiche is clean", async () => {
    const pipe = {
      ...A11Y_PIPES[0]!, chamberDiameter: "20", chamberDepth: "38", length: "140", weight: "45",
      notes: "culottage en cours", price: "120", datePurchased: "2024-03-01",
      maintenance: [{ id: 1, date: "2026-04-01", type: "cleaning", notes: "alcool" }],
    };
    const data = { ...A11Y_DATA, pipes: [pipe, A11Y_PIPES[1]!] };
    const { container } = renderWithCtx(<CuratorPipesDetailView />, {
      view: "pipes", pipeDet: pipe, data,
    });
    expect(container.textContent || "").toMatch(/Early Tide/);
    expect(container.querySelectorAll('button, [role="button"]').length, "controls on the fiche").toBeGreaterThanOrEqual(5);
    const results = await axe(container, axeOpts);
    expect(results).toHaveNoViolations();
  });

  it("the accessory fiche is clean", async () => {
    const acc = { ...A11Y_ACC[0]!, notes: "pierre à changer", price: "35", datePurchased: "2025-01-10" };
    const { container } = renderWithCtx(<CuratorAccessoryDetailView />, {
      view: "acc", accDet: acc, data: { ...A11Y_DATA, accessories: [acc, A11Y_ACC[1]!] },
    });
    expect(container.textContent || "").toMatch(/Tempête/);
    expect(container.querySelectorAll('button, [role="button"]').length, "controls on the fiche").toBeGreaterThanOrEqual(3);
    const results = await axe(container, axeOpts);
    expect(results).toHaveNoViolations();
  });

  // ── THE FORMS ─────────────────────────────────────────────────────────────
  // In EDIT mode and filled, which is where the most fields are on screen —
  // a blank add form hides everything that depends on a value. The count of
  // form controls is the non-vacuity gate: a form that rendered its header
  // alone would pass axe with nothing in it.
  const controls = (c: HTMLElement) => c.querySelectorAll("input, select, textarea").length;

  it("the tobacco form is clean", async () => {
    const { container } = renderWithCtx(<CuratorTobaccoFormView />, {
      view: "editT", form: { ...BT, ...A11Y_TOB }, setForm: vi.fn(), data: A11Y_DATA,
    });
    expect(controls(container), "fields on the form").toBeGreaterThanOrEqual(6);
    const results = await axe(container, axeOpts);
    expect(results).toHaveNoViolations();
  });

  it("the pipe form is clean", async () => {
    const { container } = renderWithCtx(<CuratorPipeFormView />, {
      view: "editP", pipeForm: { ...BP, ...A11Y_PIPES[0]! }, setPipeForm: vi.fn(), data: A11Y_DATA,
    });
    expect(controls(container), "fields on the form").toBeGreaterThanOrEqual(6);
    const results = await axe(container, axeOpts);
    expect(results).toHaveNoViolations();
  });

  it("the accessory form is clean", async () => {
    const { container } = renderWithCtx(<CuratorAccessoryFormView />, {
      view: "editA", accForm: { ...BA, ...A11Y_ACC[0]! }, setAccForm: vi.fn(), data: A11Y_DATA,
    });
    expect(controls(container), "fields on the form").toBeGreaterThanOrEqual(4);
    const results = await axe(container, axeOpts);
    expect(results).toHaveNoViolations();
  });

  it("the session form is clean", async () => {
    const { container } = renderWithCtx(<CuratorSessionFormView />, {
      view: "editJ", sessForm: { ...BJ, ...A11Y_SESSIONS[0]! }, setSessForm: vi.fn(), data: A11Y_DATA, BJ,
      pipeIsActive: (p: any) => !!p && p.status !== "finished",
    });
    expect(controls(container), "fields on the form").toBeGreaterThanOrEqual(6);
    const results = await axe(container, axeOpts);
    expect(results).toHaveNoViolations();
  });

  it("the wishlist form is clean", async () => {
    const { container } = renderWithCtx(<CuratorWishFormView />, {
      showWishForm: true, editWishId: 1, wishForm: { ...BW, ...A11Y_WISH[0]! }, setWishForm: vi.fn(), data: A11Y_DATA,
    });
    expect(controls(container), "fields on the form").toBeGreaterThanOrEqual(4);
    const results = await axe(container, axeOpts);
    expect(results).toHaveNoViolations();
  });

  it("TermsGate has no serious/critical a11y violations", async () => {
    const { container } = renderWithCtx(<CuratorTermsGate />, {
      acceptTerms: () => {},
      saveLang: () => {},
    });
    const results = await axe(container, axeOpts);
    expect(results).toHaveNoViolations();
  });
});
