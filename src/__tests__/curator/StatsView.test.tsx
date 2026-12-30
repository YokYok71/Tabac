// Smoke tests for src/views/curator/StatsView.tsx.

import { describe, it, expect, vi } from "vitest";
import { fireEvent } from "@testing-library/react";
import { renderWithCtx } from "../viewTestUtils";
import { CuratorStatsView } from "../../views/curator/StatsView";

describe("StatsView — visibility", () => {
  it("returns null when view !== 'stats'", () => {
    const { container } = renderWithCtx(<CuratorStatsView />, {
      view: "home",
    });
    expect(container.firstChild).toBeNull();
  });

  it("renders the empty state when no chart data", () => {
    const { container } = renderWithCtx(<CuratorStatsView />, {
      view: "stats",
      chartData: {},
      data: { tobaccos: [], pipes: [], accessories: [], sessions: [], wishlist: [] },
    });
    expect(container.firstChild).toBeTruthy();
    expect(container.textContent).toMatch(/no_data_chart|No data|Pas encore/);
  });

  it("renders chart sections when data is available", () => {
    const { container } = renderWithCtx(<CuratorStatsView />, {
      view: "stats",
      chartData: {
        catW: [["Anglais", 200], ["Burley", 100]],
        brandW: [["Brackwater", 200]],
        ratings: [0, 1, 2, 3, 4],
        pShapes: [["Billiard", 1]],
        pBowl: [["Bruyère", 1]],
        pStem: [["Ébonite", 1]],
        monthlyDur: [],
        monthlyWeight: [],
        yearlyDur: [],
        yearlyWeight: [],
        topTobaccos: [],
        topPipes: [],
      },
      data: { tobaccos: [], pipes: [], accessories: [], sessions: [], wishlist: [] },
    });
    // Chart components render SVGs; we just confirm at least one svg is present.
    const svgs = container.querySelectorAll("svg");
    expect(svgs.length).toBeGreaterThan(0);
  });
});

// ── accounting OFF banner ──────────────────────────────────────
// Replaces a more complex earlier banner (which counted accountingOff
// sessions). With the simpler approach (weightG=0 in off-mode), there's
// nothing to "count" — the banner is purely contextual: shown when the
// global toggle is currently OFF, hidden otherwise.

describe("StatsView — accounting-off banner", () => {
  const baseCtx = {
    view: "stats",
    chartData: { catW: [["Anglais", 200]], brandW: [["Brackwater", 200]],
      ratings: [], pShapes: [], pBowl: [], pStem: [],
      monthlyDur: [], monthlyWeight: [], yearlyDur: [], yearlyWeight: [],
      topTobaccos: [], topPipes: [] },
    data: { tobaccos: [], pipes: [], accessories: [], sessions: [], wishlist: [] },
  };

  it("renders the banner when accountingEnabled is false", () => {
    const { container } = renderWithCtx(<CuratorStatsView />, {
      ...baseCtx,
      accountingEnabled: false,
    });
    expect(container.textContent || "").toMatch(/comptabilit[^]{0,80}d[ée]sactiv|accounting is currently off|stats_accounting_off_notice/i);
  });

  it("does NOT render the banner when accountingEnabled is true", () => {
    const { container } = renderWithCtx(<CuratorStatsView />, {
      ...baseCtx,
      accountingEnabled: true,
    });
    expect(container.textContent || "").not.toMatch(/comptabilit[^]{0,80}d[ée]sactiv|accounting is currently off|stats_accounting_off_notice/i);
  });

  it("does NOT render the banner when accountingEnabled is undefined (default = true)", () => {
    const { container } = renderWithCtx(<CuratorStatsView />, { ...baseCtx });
    expect(container.textContent || "").not.toMatch(/comptabilit[^]{0,80}d[ée]sactiv|accounting is currently off|stats_accounting_off_notice/i);
  });
});

