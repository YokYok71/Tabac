// First run — the dead ends and false signals a newcomer met, from the
// first-run audit (an empty install walked through in Chromium). Each case
// names the screen it locks.
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, act } from "@testing-library/react";
import { renderWithCtx } from "./viewTestUtils";
import { AppCtx } from "../AppContext";
import { untouchedStarterLot } from "../utils/lotUtils";
import { plural } from "../utils";
import { TextField } from "../components/curator/FormFields";
import { CuratorSessionFormView } from "../views/curator/SessionFormView";
import { CuratorTastingView } from "../views/curator/TastingView";
import { CuratorTobaccoFormView } from "../views/curator/TobaccoFormView";
import { CuratorInventoryDetailView } from "../views/curator/InventoryDetailView";
import { CuratorHomeViewV2 } from "../views/curator/HomeViewV2";

const empty = { tobaccos: [], pipes: [], accessories: [], sessions: [], wishlist: [] };
const starter = { id: 5, uid: "lot-s", status: "cellar", originalStatus: "cellar", weightG: "", weightInitial: "", datePurchased: "2026-11-28", boxNumber: "1" };
const tob = (lots: any[]) => ({ id: 1, brand: "Halvorsen", name: "Duskfall", category: "Anglais", lots });

describe("no pipe yet: the session form and the tasting say so", () => {
  const usable = tob([{ id: 5, status: "jar", weightG: "40", dateOpened: "2026-11-01" }]);
  it("the session form names the missing pipe and offers to add one", () => {
    const { container } = renderWithCtx(<CuratorSessionFormView />, {
      view: "addJ", sessForm: { date: "", tobaccoId: 1, pipeId: "", lotId: "", weightG: "3" },
      setSessForm: vi.fn(), data: { ...empty, tobaccos: [usable] },
    });
    expect(container.textContent).toContain("no_pipe_notice");
    expect(container.textContent).toContain("btn_add_pipe");
  });
  it("…and stays silent once a pipe exists", () => {
    const { container } = renderWithCtx(<CuratorSessionFormView />, {
      view: "addJ", sessForm: { date: "", tobaccoId: 1, pipeId: "", lotId: "", weightG: "3" },
      setSessForm: vi.fn(), data: { ...empty, tobaccos: [usable], pipes: [{ id: 1, brand: "A", name: "B" }] },
    });
    expect(container.textContent).not.toContain("no_pipe_notice");
  });
  it("the tasting setup does the same", () => {
    const setPipeForm = vi.fn(), nav = vi.fn();
    const { container } = renderWithCtx(<CuratorTastingView />, {
      view: "tasting", tasting: { stage: "setup", tobaccoId: "", pipeId: "", weightG: "", lotId: "" },
      data: { ...empty, tobaccos: [usable] }, setPipeForm, setEditPipeId: vi.fn(), nav, BP: {},
    });
    expect(container.textContent).toContain("no_pipe_notice");
    const add = Array.from(container.querySelectorAll("[role='button']")).find((b) => /btn_add_pipe/.test(b.textContent || ""));
    fireEvent.click(add!);
    expect(nav).toHaveBeenCalledWith("addP");
  });
});

describe("the tasting setup's back chevron is a BACK, not a cancel", () => {
  it("goes through goBack (which keeps a setup with picks) and never discards", () => {
    const goBack = vi.fn(), tastingCancel = vi.fn();
    const { getByLabelText } = renderWithCtx(<CuratorTastingView />, {
      view: "tasting", tasting: { stage: "setup", tobaccoId: 1, pipeId: 1, weightG: "3", lotId: "" },
      data: empty, goBack, tastingCancel,
    });
    fireEvent.click(getByLabelText("nav_back"));
    expect(goBack).toHaveBeenCalled();
    expect(tastingCancel).not.toHaveBeenCalled();
  });
  it("a setup with picks can still be dropped explicitly", () => {
    const tastingCancel = vi.fn();
    const { container } = renderWithCtx(<CuratorTastingView />, {
      view: "tasting", tasting: { stage: "setup", tobaccoId: 1, pipeId: "", weightG: "3", lotId: "" },
      data: empty, goBack: vi.fn(), tastingCancel,
    });
    const drop = Array.from(container.querySelectorAll("[role='button']")).find((b) => /tasting_discard_setup/.test(b.textContent || ""));
    fireEvent.click(drop!);
    expect(tastingCancel).toHaveBeenCalled();
  });
  it("…and a blank setup offers no such button (there is nothing to drop)", () => {
    const { container } = renderWithCtx(<CuratorTastingView />, {
      view: "tasting", tasting: { stage: "setup", tobaccoId: "", pipeId: "", weightG: "", lotId: "" },
      data: empty, goBack: vi.fn(), tastingCancel: vi.fn(),
    });
    expect(container.textContent).not.toContain("tasting_discard_setup");
  });
});

