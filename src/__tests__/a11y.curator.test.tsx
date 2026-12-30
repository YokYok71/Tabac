// Automated a11y smoke tests using axe-core. Runs the WCAG 2.1 A/AA
// ruleset on the rendered DOM of fifty-five surfaces (the cases below — the
// lists, the Statistics page, the fiches, the forms, the reference base, the
// tasting, every modal, the help and document pages read from the real
// `public/*.html`, and every banner and toast) and fails on ANY
// violation of the enabled rules, whatever its impact.
//
// Goal: catch regressions of the kind we hand-fixed
// (missing labels, removed focus rings, div onClick patterns, missing
// ARIA on modals). The static audit was done once; this keeps the
// guarantee live in CI.

import { describe, it, expect, vi, afterEach } from "vitest";
import { act, fireEvent, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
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
import { loadCatalogueFixture } from "./catalogueFixture";

// The catalogue case needs a loaded reference base, and the app ships none:
// the committed synthetic excerpt, through the real parser (catalogueFixture.ts).
// Hoisted, so it applies to the whole file — the forms' catalogue offer reads
// the same store and simply finds a base where it found none.
vi.mock("../utils/catalogueStore.ts", () => ({
  catalogueLoad: () => Promise.resolve(loadCatalogueFixture()),
}));

// The startup notice is fetched from the network by its hook; the modal is the
// subject here, so the hook hands it one notice and nothing leaves the test.
vi.mock("../hooks/useStartupNotice.ts", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useStartupNotice: () => ({
    notice: { id: "a11y", tone: "info", title: "Maintenance", body: "Le service sera interrompu ce soir." },
    dismiss: () => {},
  }),
}));