// ── Stats drills record their origin so system-back returns to
// Stats (was bare nav()+setDetail/setRatingFilter, which lost Stats on back —
// And, later, the ratings drill's filter was wiped by nav()'s
// ratingFilter reset). ─────────────────────────────────────────────────────
describe("StatsView — click-thru records the Stats origin", () => {
  const tob = { id: "9", brand: "Brackwater", name: "Duskfall", category: "Anglais", lots: [] };
  const pipe = { id: "4", brand: "Halvorsen", name: "Aran", shape: "Billiard", status: "active" };
  const baseCtx = {
    view: "stats",
    chartData: {
      // catW non-empty so StatsView's `empty` guard is false (it gates the
      // whole chart area on catW/brandW/pShapes all being empty).
      catW: [["Anglais", 100]], brandW: [],
      ratings: [1, 2, 3, 4, 5],
      pShapes: [], pBowl: [], pStem: [],
      monthlyDur: [], monthlyWeight: [], yearlyDur: [], yearlyWeight: [],
      topTobaccos: [{ id: "9", name: "Duskfall", weight: 50, sessions: 3 }],
      topPipes: [{ id: "4", name: "Aran", sessions: 2, duration: 60 }],
    },
    data: { tobaccos: [tob], pipes: [pipe], accessories: [], sessions: [], wishlist: [] },
  };

  // hBars/vBars render clickable <div>/<g> with the label text inside (SVG or
  // div, NOT a <button>). Find the INNERMOST element whose text matches and
  // click it — the click bubbles up to the row/bar onClick handler.
  function barByText(container: HTMLElement, re: RegExp) {
    const all = Array.from(container.querySelectorAll<HTMLElement>("*"))
      .filter((el) => re.test(el.textContent || ""));
    return all.find((el) =>
      !Array.from(el.querySelectorAll("*")).some((c) => re.test(c.textContent || "")));
  }

  it("the ratings histogram drills via navToInvByRating (not a bare nav)", () => {
    const navToInvByRating = vi.fn();
    const { container } = renderWithCtx(<CuratorStatsView />, { ...baseCtx, navToInvByRating });
    const bar = barByText(container, /★5/);
    expect(bar, "expected a ★5 rating bar").toBeTruthy();
    fireEvent.click(bar!);
    expect(navToInvByRating).toHaveBeenCalledWith(5);
  });

  it("the top-tobacco bar cross-opens the fiche (back returns to Stats)", () => {
    const crossOpenDetail = vi.fn();
    const { container } = renderWithCtx(<CuratorStatsView />, { ...baseCtx, crossOpenDetail });
    const bar = barByText(container, /Duskfall/);
    expect(bar, "expected a Duskfall bar").toBeTruthy();
    fireEvent.click(bar!);
    expect(crossOpenDetail).toHaveBeenCalledWith({ view: "inv", kind: "tobacco", obj: tob });
  });

  it("the top-pipe bar cross-opens the fiche (back returns to Stats)", () => {
    const crossOpenDetail = vi.fn();
    const { container } = renderWithCtx(<CuratorStatsView />, { ...baseCtx, crossOpenDetail });
    const bar = barByText(container, /Aran/);
    expect(bar, "expected an Aran bar").toBeTruthy();
    fireEvent.click(bar!);
    expect(crossOpenDetail).toHaveBeenCalledWith({ view: "pipes", kind: "pipe", obj: pipe });
  });
});