describe("« Acquérir » no longer tells you to press « Acquérir »", () => {
  const wish = { id: 9, brand: "Halvorsen", name: "Duskfall" };
  const form = { brand: "Halvorsen", name: "Duskfall", lots: [] };
  it("the wish being acquired is not reported as a duplicate", () => {
    const { container } = renderWithCtx(<CuratorTobaccoFormView />, {
      view: "addT", form, setForm: vi.fn(), data: { ...empty, wishlist: [wish] }, getAcquiringWishId: () => 9,
    });
    expect(container.textContent).not.toContain("dup_tob_wish_pre");
  });
  it("…but a typed name matching a wish still is", () => {
    const { container } = renderWithCtx(<CuratorTobaccoFormView />, {
      view: "addT", form, setForm: vi.fn(), data: { ...empty, wishlist: [wish] }, getAcquiringWishId: () => null,
    });
    expect(container.textContent).toContain("dup_tob_wish_pre");
  });
});

describe("the starter lot", () => {
  it("is recognised only while untouched and alone", () => {
    expect(untouchedStarterLot(tob([starter]), [])).toBe(starter);
    expect(untouchedStarterLot(tob([{ ...starter, weightG: "50", weightInitial: "50" }]), [])).toBeNull();
    expect(untouchedStarterLot(tob([{ ...starter, price: "12" }]), [])).toBeNull();
    expect(untouchedStarterLot(tob([starter, { ...starter, id: 6 }]), [])).toBeNull();
    expect(untouchedStarterLot(tob([{ ...starter, status: "jar", dateOpened: "2026-11-28" }]), [])).toBeNull();
    expect(untouchedStarterLot(tob([starter]), [{ tobaccoId: 1, lotId: 5, deletedAt: "x" }]), "a session, even trashed, makes it used").toBeNull();
    expect(untouchedStarterLot(tob([starter, { ...starter, id: 6, deletedAt: "x" }]), []), "a trashed sibling does not count").toBe(starter);
  });

  function detailCtx(t0: any, extra: any = {}) {
    return { view: "inv", detail: t0, data: { ...empty, tobaccos: [t0] }, setDetail: vi.fn(), ...extra };
  }
  it("the fiche shows « — · Poids non renseigné », not « 0 g », while nothing is weighed", () => {
    const { container } = renderWithCtx(<CuratorInventoryDetailView />, detailCtx(tob([starter])));
    expect(container.textContent).toContain("lbl_weight_not_entered");
    const { container: w } = renderWithCtx(<CuratorInventoryDetailView />, detailCtx(tob([{ ...starter, weightG: "40", weightInitial: "50" }])));
    expect(w.textContent).not.toContain("lbl_weight_not_entered");
  });
  it("« Ajouter un lot » FILLS the starter lot instead of adding a second « Nº 1 »", () => {
    const updateLotInTobacco = vi.fn(), addLotToTobacco = vi.fn();
    const { container, getAllByRole } = renderWithCtx(<CuratorInventoryDetailView />,
      detailCtx(tob([starter]), { updateLotInTobacco, addLotToTobacco }));
    const add = Array.from(container.querySelectorAll("[role='button']")).find((b) => /btn_add_lot/.test(b.textContent || ""));
    fireEvent.click(add!);
    const save = getAllByRole("button").find((b) => /btn_add|lot_add|btn_save/.test(b.textContent || "") && b !== add);
    expect(save).toBeTruthy();
    fireEvent.click(save!);
    expect(addLotToTobacco).not.toHaveBeenCalled();
    expect(updateLotInTobacco).toHaveBeenCalledTimes(1);
    const [tid, lid, lot] = updateLotInTobacco.mock.calls[0]!;
    expect([tid, lid]).toEqual([1, 5]);
    expect(lot.uid).toBe("lot-s");
    expect(lot.boxNumber).toBe("1");
  });
  it("…and a weighed lot is never overwritten: « Ajouter un lot » adds", () => {
    const updateLotInTobacco = vi.fn(), addLotToTobacco = vi.fn();
    const { container, getAllByRole } = renderWithCtx(<CuratorInventoryDetailView />,
      detailCtx(tob([{ ...starter, weightG: "40", weightInitial: "50" }]), { updateLotInTobacco, addLotToTobacco }));
    const add = Array.from(container.querySelectorAll("[role='button']")).find((b) => /btn_add_lot/.test(b.textContent || ""));
    fireEvent.click(add!);
    const save = getAllByRole("button").find((b) => /btn_add|lot_add|btn_save/.test(b.textContent || "") && b !== add);
    fireEvent.click(save!);
    expect(updateLotInTobacco).not.toHaveBeenCalled();
    expect(addLotToTobacco).toHaveBeenCalledTimes(1);
  });
});

