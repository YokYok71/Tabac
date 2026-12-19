// Four rules of the three modals — Shopping, Search, Compare — whose breakage
// NO test guarded. Each was probed by a mutation in the production code, with
// the WHOLE suite re-run: all four stayed green. This file closes those four
// holes, and nothing else.
//
// What is NOT here, and why: the COMPARE_MAX cap (already held by
// `buildComparison` in compareBlends.test.ts) and the compare modal's
// `deletedAt` filter (the view receives `liveData`, already filtered — a
// mutation there would be EQUIVALENT, not a survivor).

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within, fireEvent, waitFor } from "@testing-library/react";
import { renderWithCtx } from "../viewTestUtils";
import { AppCtx, type AppCtxType } from "../../AppContext.tsx";
import { BT } from "../../constants";

// The reference catalogue is loaded lazily by SearchModal when it opens; we
// give it a tiny one, the matcher staying the real one.
// (The fixture is DEFINED INSIDE the factory: `vi.mock` is hoisted above the
// imports, so a module const would be in its dead zone at call time.)
vi.mock("../../utils/tobaccoDb.ts", async () => {
  const real: any = await vi.importActual("../../utils/tobaccoDb.ts");
  const db = {
    brands: { halvorsen: { displayName: "Halvorsen" } },
    blends: {
      "halvorsen|duskfall": { name: "Duskfall", category: "Anglais", cut: "Ribbon" },
    },
  };
  return { ...real, loadTobaccoDb: () => Promise.resolve(db) };
});

import { CuratorShoppingModal } from "../../views/curator/ShoppingModal";
import { CuratorSearchModal } from "../../views/curator/SearchModal";
import { CuratorCompareModal } from "../../views/curator/CompareModal";

const dlg = () => within(screen.getByRole("dialog"));

// ─────────────────────────────────────────────────────────────────────────────
// SHOPPING LIST
// ─────────────────────────────────────────────────────────────────────────────

const lowStockTob = {
  id: 1, brand: "Brackwater", name: "Duskfall",
  lots: [{ status: "jar", weightG: "20" }],
};
const wishItem = { id: 5, brand: "Halvorsen", name: "Rivière Dorée" };

const shoppingCtx = {
  shoppingOpen: true,
  setShoppingOpen: () => {},
  weightUnit: "g",
  watchLowWeight: "50",
  imgLocal: {},
  crossOpenDetail: () => {},
  setStatusFilter: () => {},
  nav: () => {},
  t: (k: string) => k,
  data: { tobaccos: [lowStockTob], pipes: [], accessories: [], sessions: [], wishlist: [wishItem] },
};

// A row's tick button, found by the NAME of its item.
// A missing control must be a FAILURE, never a zero-assertion test:
// `getByRole` throws if nothing matches.
function tickFor(label: string): HTMLElement {
  const btn = dlg().getAllByRole("button")
    .find((b) => (b.getAttribute("aria-label") || "").includes(label));
  expect(btn, `the « ${label} » row must carry its tick button`).toBeTruthy();
  return btn as HTMLElement;
}

describe("ShoppingModal — what « Copier la liste » puts on the clipboard", () => {
  let writeText: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    try { localStorage.clear(); } catch { /* ignore */ }
    // A promise that never settles: we measure the CALL, and nothing goes
    // back through setState after the test ends.
    writeText = vi.fn(() => new Promise<void>(() => {}));
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText }, configurable: true, writable: true,
    });
  });
  afterEach(() => {
    Reflect.deleteProperty(navigator as any, "clipboard");
  });

  // WHAT BREAKING IT COSTS: the copied list is the one you take to the
  // tobacconist. If it includes rows already ticked, you buy again what you
  // just bought — the tick becomes decorative and the copy lies about what
  // it selects. This is money, not display.
  it("takes ONLY the unticked rows", () => {
    renderWithCtx(<CuratorShoppingModal />, shoppingCtx);
    fireEvent.click(tickFor("Duskfall"));

    const copy = dlg().getAllByRole("button")
      .find((b) => (b.textContent || "").includes("shopping_copy"));
    expect(copy, "the Copy button must exist as long as there is something to buy").toBeTruthy();
    fireEvent.click(copy as HTMLElement);

    expect(writeText).toHaveBeenCalledTimes(1);
    const text = String(writeText.mock.calls[0]![0]);
    expect(text, "the item already bought must NOT go back into the list").not.toContain("Duskfall");
    expect(text, "the unticked wish, for its part, must be in it").toContain("Rivière Dorée");
    // The section that became empty disappears too: no « À racheter » header
    // followed by nothing, which would look like a truncated list.
    expect(text).not.toContain("shopping_restock");
    expect(text).toContain("shopping_wishes");
  });

  // WHAT BREAKING IT COSTS: if everything is ticked and the copy lies
  // anyway, you leave with a whole list to buy again. Nothing to copy must
  // stay nothing.
  it("copies nothing when everything is ticked", () => {
    renderWithCtx(<CuratorShoppingModal />, shoppingCtx);
    fireEvent.click(tickFor("Duskfall"));
    fireEvent.click(tickFor("Rivière Dorée"));
    const copy = dlg().getAllByRole("button")
      .find((b) => (b.textContent || "").includes("shopping_copy"));
    expect(copy).toBeTruthy();
    fireEvent.click(copy as HTMLElement);
    expect(writeText, "a fully ticked list has nothing to copy").not.toHaveBeenCalled();
  });
});