// ── every meaningful Stats tile is clickable and records the Stats
// origin (hero year-consumption, avg session duration, aroma-profile bars,
// taste profile). ───────────────────────────────────────────────────────────
describe("StatsView — tiles are clickable", () => {
  const thisYear = new Date().getFullYear();
  const baseCtx = {
    view: "stats",
    chartData: {
      catW: [["Anglais", 100]], brandW: [],
      ratings: [], pShapes: [], pBowl: [], pStem: [],
      monthlyDur: [], monthlyWeight: [[`${thisYear}-07`, 86]],
      yearlyDur: [], yearlyWeight: [], topTobaccos: [], topPipes: [],
      avgSessionDuration: 30, totalSessions: 10,
      tasteProfile: { count: 5, force: 3, roomNote: 2, taste: 4 },
    },
    data: {
      tobaccos: [{ id: "1", brand: "D", name: "N", category: "Anglais", lots: [] }],
      pipes: [], accessories: [], wishlist: [],
      // Dated 1 January of this year and weighed: the hero sums the SESSIONS
      // (not `monthlyWeight` any more), and that date is inside both the
      // year and the last twelve months whatever day the suite runs.
      sessions: [
        { id: 1, tobaccoId: "1", aromas: ["leather"], date: `${thisYear}-01-01`, weightG: "40" },
        { id: 2, tobaccoId: "1", aromas: ["leather"], date: `${thisYear}-01-01`, weightG: "40" },
        { id: 3, tobaccoId: "1", aromas: ["leather"], date: `${thisYear}-01-01`, weightG: "6" },
      ],
    },
  };

  const btnByText = (c: HTMLElement, re: RegExp) =>
    Array.from(c.querySelectorAll("button")).find((b) => re.test(b.textContent || ""));

  it("the year-consumption hero opens the journal filtered on that year", () => {
    const navToJournalFiltered = vi.fn();
    const { container } = renderWithCtx(<CuratorStatsView />, { ...baseCtx, navToJournalFiltered });
    const hero = btnByText(container, /lbl_consumption/);
    expect(hero, "expected the consumption hero").toBeTruthy();
    fireEvent.click(hero!);
    expect(navToJournalFiltered).toHaveBeenCalledWith(String(thisYear));
  });

  it("the hero shows the last twelve months BESIDE the year", () => {
    // 3 g and 4 g this year; 50 g two years ago, in neither box.
    const { container } = renderWithCtx(<CuratorStatsView />, {
      ...baseCtx,
      data: { ...baseCtx.data, sessions: [
        { id: 1, tobaccoId: "1", date: `${thisYear}-01-01`, weightG: "3" },
        { id: 2, tobaccoId: "1", date: `${thisYear}-01-01`, weightG: "4" },
        { id: 3, tobaccoId: "1", date: `${thisYear - 2}-06-01`, weightG: "50" },
      ] },
    });
    const half = container.querySelector('[data-testid="stats-trailing-year"]');
    expect(half, "expected the rolling half of the hero").toBeTruthy();
    expect(half!.textContent).toContain("lbl_last_12_months");
    expect(half!.textContent).toContain("7g");
    // …and the year half is its own button, with the year's figure.
    const hero = btnByText(container, /lbl_consumption/);
    expect(hero!.textContent).toContain("7g");
    expect(hero!.contains(half), "the rolling half is not inside the year's button").toBe(false);
  });

  it("both boxes read the same figure when every session is in this year", () => {
    // The user's report: 201 g beside 200 g over the same sessions. The year
    // was summed from pre-rounded month buckets, the rolling box from raw
    // weights; 0.7 + 1.4 + 1.4 is 3.4999999999999996 in binary.
    const { container } = renderWithCtx(<CuratorStatsView />, {
      ...baseCtx,
      // The stale path, left in the fixture on purpose: it must be ignored.
      chartData: { ...baseCtx.chartData, monthlyWeight: [[`${thisYear}-01`, 86]] },
      data: { ...baseCtx.data, sessions: [
        { id: 1, tobaccoId: "1", date: `${thisYear}-01-01`, weightG: "0.7" },
        { id: 2, tobaccoId: "1", date: `${thisYear}-01-01`, weightG: "1.4" },
        { id: 3, tobaccoId: "1", date: `${thisYear}-01-01`, weightG: "1.4" },
      ] },
    });
    const half = container.querySelector('[data-testid="stats-trailing-year"]')!;
    const hero = btnByText(container, /lbl_consumption/)!;
    expect(hero.textContent).toContain("4g");
    expect(half.textContent).toContain("4g");
  });

  it("the last-12-months half opens the journal on that same window", () => {
    const navToJournalFiltered = vi.fn();
    const { container } = renderWithCtx(<CuratorStatsView />, { ...baseCtx, navToJournalFiltered });
    const half = container.querySelector('[data-testid="stats-trailing-year"]') as HTMLElement;
    expect(half.tagName).toBe("BUTTON");
    fireEvent.click(half);
    expect(navToJournalFiltered).toHaveBeenCalledWith("last12");
  });

  it("the hero still shows in January, when the year holds nothing yet", () => {
    // Only the DATE is faked (10 January of this year), so the one session,
    // dated last November, is outside the year and inside the twelve months.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(thisYear, 0, 10, 12, 0, 0));
    try {
      const { container } = renderWithCtx(<CuratorStatsView />, {
        ...baseCtx,
        data: { ...baseCtx.data, sessions: [{ id: 1, tobaccoId: "1", date: `${thisYear - 1}-11-20`, weightG: "5" }] },
      });
      const half = container.querySelector('[data-testid="stats-trailing-year"]');
      expect(half, "a year at zero must not hide the last twelve months").toBeTruthy();
      expect(half!.textContent).toContain("5g");
      const year = container.querySelector('[data-testid="stats-year"]') as HTMLElement;
      expect(year.textContent).toBe("lbl_consumption " + thisYear + "0g");
    } finally {
      vi.useRealTimers();
    }
  });

  // Found by an independent review (30 Dec 2026), and due for every user on
  // 1 January: the journal drops a year filter that is not in its own list,
  // so the year box at « 0 g » opened EVERY session under a label saying
  // « the sessions of <year> ». With no session in the year it is not a button.
  it("the year half is NOT a button while the year holds no session", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(thisYear, 0, 10, 12, 0, 0));
    try {
      const navToJournalFiltered = vi.fn();
      const { container } = renderWithCtx(<CuratorStatsView />, {
        ...baseCtx, navToJournalFiltered,
        data: { ...baseCtx.data, sessions: [{ id: 1, tobaccoId: "1", date: `${thisYear - 1}-11-20`, weightG: "5" }] },
      });
      const year = container.querySelector('[data-testid="stats-year"]') as HTMLElement;
      expect(year.tagName).toBe("DIV");
      expect(year.hasAttribute("aria-label")).toBe(false);
      expect(btnByText(container, /lbl_consumption/), "no button offers the empty year").toBeUndefined();
      fireEvent.click(year);
      expect(navToJournalFiltered).not.toHaveBeenCalled();
      // The other half keeps its door.
      expect(container.querySelector('[data-testid="stats-trailing-year"]')!.tagName).toBe("BUTTON");
    } finally {
      vi.useRealTimers();
    }
  });

  it("the year half IS a button as soon as the year has one session, even unweighed", () => {
    // The journal lists a year from any dated session, weighed or not: the
    // box follows the same rule, so what it opens is never an empty filter.
    const navToJournalFiltered = vi.fn();
    const { container } = renderWithCtx(<CuratorStatsView />, {
      ...baseCtx, navToJournalFiltered,
      data: { ...baseCtx.data, sessions: [
        { id: 1, tobaccoId: "1", date: `${thisYear}-01-01`, weightG: "" },
        { id: 2, tobaccoId: "1", date: `${thisYear - 1}-12-31`, weightG: "5" },
      ] },
    });
    const year = container.querySelector('[data-testid="stats-year"]') as HTMLElement;
    expect(year.tagName).toBe("BUTTON");
    fireEvent.click(year);
    expect(navToJournalFiltered).toHaveBeenCalledWith(String(thisYear));
  });

  // The card is found by its title; its chart is the SVG inside it.
  function yearlyCard(container: HTMLElement): HTMLElement | null {
    const title = Array.from(container.querySelectorAll<HTMLElement>("*"))
      .find((el) => el.children.length === 0 && /stat_chart_year_both/.test(el.textContent || ""));
    let card: HTMLElement | null = title || null;
    while (card && !card.querySelector("svg")) card = card.parentElement;
    return card;
  }

  it("the yearly chart is ten slots of two bars, grams and hours, the current year last", () => {
    const navToJournalFiltered = vi.fn();
    const { container } = renderWithCtx(<CuratorStatsView />, {
      ...baseCtx, navToJournalFiltered,
      // A year older than the axis (dropped) and one in the future (dropped
      // too: the axis ends on the current year).
      chartData: {
        ...baseCtx.chartData,
        yearlyWeight: [
          [String(thisYear - 12), 300], [String(thisYear - 3), 120.4], [String(thisYear), 86.6], [String(thisYear + 1), 9],
        ],
        yearlyDur: [[String(thisYear - 12), 40], [String(thisYear - 3), 31], [String(thisYear), 12.5]],
      },
    });
    const card = yearlyCard(container);
    expect(card, "expected the yearly card").toBeTruthy();
    const groups = Array.from(card!.querySelectorAll("svg g[data-vbar-slot]"));
    expect(groups, "ten slots, whatever the data").toHaveLength(10);
    expect(groups[0]!.getAttribute("data-vbar-slot")).toBe(String(thisYear - 9));
    expect(groups[9]!.getAttribute("data-vbar-slot")).toBe(String(thisYear));
    // Two bars a slot: the grams solid, the hours outlined.
    groups.forEach((g) => {
      expect(g.querySelectorAll('rect[data-vbar="solid"]')).toHaveLength(1);
      expect(g.querySelectorAll('rect[data-vbar="outline"]')).toHaveLength(1);
    });
    // jsdom's window is 1024 px wide, so the chart is 560 px and the slots
    // carry the full year. The grams are rounded like the hero (whole grams);
    // the hours keep their tenth, and both figures carry their unit.
    const texts = (g: Element) => Array.from(g.querySelectorAll("text")).map((x) => x.textContent);
    expect(texts(groups[9]!)).toEqual([String(thisYear), "87g", "12,5h"]);
    expect(texts(groups[6]!)).toEqual([String(thisYear - 3), "120g", "31h"]);
    // An empty year prints no figure and is not a button; a year with data
    // opens the journal on it.
    expect(texts(groups[8]!)).toEqual([String(thisYear - 1)]);
    expect(groups[8]!.getAttribute("role")).toBeNull();
    expect(groups[9]!.getAttribute("role")).toBe("button");
    fireEvent.click(groups[9]!);
    expect(navToJournalFiltered).toHaveBeenCalledWith(String(thisYear));
    // The legend names the two measures, each with its unit.
    expect(card!.textContent).toContain("stat_legend_smoked (g)");
    expect(card!.textContent).toContain("lbl_duration (h)");
    // The separate duration-by-year card is gone: one chart carries both.
    expect(container.textContent).not.toMatch(/stat_chart_session_year/);
  });

  it("on a phone the yearly figures keep their unit while it fits in the slot", () => {
    const realWidth = window.innerWidth;
    // 360 px: the chart is 280 px, ten slots of 28 px.
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 360 });
    try {
      const { container } = renderWithCtx(<CuratorStatsView />, {
        ...baseCtx,
        chartData: {
          ...baseCtx.chartData,
          yearlyWeight: [[String(thisYear - 1), 1234], [String(thisYear), 201]],
          yearlyDur: [[String(thisYear - 1), 306.7], [String(thisYear), 27.9]],
        },
      });
      const groups = Array.from(yearlyCard(container)!.querySelectorAll("svg g[data-vbar-slot]"));
      const texts = (g: Element) => Array.from(g.querySelectorAll("text")).map((x) => x.textContent);
      const yy = (y: number) => "\u2019" + String(y).slice(2);
      // « 201g » fits; « 1234g » would not, so that year drops the unit.
      expect(texts(groups[9]!)).toEqual([yy(thisYear), "201g", "28h"]);
      expect(texts(groups[8]!)).toEqual([yy(thisYear - 1), "1234", "307h"]);
    } finally {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: realWidth });
    }
  });

  it("every year of the yearly chart has its own colour", () => {
    const { container } = renderWithCtx(<CuratorStatsView />, {
      ...baseCtx,
      chartData: { ...baseCtx.chartData, yearlyWeight: [[String(thisYear), 50]], yearlyDur: [[String(thisYear), 8]] },
    });
    const solids = Array.from(yearlyCard(container)!.querySelectorAll<SVGRectElement>('rect[data-vbar="solid"]'));
    const fills = solids.map((r) => r.style.fill);
    expect(fills.every((f) => !!f), "every bar is filled").toBe(true);
    expect(new Set(fills).size, "ten years, ten colours").toBe(10);
  });

  it("a cellar kept without weights still gets the yearly chart, with the hours alone", () => {
    const { container } = renderWithCtx(<CuratorStatsView />, {
      ...baseCtx,
      chartData: { ...baseCtx.chartData, yearlyWeight: [], yearlyDur: [[String(thisYear), 8]] },
    });
    const card = yearlyCard(container);
    expect(card, "hours alone must still show the card").toBeTruthy();
    // One measure: one bar a slot, and no legend to tell two apart.
    expect(card!.querySelectorAll("svg rect[data-vbar]")).toHaveLength(10);
    expect(card!.textContent).not.toContain("stat_legend_smoked");
  });

  it("the yearly card is absent while no year holds anything", () => {
    const { container } = renderWithCtx(<CuratorStatsView />, {
      ...baseCtx, chartData: { ...baseCtx.chartData, yearlyWeight: [], yearlyDur: [] },
    });
    expect(container.textContent).not.toMatch(/stat_chart_year_both/);
  });

  it("the avg-duration tile opens the journal (all sessions)", () => {
    const navToJournalFiltered = vi.fn();
    const { container } = renderWithCtx(<CuratorStatsView />, { ...baseCtx, navToJournalFiltered });
    const tile = btnByText(container, /min_short/);
    expect(tile, "expected the avg-duration tile").toBeTruthy();
    fireEvent.click(tile!);
    expect(navToJournalFiltered).toHaveBeenCalledWith("");
  });

  it("the taste-profile tile opens the (active) inventory", () => {
    const navToInvFiltered = vi.fn();
    const { container } = renderWithCtx(<CuratorStatsView />, { ...baseCtx, navToInvFiltered });
    const tile = btnByText(container, /lbl_force/);
    expect(tile, "expected the taste-profile tile").toBeTruthy();
    fireEvent.click(tile!);
    expect(navToInvFiltered).toHaveBeenCalledWith("", "");
  });

  it("an aroma-profile bar opens the inventory filtered on that aroma", () => {
    const navToInvByAroma = vi.fn();
    const { container } = renderWithCtx(<CuratorStatsView />, { ...baseCtx, navToInvByAroma });
    const bar = Array.from(container.querySelectorAll<HTMLElement>("*"))
      .filter((el) => /aroma_leather/.test(el.textContent || ""))
      .find((el) => !Array.from(el.querySelectorAll("*")).some((c) => /aroma_leather/.test(c.textContent || "")));
    expect(bar, "expected a leather aroma bar").toBeTruthy();
    fireEvent.click(bar!);
    expect(navToInvByAroma).toHaveBeenCalledWith("leather");
  });
});