describe("a suggested number is REPLACED by typing, not appended to", () => {
  it("selectOnFocus selects the whole value", async () => {
    const raf = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb: any) => { cb(0); return 0; });
    try {
      const { container } = render(<TextField type="number" value="50" onChange={() => {}} selectOnFocus label="w" />);
      const input = container.querySelector("input")!;
      const sel = vi.spyOn(input, "select");
      act(() => { fireEvent.focus(input); });
      expect(sel).toHaveBeenCalled();
    } finally { raf.mockRestore(); }
  });
});

describe("counters agree in number", () => {
  it("1 → singular, 2 → plural (and 0 is singular in French)", () => {
    expect(plural(1, "pipe", "pipes", "fr")).toBe("pipe");
    expect(plural(0, "séance", "séances", "fr")).toBe("séance");
    expect(plural(0, "session", "sessions", "en")).toBe("sessions");
    expect(plural(2, "envie", "envies", "fr")).toBe("envies");
  });
});

describe("the empty Home starts with « Ajouter mon premier tabac »", () => {
  const ctx = (tobaccos: any[]) => ({
    view: "home", lang: "fr", t: (k: string) => k, xl: (v: any) => v, nav: vi.fn(),
    setStatusFilter: () => {}, setSearchOpen: () => {}, setImportModal: () => {}, setSettingsTab: () => {},
    setDetail: () => {}, setPipeDet: () => {}, navToInvFiltered: () => {}, pipeIsActive: () => true,
    ageLabel: () => "—", weightUnit: "g", currencySymbol: "€", imgLocal: {},
    BT: { brand: "", name: "" }, setForm: vi.fn(), setEditId: vi.fn(),
    data: { ...empty, tobaccos },
    stats: { activeRefs: 0, cellar: 0, jars: 0, wt: 0, avg: "0", cats: [], brands: [], pipesActive: 0, pipeVal: 0, tobVal: 0, lotsFinished: 0, lotsOveraged: 0, lotsApproaching: 0, wish: 0 },
  });
  it("with no tobacco, the CTA adds one — a tasting cannot succeed yet", () => {
    const c: any = ctx([]);
    const { container } = render(<AppCtx.Provider value={c}><CuratorHomeViewV2 /></AppCtx.Provider>);
    expect(container.textContent).toContain("home_first_tobacco");
    const cta = Array.from(container.querySelectorAll("[role='button']")).find((b) => /home_first_tobacco/.test(b.textContent || ""));
    fireEvent.click(cta!);
    expect(c.setEditId).toHaveBeenCalledWith(null);
    expect(c.nav).toHaveBeenCalledWith("addT");
  });
  it("with a tobacco, it is the tasting CTA again", () => {
    const { container } = render(<AppCtx.Provider value={ctx([tob([starter])]) as any}><CuratorHomeViewV2 /></AppCtx.Provider>);
    expect(container.textContent).not.toContain("home_first_tobacco");
  });
});