describe("ShoppingModal — ticks survive a reload", () => {
  beforeEach(() => { try { localStorage.clear(); } catch { /* ignore */ } });

  // WHAT BREAKING IT COSTS: the modal is made to be opened IN the shop, on a
  // phone that reloads the app as soon as you switch tabs. The write to
  // localStorage was guarded, the READ-BACK was not: if it disappears, the
  // user finds a blank list in the middle of their shopping and buys again
  // what is already in the basket. Lost persisted state is silent — nothing
  // on screen says it was lost.
  it("reads cave-shopping-checked back on mount and renders the row pressed", () => {
    localStorage.setItem("cave-shopping-checked", JSON.stringify(["restock:1"]));
    renderWithCtx(<CuratorShoppingModal />, shoppingCtx);
    expect(tickFor("Duskfall").getAttribute("aria-pressed"),
      "the tick set before the reload must still be there").toBe("true");
    expect(tickFor("Rivière Dorée").getAttribute("aria-pressed"),
      "and it must not bleed onto the other rows").toBe("false");
  });

  // The corollary: what is read back must be exactly what was written.
  it("what was ticked is what is read back", () => {
    const { unmount } = renderWithCtx(<CuratorShoppingModal />, shoppingCtx);
    fireEvent.click(tickFor("Rivière Dorée"));
    unmount();
    renderWithCtx(<CuratorShoppingModal />, shoppingCtx);
    expect(tickFor("Rivière Dorée").getAttribute("aria-pressed")).toBe("true");
    expect(tickFor("Duskfall").getAttribute("aria-pressed")).toBe("false");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// GLOBAL SEARCH
// ─────────────────────────────────────────────────────────────────────────────

describe("SearchModal — a CATALOGUE result carries the query with it", () => {
  const mount = (over: Record<string, any>) => render(
    <AppCtx.Provider value={{
      searchOpen: true, lang: "fr", t: (k: string) => k, xl: (v: string) => v,
      weightUnit: "g", lengthUnit: "mm", dateFormat: "fr", currencySymbol: "€",
      data: { tobaccos: [], pipes: [], accessories: [], sessions: [], wishlist: [] },
      setSearchOpen: vi.fn(), setDetail: vi.fn(), setPipeDet: vi.fn(),
      setAccDet: vi.fn(), setStatusFilter: vi.fn(), setWishFocusId: vi.fn(),
      ...over,
    } as unknown as AppCtxType}>
      <CuratorSearchModal />
    </AppCtx.Provider>);

  // WHAT BREAKING IT COSTS: the catalogue holds ~1200 blends. Tapping a
  // catalogue result must open the page ALREADY filtered on what you were
  // searching for; if the query is dropped on the way, you land at the top of
  // an endless list, with nothing saying where the match you just saw went.
  // It is exactly the defect the wishlist had already paid for (`h.id`
  // dropped by the same handler) — the only other `kind` that carries a
  // payload was guarded by nothing.
  it("passes the query to setCatalogSeed then navigates to the catalogue", async () => {
    const setCatalogSeed = vi.fn();
    const nav = vi.fn();
    const setSearchOpen = vi.fn();
    const { container } = mount({ setCatalogSeed, nav, setSearchOpen });
    fireEvent.change(container.querySelector("input")!, { target: { value: "Duskfall" } });

    // The catalogue is loaded lazily: the row only exists afterwards.
    const row = await waitFor(() => {
      const r = dlg().getAllByRole("button")
        .find((b) => /Duskfall/.test(b.textContent || ""));
      expect(r, "the catalogue blend must appear in the results").toBeTruthy();
      return r as HTMLElement;
    });
    expect(dlg().getByText("search_grp_catalog"),
      "and under the Catalogue group, not elsewhere").toBeTruthy();

    fireEvent.click(row);
    expect(setCatalogSeed, "the query must travel all the way to the catalogue").toHaveBeenCalledWith("Duskfall");
    expect(nav).toHaveBeenCalledWith("catalog");
    expect(setSearchOpen).toHaveBeenCalledWith(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// COMPARISON
// ─────────────────────────────────────────────────────────────────────────────

describe("CompareModal — the cross removes the column it names", () => {
  const tob = Object.assign({}, BT, {
    id: 1, brand: "Halvorsen", name: "Duskfall",
    category: "Anglais", cut: "Ribbon", force: 4,
    lots: [{ id: 700, status: "cellar", weightG: "50", datePurchased: "2024-01-01" }],
  });
  const DB: any = {
    brands: { halvorsen: { displayName: "Halvorsen" } },
    blends: {
      "halvorsen|early tide": {
        name: "Early Tide", category: "Virginia/Burley", cut: "Flake", force: 3,
      },
    },
  };

  const twoColumns = () => {
    render(
      <CuratorCompareModal
        open={true} onClose={vi.fn()} db={DB} lang="fr"
        data={{ tobaccos: [tob], wishlist: [], sessions: [], pipes: [], accessories: [] }}
        t={(k: string) => k} xl={(v: string) => v}
        weightUnit="g" currencySymbol="€" seedKey="cellar:1" />);
    const addCard = dlg().getAllByRole("button")
      .find((b) => /cmp_add/.test(b.getAttribute("aria-label") || ""));
    expect(addCard, "the « ajouter un blend » button must exist below the cap").toBeTruthy();
    fireEvent.click(addCard as HTMLElement);
    fireEvent.change(screen.getByRole("dialog").querySelector("input")!, { target: { value: "early" } });
    const opt = dlg().getAllByRole("button")
      .find((b) => (b.textContent || "").includes("Early Tide"));
    expect(opt, "the catalogue blend must be offered beyond 2 letters").toBeTruthy();
    fireEvent.click(opt as HTMLElement);
    expect(screen.getByRole("dialog").querySelectorAll("[data-compare-col]")).toHaveLength(2);
  };

  // WHAT BREAKING IT COSTS: the cross carries the name of its column
  // (`cmp_remove` + the blend name), so it promises something. If it removes
  // ANOTHER column, the user loses the blend they wanted to keep — the one
  // from their cellar, often the reference of the comparison — and has to
  // find it again in a ~1200-row catalogue. The existing test only clicked
  // the cross with ONE column, where any cross removes the right one: the
  // rule was only checkable from two columns up.
  it("removes Early Tide and leaves Duskfall", () => {
    twoColumns();
    const remove = dlg().getAllByRole("button")
      .find((b) => /Early Tide/.test(b.getAttribute("aria-label") || ""));
    expect(remove, "each cross must name its own column").toBeTruthy();
    fireEvent.click(remove as HTMLElement);

    const cols = Array.from(screen.getByRole("dialog").querySelectorAll("[data-compare-col]"));
    expect(cols, "exactly one column must go").toHaveLength(1);
    expect(cols[0]!.textContent, "the one left is the one that was not removed").toContain("Duskfall");
    expect(cols[0]!.textContent).not.toContain("Early Tide");
  });

  it("removes Duskfall and leaves Early Tide (the other direction, so nothing passes by chance)", () => {
    twoColumns();
    const remove = dlg().getAllByRole("button")
      .find((b) => /Duskfall/.test(b.getAttribute("aria-label") || ""));
    expect(remove).toBeTruthy();
    fireEvent.click(remove as HTMLElement);

    const cols = Array.from(screen.getByRole("dialog").querySelectorAll("[data-compare-col]"));
    expect(cols).toHaveLength(1);
    expect(cols[0]!.textContent).toContain("Early Tide");
    expect(cols[0]!.textContent).not.toContain("Duskfall");
  });
});