// ── the second metric must survive a narrow row ──────────────
// "Top pipes" shows the session COUNT as the bar's value and the total HOURS
// beside the name; "Top tabacs" shows the weight and the session count. Those
// parentheticals used to be concatenated into the label, which is a single
// ellipsized line — so at 360px in German at the "L" text size the row needed
// 349px of 306 and the ellipsis ate the figure rather than the name. A name is
// still identifiable from its first half; a truncated number is not.
describe("StatsView — top rows keep their second metric", () => {
  it("passes the parenthetical as `note`, never concatenated into the label", async () => {
    const { hBars } = await import("../../components/Charts.jsx");
    // Render through the real helper with a note, and assert the two live in
    // separate elements — the note's own element is what makes it unclippable.
    const { render } = await import("@testing-library/react");
    const { container } = render(
      <div>{hBars([{ label: "Savinelli Marte Rusticated 320 KS", note: "(1.7h)", value: 3, unit: " séances" }], 300, "")}</div>,
    );
    const spans = Array.from(container.querySelectorAll("span"));
    const name = spans.find((s) => (s.textContent || "").startsWith("Savinelli"))!;
    const note = spans.find((s) => (s.textContent || "") === "(1.7h)")!;
    expect(name, "the name should render in its own element").toBeTruthy();
    expect(note, "the note must not be merged into the label text").toBeTruthy();
    // Neither is lost: the name WRAPS (moving the note out alone had merely
    // reallocated the clipping onto the name — measured at 277px of a 268px box
    // in French at the default size), and the note never shrinks.
    expect(name.style.textOverflow).not.toBe("ellipsis");
    expect(name.style.whiteSpace).not.toBe("nowrap");
    expect(note.style.flexShrink).toBe("0");
    expect(note.style.textOverflow).not.toBe("ellipsis");
  });

  it("a row with no note is unchanged", async () => {
    const { hBars } = await import("../../components/Charts.jsx");
    const { render } = await import("@testing-library/react");
    const { container } = render(<div>{hBars([{ label: "Anglais", value: 5 }], 300, "")}</div>);
    expect(container.textContent).toContain("Anglais");
    // No stray empty element where the note would be.
    expect(Array.from(container.querySelectorAll("span"))
      .filter((s) => (s.textContent || "").trim() === "").length).toBe(0);
  });
});