import { CuratorCatalogView } from "../views/curator/CatalogView";
import { CuratorSearchModal } from "../views/curator/SearchModal";
import { CuratorShoppingModal } from "../views/curator/ShoppingModal";
import { CuratorContactModal } from "../views/curator/ContactModal";
import { CuratorEncryptionPromptModal } from "../views/curator/EncryptionPromptModal";
import { CuratorWelcomeModal } from "../views/curator/WelcomeModal";
import { CuratorStartupNoticeModal } from "../views/curator/StartupNoticeModal";
import { CuratorLightboxOverlay } from "../views/curator/LightboxOverlay";
import { CuratorHelpView } from "../views/curator/HelpView";
import { CuratorOverlays } from "../views/curator/Overlays";
import { CuratorTastingBanner } from "../views/curator/TastingBanner";
import { CuratorDocPageView } from "../views/curator/DocPageView";
import { CuratorTastingView } from "../views/curator/TastingView";
import { CuratorLotFormModal } from "../views/curator/LotFormModal";
import { CuratorMaintFormModal } from "../views/curator/MaintFormModal";
import { CuratorSettingsModal } from "../views/curator/SettingsModal";
import { CuratorTrashModal } from "../views/curator/TrashModal";
import { CuratorCompareModal } from "../views/curator/CompareModal";
import { _resetTobaccoDbForTests, loadTobaccoDb } from "../utils/tobaccoDb";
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

  // ── THE REFERENCE BASE, THE TASTING, THE MODALS ───────────────────────────
  const renderCatalogue = async () => {
    _resetTobaccoDbForTests();
    await loadTobaccoDb();
    const r = renderWithCtx(<CuratorCatalogView />, {
      view: "catalog", data: A11Y_DATA, BT, BW, addTobacco: vi.fn(), addWish: vi.fn(),
    });
    // The base loads asynchronously: wait for the count line, or axe would
    // examine the loading shell.
    await waitFor(() => expect(r.container.textContent || "").toMatch(/\d+\/\d+\s+catalog_results/));
    return r.container;
  };
  const roleButtons = (c: HTMLElement) => Array.from(c.querySelectorAll('[role="button"]')) as HTMLElement[];

  // A dialog must be NAMED, and axe does not check it here: its
  // `aria-dialog-name` rule is tagged best-practice, outside the WCAG tags
  // this file runs (probed: a dialog stripped of its name left every case
  // green). So each dialog case asserts it by hand.
  const expectNamedDialog = (c: HTMLElement) => {
    const d = c.querySelector('[role="dialog"]');
    expect(d, "the dialog").toBeTruthy();
    const by = d!.getAttribute("aria-labelledby");
    const name = d!.getAttribute("aria-label") || (by ? (c.ownerDocument.getElementById(by)?.textContent || "") : "");
    expect(name.trim(), "the dialog's accessible name").not.toBe("");
  };

  it("the reference base is clean — the list of brands and its filters", async () => {
    const container = await renderCatalogue();
    expect(roleButtons(container).length, "brand groups and filter chips").toBeGreaterThanOrEqual(10);
    expect(await axe(container, axeOpts)).toHaveNoViolations();
  });

  it("the reference base is clean — a brand opened and a blend sheet on screen", async () => {
    // The list starts grouped and collapsed, so the first case never renders
    // a blend row, nor the sheet with its two « add » actions.
    const container = await renderCatalogue();
    fireEvent.change(container.querySelector('input[type="search"]')!, { target: { value: "Halvorsen Duskfall" } });
    let header: HTMLElement | undefined;
    await waitFor(() => {
      header = roleButtons(container).find((b) => /Halvorsen/.test(b.textContent || ""));
      expect(header).toBeTruthy();
    });
    fireEvent.click(header!);
    let row: HTMLElement | undefined;
    await waitFor(() => {
      row = roleButtons(container).find((b) => /^Duskfall/.test((b.textContent || "").trim()));
      expect(row).toBeTruthy();
    });
    fireEvent.click(row!);
    await waitFor(() => expect(container.textContent || "", "the sheet's two actions").toMatch(/catalog_add_wish_btn/));
    expectNamedDialog(container);
    expect(await axe(container, axeOpts)).toHaveNoViolations();
  });

  const tastingCtx = (stage: "setup" | "running") => ({
    view: "tasting", data: A11Y_DATA,
    tasting: {
      stage, tobaccoId: "1", pipeId: "1", lotId: "102", weightG: "2.5", notes: "", rating: 4,
      aromas: ["vanilla"], startTs: Date.now() - 600_000, pauseStartTs: null, pausedAccumMs: 0,
    },
    tastingSetupUpdate: vi.fn(), tastingIgnite: vi.fn(), tastingCancel: vi.fn(), tastingEnd: vi.fn(),
    tastingPauseToggle: vi.fn(), tastingUpdate: vi.fn(), tastingElapsedMs: () => 600_000,
    pipeIsActive: (p: any) => !!p && p.status !== "finished",
  });

  it("the tasting setup is clean with a tobacco, a pipe and a lot picked", async () => {
    const { container } = renderWithCtx(<CuratorTastingView />, tastingCtx("setup"));
    expect(container.querySelectorAll("select").length, "the three pickers").toBeGreaterThanOrEqual(3);
    expect(await axe(container, axeOpts)).toHaveNoViolations();
  });

  it("the running tasting is clean", async () => {
    const { container } = renderWithCtx(<CuratorTastingView />, tastingCtx("running"));
    expect(container.textContent || "", "the pause and stop captions").toMatch(/tasting_btn_pause[\s\S]*tasting_btn_stop/);
    // Its heading is the top bar's static title: the screen had none at all
    // (no axe rule fires on that), and the timer must never be one.
    const h1 = container.querySelectorAll("h1");
    expect(h1, "one page heading").toHaveLength(1);
    expect(h1[0]!.textContent).toBe("tasting_in_progress");
    expect(await axe(container, axeOpts)).toHaveNoViolations();
  });

  it("the lot form is clean, on a FINISHED lot (the form with the most fields)", async () => {
    const { container } = renderWithCtx(
      <CuratorLotFormModal open={true} data={{ tobacco: A11Y_TOB, lot: A11Y_TOB.lots[2], idx: 2 } as any}
        onClose={() => {}} onSave={() => {}} />,
      { data: A11Y_DATA },
    );
    expectNamedDialog(container);
    expect(container.querySelectorAll("input, select, textarea").length, "fields on the form").toBeGreaterThanOrEqual(6);
    expect(await axe(container, axeOpts)).toHaveNoViolations();
  });

  it("the maintenance form is clean on an existing entry", async () => {
    // Loose fixtures, like the other cases: the modal's props are the stored
    // types, which a test literal does not have to satisfy field by field.
    const pipe: any = { ...A11Y_PIPES[0]!, maintenance: [] };
    const entry: any = { id: 7, date: "2026-01-05", time: "09:15", kind: "full", tasks: ["ream"], notes: "n" };
    const { container } = renderWithCtx(
      <CuratorMaintFormModal open onClose={() => {}} onSave={() => {}} onDelete={() => {}} data={{ pipe, entry }} />,
      { data: A11Y_DATA },
    );
    expectNamedDialog(container);
    expect(container.querySelectorAll("input, select, textarea").length, "fields on the form").toBeGreaterThanOrEqual(3);
    expect(await axe(container, axeOpts)).toHaveNoViolations();
  });

  // Settings is four screens behind one dialog; each tab is its own case so a
  // violation names the tab it is on.
  for (const tab of ["data", "prefs", "app", "help"] as const) {
    it("the Settings « " + tab + " » tab is clean", async () => {
      const { container } = renderWithCtx(<CuratorSettingsModal />, {
        importModal: true, modalOpenTs: { current: 0 }, data: A11Y_DATA, dataRaw: A11Y_DATA,
        tkGet: () => null, settingsTab: tab, setSettingsTab: vi.fn(),
      });
      expectNamedDialog(container);
      expect(container.querySelectorAll('[role="button"], button, input, select').length, "controls on the tab").toBeGreaterThanOrEqual(5);
      expect(await axe(container, axeOpts)).toHaveNoViolations();
    });
  }

  const trashCtx = () => {
    const stamp = new Date(Date.now() - 86_400_000).toISOString();
    return {
      trashOpen: true, setTrashOpen: vi.fn(), restoreFromTrash: vi.fn(), restoreAllFromTrash: vi.fn(),
      restoreSelectionFromTrash: vi.fn(), permanentlyDelete: vi.fn(), emptyTrash: vi.fn(),
      // One trashed row of every kind, and a trashed LOT inside a live tobacco.
      dataRaw: {
        tobaccos: [{ ...A11Y_TOB2, deletedAt: stamp },
          { ...A11Y_TOB, lots: A11Y_TOB.lots.map((l, i) => (i === 0 ? { ...l, deletedAt: stamp } : l)) }],
        pipes: [{ ...A11Y_PIPES[1]!, deletedAt: stamp }],
        accessories: [{ ...A11Y_ACC[1]!, deletedAt: stamp }],
        wishlist: [{ ...A11Y_WISH[0]!, deletedAt: stamp }],
        sessions: [{ ...A11Y_SESSIONS[1]!, deletedAt: stamp }],
      },
    };
  };

  it("the trash is clean with one row of every kind", async () => {
    const { container } = renderWithCtx(<CuratorTrashModal />, trashCtx());
    expect(container.textContent || "").toMatch(/Kade 12[\s\S]*Rivière|Rivière[\s\S]*Kade 12/);
    expectNamedDialog(container);
    expect(await axe(container, axeOpts)).toHaveNoViolations();
  });

  it("the trash in SELECTION mode is clean (rows become checkboxes)", async () => {
    const { container } = renderWithCtx(<CuratorTrashModal />, trashCtx());
    const select = Array.from(container.querySelectorAll('[role="button"], button'))
      .find((b) => /trash_select_mode/.test(b.textContent || ""));
    expect(select, "the Select toggle").toBeTruthy();
    fireEvent.click(select!);
    expect(container.querySelectorAll('[role="checkbox"]').length, "one checkbox a row").toBeGreaterThanOrEqual(6);
    expect(await axe(container, axeOpts)).toHaveNoViolations();
  });

  it("the comparison is clean with two columns", async () => {
    _resetTobaccoDbForTests();
    const db = await loadTobaccoDb();
    const { container } = renderWithCtx(
      <CuratorCompareModal open={true} onClose={vi.fn()} db={db} data={A11Y_DATA}
        t={(k: string) => k} xl={(v: string) => v} weightUnit="g" currencySymbol="€" seedKey="cellar:1" />,
    );
    fireEvent.click(Array.from(container.querySelectorAll("[role='button']"))
      .find((b) => /cmp_add/.test(b.getAttribute("aria-label") || ""))!);
    fireEvent.change(container.querySelector("input")!, { target: { value: "kade" } });
    fireEvent.click(Array.from(container.querySelectorAll("[role='button']"))
      .find((b) => (b.textContent || "").indexOf("Kade 12") >= 0)!);
    expect(container.querySelectorAll("[data-compare-col]"), "two columns").toHaveLength(2);
    expectNamedDialog(container);
    expect(container.querySelectorAll("[data-compare-row]").length, "rows of the table").toBeGreaterThanOrEqual(5);
    expect(await axe(container, axeOpts)).toHaveNoViolations();
  });

  // ── THE REMAINING MODALS ──────────────────────────────────────────────────
  const nextFrame = () => act(async () => { await new Promise((r) => requestAnimationFrame(() => r(null))); });

  it("the search is clean with results in several groups", async () => {
    const { container } = renderWithCtx(<CuratorSearchModal />, {
      searchOpen: true, setSearchOpen: vi.fn(), data: A11Y_DATA,
    });
    // "al" hits a pipe (Halvorsen), a wish (Aldwych), an accessory (Marlow)
    // and a session note (calme): four kinds of row on screen.
    fireEvent.change(container.querySelector("input")!, { target: { value: "al" } });
    await waitFor(() => expect(container.textContent || "").toMatch(/Halvorsen[\s\S]*Aldwych|Aldwych[\s\S]*Halvorsen/));
    expectNamedDialog(container);
    expect(await axe(container, axeOpts)).toHaveNoViolations();
  });

  it("the shopping list is clean with a restock row and a wish", async () => {
    const { container } = renderWithCtx(<CuratorShoppingModal />, {
      shoppingOpen: true, setShoppingOpen: vi.fn(), data: A11Y_DATA, watchLowWeight: "100", imgLocal: {},
      crossOpenDetail: vi.fn(), setStatusFilter: vi.fn(),
    });
    expect(container.textContent || "").toMatch(/Duskfall[\s\S]*Coin de rue/);
    expectNamedDialog(container);
    expect(await axe(container, axeOpts)).toHaveNoViolations();
  });

  it("the contact form is clean", async () => {
    const { container } = renderWithCtx(
      <CuratorContactModal open onClose={vi.fn()} fetchImpl={vi.fn() as unknown as typeof fetch} />,
      { setContactFormOpen: vi.fn() },
    );
    expect(container.querySelectorAll("input, textarea").length, "fields on the form").toBeGreaterThanOrEqual(2);
    expectNamedDialog(container);
    expect(await axe(container, axeOpts)).toHaveNoViolations();
  });

  for (const mode of ["setup", "unlock"] as const) {
    it("the passphrase prompt is clean in « " + mode + " » mode", async () => {
      const { container } = renderWithCtx(<CuratorEncryptionPromptModal />, {
        encryptionPrompt: { mode }, resolveEncryptionPrompt: vi.fn(),
      });
      expect(container.querySelectorAll('input[type="password"]').length, "passphrase fields")
        .toBe(mode === "setup" ? 2 : 1);
      expectNamedDialog(container);
      expect(await axe(container, axeOpts)).toHaveNoViolations();
    });
  }

  it("the welcome dialog is clean", async () => {
    localStorage.removeItem("cave-curator-welcomed");
    const { container } = renderWithCtx(<CuratorWelcomeModal />, {});
    await nextFrame();
    expectNamedDialog(container);
    expect(await axe(container, axeOpts)).toHaveNoViolations();
  });

  it("the startup notice is clean", async () => {
    localStorage.setItem("cave-curator-welcomed", "1");
    const { container } = renderWithCtx(<CuratorStartupNoticeModal />, {});
    await nextFrame();
    expect(container.textContent || "").toMatch(/Maintenance[\s\S]*interrompu/);
    expectNamedDialog(container);
    expect(await axe(container, axeOpts)).toHaveNoViolations();
  });

  it("the photo lightbox is clean", async () => {
    const { container } = renderWithCtx(<CuratorLightboxOverlay />, {
      lightbox: "local-photo-a11y", setLightbox: vi.fn(),
      imgLocal: { "local-photo-a11y": "data:image/png;base64,iVBORw0KGgo=" },
    });
    await nextFrame();
    expect(container.querySelector("img"), "the photo").toBeTruthy();
    expectNamedDialog(container);
    expect(await axe(container, axeOpts)).toHaveNoViolations();
  });

  // ── THE HELP AND THE DOCUMENT PAGES ───────────────────────────────────────
  // These views inject the REAL `public/*.html` — written by hand, six
  // languages — into the app, so the file on disk is what is examined: a
  // table without headers or an image without a text alternative in the help
  // is a defect of the app, and no fixture would show it. `fetch` is replaced
  // by a read of that file; nothing leaves the test.
  const realFetch = globalThis.fetch;
  afterEach(() => { (globalThis as any).fetch = realFetch; });
  const servePublic = () => {
    (globalThis as any).fetch = (url: string) => Promise.resolve({
      ok: true,
      text: () => Promise.resolve(readFileSync(resolve(__dirname, "../../public", String(url).replace(/^\.\//, "")), "utf8")),
    });
  };

  it("the help is clean with its eighteen sections open", async () => {
    servePublic();
    const { container } = renderWithCtx(<CuratorHelpView />, {
      view: "help", collapsedHelpSections: {}, toggleHelpSection: vi.fn(), setAllHelpSectionsCollapsed: vi.fn(),
    });
    await waitFor(() => expect(container.querySelectorAll("[aria-expanded]").length).toBeGreaterThanOrEqual(18));
    expect(container.querySelectorAll('[aria-expanded="true"]').length, "sections open").toBeGreaterThanOrEqual(18);
    expect((container.textContent || "").length, "the help's own text").toBeGreaterThan(20000);
    expect(await axe(container, axeOpts)).toHaveNoViolations();
  }, 60000);

  for (const page of ["changelog", "privacy", "licenses"] as const) {
    it("the « " + page + " » page is clean", async () => {
      servePublic();
      const { container } = renderWithCtx(<CuratorDocPageView />, { view: page });
      await waitFor(() => expect((container.textContent || "").length).toBeGreaterThan(1500));
      expect(await axe(container, axeOpts)).toHaveNoViolations();
    }, 60000);
  }

  // ── THE BANNERS AND THE TOASTS ────────────────────────────────────────────
  // Rendered through `CuratorOverlays`, the one mount the app uses, so the
  // ordering rules that hide a banner behind a more urgent one apply here as
  // they do on screen: each row asserts ITS banner is the one that came out.
  const overlayBase = { view: "inv", modalOpenTs: { current: 0 }, tkGet: () => null, tasting: null };
  const overlayCases: Array<[string, Record<string, unknown>, RegExp]> = [
    ["the save failure banner", { saveError: "Échec de sauvegarde" }, /Échec de sauvegarde/],
    ["the storage warning banner", { saveWarn: "Stockage à 85 %" }, /Stockage à 85 %/],
    ["the photo error banner", { photoErr: "Image trop lourde" }, /Image trop lourde/],
    ["the newer cloud backup banner", { cloudNewerBackup: { id: "f1", name: "t-cellar-x.json", ts: Date.now(), counts: null } }, /cloud_newer/],
    ["the backup reminder banner", { exportReminder: true }, /export_reminder|reminder/],
    ["the update pill", { newerBuild: { version: "1.2", build: "999" } }, /999|upd_/],
    ["the undo toast", { undoToast: { kind: "tobacco", label: "Brackwater — Duskfall", ts: Date.now(), restoreFn: vi.fn() }, setUndoToast: vi.fn(), setUndoHeld: vi.fn() }, /Brackwater — Duskfall/],
    ["the import recap toast", { importRecap: { msg: "3 tabacs ajoutés", view: "inv" }, setImportRecap: vi.fn() }, /3 tabacs ajoutés/],
    ["the just-updated toast", { justUpdated: true }, /Build \d+/],
    ["the Drive reconnection banner", { autoSaveDrive: true, pendingSync: true, gdriveStatus: "", gdriveReconnect: vi.fn() }, /drive|Drive/],
  ];
  for (const [name, ctxExtra, marker] of overlayCases) {
    it(name + " is clean", async () => {
      localStorage.setItem("gdrive-fid", "file-1");
      sessionStorage.clear();
      const { container } = renderWithCtx(<CuratorOverlays />, { ...overlayBase, ...ctxExtra });
      await nextFrame();
      expect(container.textContent || "", "the banner is on screen").toMatch(marker);
      expect(await axe(container, axeOpts)).toHaveNoViolations();
      localStorage.removeItem("gdrive-fid");
    });
  }

  it("the update countdown dialog is clean", async () => {
    const { container } = renderWithCtx(<CuratorOverlays />, {
      ...overlayBase, autoUpdateCountdown: 10, newerBuild: { version: "1.2", build: "999" },
      cancelAutoUpdate: vi.fn(), dismissCountdown: vi.fn(), doUpdate: vi.fn(),
    });
    await nextFrame();
    expect(container.querySelectorAll('button, [role="button"]').length, "the two choices").toBeGreaterThanOrEqual(2);
    expectNamedDialog(container);
    expect(await axe(container, axeOpts)).toHaveNoViolations();
  });

  it("the detected-language toast is clean", async () => {
    // Its display is driven by a 1.2 s poll: fake timers bring it up, real
    // ones come back before axe (which waits on real time).
    vi.useFakeTimers();
    let container: HTMLElement;
    try {
      localStorage.setItem("cave-lang-auto", "de");
      localStorage.setItem("cave-curator-welcomed", "1");
      container = renderWithCtx(<CuratorOverlays />, overlayBase).container;
      act(() => { vi.advanceTimersByTime(1300); });
    } finally {
      vi.useRealTimers();
    }
    expect(container.textContent || "", "the toast is on screen").toContain("lang_auto_detected");
    expect(await axe(container, axeOpts)).toHaveNoViolations();
  });

  for (const overtime of [false, true]) {
    it("the tasting banner is clean" + (overtime ? " when it asks whether to go on" : ""), async () => {
      const { container } = renderWithCtx(<CuratorTastingBanner />, {
        view: "home",
        tasting: { stage: "running", startTs: Date.now() - 60000, pauseStartTs: null, pausedAccumMs: 0, tobaccoId: "1", pipeId: "1" },
        tastingElapsedMs: () => 60000, tastingOvertimePrompt: () => overtime, tastingOvertimeRemainingMs: () => 120000,
        tastingResume: vi.fn(), tastingPostponeOvertime: vi.fn(), tastingEnd: vi.fn(),
      });
      expect(container.querySelectorAll('button, [role="button"]').length, "its buttons").toBeGreaterThanOrEqual(overtime ? 2 : 1);
      expect(await axe(container, axeOpts)).toHaveNoViolations();
    });
  }

  it("TermsGate has no serious/critical a11y violations", async () => {
    const { container } = renderWithCtx(<CuratorTermsGate />, {
      acceptTerms: () => {},
      saveLang: () => {},
    });
    const results = await axe(container, axeOpts);
    expect(results).toHaveNoViolations();
  });
});