// ── the Stats calendar cells are real tap targets ────────────
// They carry onCellClick (→ the journal filtered on that day), so 14x14 with a
// 2px gap was under WCAG 2.5.8's 24px AA floor with no spacing exception
// available (a 24px circle on each would intersect its neighbour's). At 24 the
// target meets the minimum outright. The HOME calendar is deliberately left at
// 27x11 under the "essential" exception — see the note in HomeViewV2 — so this
// asserts the two are allowed to differ, and why.
describe("Stats calendar tap target", () => {
  it("renders 24px cells", async () => {
    const { calendarHeatmap } = await import("../../components/Charts.jsx");
    const { render } = await import("@testing-library/react");
    const today = "2026-07-26";
    const { container } = render(
      <div>{calendarHeatmap({ [today]: 2 }, today, [], () => {}, undefined)}</div>,
    );
    const rects = Array.from(container.querySelectorAll("rect"));
    expect(rects.length, "the heatmap should render its grid").toBeGreaterThan(300);
    for (const r of rects.slice(0, 20)) {
      expect(r.getAttribute("width")).toBe("24");
      expect(r.getAttribute("height")).toBe("24");
    }
  });

  it("the cells are clickable, which is why the size matters", async () => {
    const { calendarHeatmap } = await import("../../components/Charts.jsx");
    const { render, fireEvent } = await import("@testing-library/react");
    const onCell = vi.fn();
    const today = "2026-07-26";
    const { container } = render(
      <div>{calendarHeatmap({ [today]: 2 }, today, [], onCell, undefined)}</div>,
    );
    fireEvent.click(container.querySelector("rect")!);
    expect(onCell).toHaveBeenCalled();
  });
});

