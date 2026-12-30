// Smoke tests for src/views/curator/LotFormModal.tsx.
//
// Coverage focus (fix + business logic):
//   - New lot: boxNumber prefilled with max+1 across all existing lots
//   - Edit lot: form pre-filled from data.lot
//   - Status change auto-fills dateOpened / dateFinished

import { describe, it, expect, vi } from "vitest";
import { useState } from "react";
import { fireEvent } from "@testing-library/react";
import { AppCtx, useAppCtx } from "../../AppContext";
import { renderWithCtx } from "../viewTestUtils";
import { CuratorLotFormModal, CuratorStarterLotAsk } from "../../views/curator/LotFormModal";

function mkLot(over: Partial<any>): any {
  return {
    id: "", status: "cellar", weightG: "50",
    datePurchased: "", dateProduction: "", dateOpened: "", dateFinished: "",
    boxNumber: "", price: "", seller: "", disposed: false,
    ...over,
  };
}
function mkTob(over: Partial<any>): any {
  return {
    id: "", brand: "", name: "", category: "", blend: "", cut: "",
    force: 0, roomNote: 0, taste: 0, rating: 0, rebuy: null,
    tastingNotes: "", description: "", imageUrl: "", agingMax: "",
    lots: [],
    ...over,
  };
}

const tob1 = mkTob({
  id: "1", brand: "Brackwater", name: "Duskfall",
  lots: [
    mkLot({ id: "L1", boxNumber: "3", weightG: "50", status: "cellar" }),
    mkLot({ id: "L2", boxNumber: "7", weightG: "100", status: "cellar" }),
  ],
});
const tob2 = mkTob({
  id: "2", brand: "G.L. Pease", name: "Westminster",
  lots: [
    mkLot({ id: "L3", boxNumber: "12", weightG: "100", status: "jar", dateOpened: "2024-01-15" }),
  ],
});

describe("LotFormModal — visibility", () => {
  it("renders nothing when open is false", () => {
    const { container } = renderWithCtx(
      <CuratorLotFormModal open={false} data={null} onClose={() => {}} onSave={() => {}} />,
      {},
    );
    expect(container.querySelector("[role='dialog']")).toBeNull();
  });

  it("renders the dialog when open=true with new-lot data", () => {
    const { container } = renderWithCtx(
      <CuratorLotFormModal
        open={true}
        data={{ tobacco: tob1 }}
        onClose={() => {}}
        onSave={() => {}}
      />,
      {
        data: { tobaccos: [tob1, tob2], pipes: [], accessories: [], sessions: [], wishlist: [] },
      },
    );
    expect(container.querySelector("[role='dialog']")).toBeTruthy();
  });
});

describe("LotFormModal — boxNumber prefill", () => {
  it("new lot: boxNumber pre-filled with max+1 across ALL tobaccos", () => {
    const { getByLabelText } = renderWithCtx(
      <CuratorLotFormModal
        open={true}
        data={{ tobacco: tob1 }}
        onClose={() => {}}
        onSave={() => {}}
      />,
      {
        data: { tobaccos: [tob1, tob2], pipes: [], accessories: [], sessions: [], wishlist: [] },
      },
    );
    // Max existing boxNumber is 12 (from tob2), so new should be 13.
    //
    // The lookup used to test a label pattern that could not match
    // (`lbl_box_num`; the field's key is `lbl_box_optional`) and then fall
    // back to "SOME input in the modal holds 13" — which the price, the
    // weight or a year would satisfy just as well, in a case whose whole
    // subject is WHICH field carries max+1. The field is addressed by its own
    // label now; `TextField` renders a real <label htmlFor>, so the accessible
    // name is the contract rather than DOM adjacency.
    expect(getByLabelText(/lbl_box_optional/i), "no box-number field in the lot form")
      .toBeTruthy();
    expect((getByLabelText(/lbl_box_optional/i) as HTMLInputElement).value).toBe("13");
  });

  it("edit lot: form is pre-filled with the lot's existing values, not max+1", () => {
    const existingLot = tob1.lots[0];
    const { getByLabelText } = renderWithCtx(
      <CuratorLotFormModal
        open={true}
        data={{ tobacco: tob1, lot: existingLot, idx: 0 }}
        onClose={() => {}}
        onSave={() => {}}
      />,
      {
        data: { tobaccos: [tob1, tob2], pipes: [], accessories: [], sessions: [], wishlist: [] },
      },
    );
    // Edit mode should keep boxNumber = "3" (existing value).
    // Same correction as its sibling above: "some input holds 3" is satisfied
    // by any other field, and it is the box number that must NOT have been
    // overwritten with max+1.
    expect((getByLabelText(/lbl_box_optional/i) as HTMLInputElement).value).toBe("3");
  });
});

describe("LotFormModal — bulk quantity", () => {
  it("shows a quantity field (default 1) in add mode and passes the count to onSave", () => {
    const onSave = vi.fn();
    const { container, getAllByRole } = renderWithCtx(
      <CuratorLotFormModal
        open={true}
        data={{ tobacco: tob1 }}
        onClose={() => {}}
        onSave={onSave}
      />,
      { data: { tobaccos: [tob1], pipes: [], accessories: [], sessions: [], wishlist: [] } },
    );
    // The quantity input is the only one capped at max=50.
    const qty = container.querySelector('input[max="50"]') as HTMLInputElement;
    expect(qty).toBeTruthy();
    expect(qty.value).toBe("1");
    fireEvent.change(qty, { target: { value: "3" } });
    const addBtn = getAllByRole("button").find(b => /lot_add_n|btn_add|Ajouter/.test(b.textContent || ""));
    fireEvent.click(addBtn!);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0]![1]).toBe(3);
  });

  it("lets the user clear the quantity field and retype (no snap-back to 1)", () => {
    const onSave = vi.fn();
    const { container, getAllByRole } = renderWithCtx(
      <CuratorLotFormModal
        open={true}
        data={{ tobacco: tob1 }}
        onClose={() => {}}
        onSave={onSave}
      />,
      { data: { tobaccos: [tob1], pipes: [], accessories: [], sessions: [], wishlist: [] } },
    );
    const qty = container.querySelector('input[max="50"]') as HTMLInputElement;
    // Clearing the field must leave it EMPTY (the old numeric state snapped it
    // back to "1" so the user "couldn't erase the 1").
    fireEvent.change(qty, { target: { value: "" } });
    expect(qty.value).toBe("");
    // Retype a new value.
    fireEvent.change(qty, { target: { value: "5" } });
    expect(qty.value).toBe("5");
    const addBtn = getAllByRole("button").find(b => /lot_add_n|btn_add|Ajouter/.test(b.textContent || ""));
    fireEvent.click(addBtn!);
    expect(onSave.mock.calls[0]![1]).toBe(5);
  });

  it("an empty quantity at save falls back to 1 lot", () => {
    const onSave = vi.fn();
    const { container, getAllByRole } = renderWithCtx(
      <CuratorLotFormModal
        open={true}
        data={{ tobacco: tob1 }}
        onClose={() => {}}
        onSave={onSave}
      />,
      { data: { tobaccos: [tob1], pipes: [], accessories: [], sessions: [], wishlist: [] } },
    );
    const qty = container.querySelector('input[max="50"]') as HTMLInputElement;
    fireEvent.change(qty, { target: { value: "" } });
    const addBtn = getAllByRole("button").find(b => /lot_add_n|btn_add|Ajouter/.test(b.textContent || ""));
    fireEvent.click(addBtn!);
    expect(onSave.mock.calls[0]![1]).toBe(1);
  });

  it("does NOT show the quantity field in edit mode and passes count 1", () => {
    const onSave = vi.fn();
    const { container, getAllByRole } = renderWithCtx(
      <CuratorLotFormModal
        open={true}
        data={{ tobacco: tob1, lot: tob1.lots[0], idx: 0 }}
        onClose={() => {}}
        onSave={onSave}
      />,
      { data: { tobaccos: [tob1], pipes: [], accessories: [], sessions: [], wishlist: [] } },
    );
    expect(container.querySelector('input[max="50"]')).toBeNull();
    const saveBtn = getAllByRole("button").find(b => /btn_save|Enregistrer/.test(b.textContent || ""));
    fireEvent.click(saveBtn!);
    expect(onSave.mock.calls[0]![1]).toBe(1);
  });

  // The modal moved Save into a sticky top bar and replaced the
  // "Annuler" secondary button with the top-bar X (close). No cancel button.
  it("has no 'Annuler' / btn_cancel button (X in the top bar replaces it)", () => {
    const { getAllByRole } = renderWithCtx(
      <CuratorLotFormModal
        open={true}
        data={{ tobacco: tob1, lot: tob1.lots[0], idx: 0 }}
        onClose={() => {}}
        onSave={() => {}}
      />,
      { data: { tobaccos: [tob1], pipes: [], accessories: [], sessions: [], wishlist: [] } },
    );
    const cancel = getAllByRole("button").find(b => /btn_cancel|Annuler/.test(b.textContent || ""));
    expect(cancel).toBeUndefined();
    // The close affordance (X) is present via its aria-label.
    const close = getAllByRole("button").find(b => /btn_close|Fermer/.test(b.getAttribute("aria-label") || ""));
    expect(close).toBeTruthy();
  });
});

describe("LotFormModal — duplicate", () => {
  it("shows a Duplicate action in edit mode and fires onDuplicate with the form", () => {
    const onDuplicate = vi.fn();
    const { getAllByRole } = renderWithCtx(
      <CuratorLotFormModal
        open={true}
        data={{ tobacco: tob1, lot: tob1.lots[0], idx: 0 }}
        onClose={() => {}}
        onSave={() => {}}
        onDuplicate={onDuplicate}
      />,
      { data: { tobaccos: [tob1], pipes: [], accessories: [], sessions: [], wishlist: [] } },
    );
    const dupBtn = getAllByRole("button").find(b => /lot_duplicate|Dupliquer/.test(b.textContent || ""));
    expect(dupBtn).toBeTruthy();
    fireEvent.click(dupBtn!);
    expect(onDuplicate).toHaveBeenCalledTimes(1);
    // The current form (the existing lot) is passed.
    expect(onDuplicate.mock.calls[0]![0].boxNumber).toBe("3");
  });

  it("does NOT show the Duplicate action in add mode", () => {
    const { getAllByRole } = renderWithCtx(
      <CuratorLotFormModal
        open={true}
        data={{ tobacco: tob1 }}
        onClose={() => {}}
        onSave={() => {}}
        onDuplicate={vi.fn()}
      />,
      { data: { tobaccos: [tob1], pipes: [], accessories: [], sessions: [], wishlist: [] } },
    );
    const dupBtn = getAllByRole("button").find(b => /lot_duplicate|Dupliquer/.test(b.textContent || ""));
    expect(dupBtn).toBeFalsy();
  });
});

describe("LotFormModal — close", () => {
  it("clicking the backdrop calls onClose", () => {
    const onClose = vi.fn();
    const { container } = renderWithCtx(
      <CuratorLotFormModal
        open={true}
        data={{ tobacco: tob1 }}
        onClose={onClose}
        onSave={() => {}}
      />,
      {
        data: { tobaccos: [tob1], pipes: [], accessories: [], sessions: [], wishlist: [] },
      },
    );
    const dialog = container.querySelector("[role='dialog']");
    const backdrop = dialog?.parentElement;
    fireEvent.click(backdrop!);
    expect(onClose).toHaveBeenCalled();
  });
});

describe("LotFormModal — storage location", () => {
  it("renders the storage-location field and forwards the typed value to onSave", () => {
    const onSave = vi.fn();
    const { container, getAllByRole } = renderWithCtx(
      <CuratorLotFormModal
        open={true}
        data={{ tobacco: tob1 }}
        onClose={() => {}}
        onSave={onSave}
      />,
      {},
    );
    const inputs = container.querySelectorAll("input");
    const locInput = Array.from(inputs).find(i =>
      /Armoire|storage_location_placeholder/.test(i.getAttribute("placeholder") || ""),
    ) as HTMLInputElement;
    expect(locInput).toBeTruthy();
    fireEvent.change(locInput, { target: { value: "Armoire B · étagère 1" } });
    const saveBtn = getAllByRole("button").find(b =>
      /btn_add|btn_save|Ajouter|Enregistrer/.test(b.textContent || ""),
    );
    expect(saveBtn).toBeTruthy();
    fireEvent.click(saveBtn!);
    expect(onSave).toHaveBeenCalled();
    expect(onSave.mock.calls[0]![0].storageLocation).toBe("Armoire B · étagère 1");
  });

  it("edit mode pre-fills the existing storage location", () => {
    const lot = mkLot({ id: "L9", boxNumber: "4", storageLocation: "Cave du garage" });
    const { container } = renderWithCtx(
      <CuratorLotFormModal
        open={true}
        data={{ tobacco: tob1, lot, idx: 0 }}
        onClose={() => {}}
        onSave={() => {}}
      />,
      {},
    );
    const locInput = Array.from(container.querySelectorAll("input")).find(i =>
      (i as HTMLInputElement).value === "Cave du garage",
    );
    expect(locInput).toBeTruthy();
  });
});

// TWO MUTATION SURVIVORS, one of which violates an invariant on EVERY lot
// creation and one of which doubles the stock instead of deleting it.
//
// (1) THE MIRROR `weightG ← weightInitial`. At creation, the « poids actuel »
// (current weight) field is hidden: only the INITIAL weight is asked for, and
// the balance must be set to the same value. The downstream guard does NOT
// catch it — `addLotToTobacco` only copies `if (!base.weightG &&
// base.weightInitial)`, and `BL.weightG` is « 50 », so always truthy. Without
// the mirror, every new lot is born with a declared weight and a 50 g
// balance: an immediate `lot-balance` violation on every creation, plus
// invented stock.
//
// (2) THE DELETE BUTTON. This file NEVER passed an `onDelete` prop —
// twenty-eight mentions of `onSave`/`onDuplicate`, zero of `onDelete` — so
// rewiring it to `onDuplicate` turned nothing red. The user thinks they are
// deleting a lot and doubles their stock.
describe("LotFormModal — the two bottom buttons and the weight mirror", () => {
  const openAdd = (onSave: any) => renderWithCtx(
    <CuratorLotFormModal open={true} data={{ tobacco: tob1 }} onClose={() => {}} onSave={onSave} />,
    { data: { tobaccos: [tob1], pipes: [], accessories: [], sessions: [], wishlist: [] } },
  );

  it("at creation, the typed initial weight ALSO becomes the balance", () => {
    const onSave = vi.fn();
    const { container, getAllByRole } = openAdd(onSave);
    // The « poids initial » field is the only weight field rendered at
    // creation (the balance one is hidden), so it can be identified without
    // hooking onto a label.
    // `TextField` renders a `type="text"` with `inputMode`, not a
    // `type="number"` — so we hook onto `step`, which is indeed set.
    // The quantity field carries `step="1"`, it cannot be confused with it.
    const weight = container.querySelector('input[step="0.1"]') as HTMLInputElement;
    expect(weight, "weight field not found").toBeTruthy();
    fireEvent.change(weight, { target: { value: "42" } });
    fireEvent.click(getAllByRole("button").find((b) => (b.textContent || "").includes("btn_add"))!);
    expect(onSave).toHaveBeenCalledTimes(1);
    const lot = onSave.mock.calls[0]![0];
    expect(lot.weightInitial).toBe("42");
    expect(lot.weightG, "the balance does not follow the initial weight").toBe("42");
  });

  it("in edit mode, the initial weight NO LONGER touches the balance", () => {
    // The mirror is reserved for creation: in edit mode both fields are
    // visible and distinct, and correcting the original weight must not
    // rewrite a balance that sessions have already eaten into.
    const onSave = vi.fn();
    const lot = tob1.lots[0];
    const { container, getAllByRole } = renderWithCtx(
      <CuratorLotFormModal open={true} data={{ tobacco: tob1, lot, idx: 0 }}
        onClose={() => {}} onSave={onSave} />,
      { data: { tobaccos: [tob1], pipes: [], accessories: [], sessions: [], wishlist: [] } },
    );
    const weights = Array.from(container.querySelectorAll('input[step="0.1"]')) as HTMLInputElement[];
    expect(weights.length, "both weight fields must be visible").toBeGreaterThanOrEqual(2);
    fireEvent.change(weights[0]!, { target: { value: "80" } });
    fireEvent.click(getAllByRole("button").find((b) => (b.textContent || "").includes("btn_save"))!);
    expect(onSave.mock.calls[0]![0].weightG).toBe("50");
  });

  it("Supprimer calls onDelete, never onDuplicate", () => {
    const onDelete = vi.fn(); const onDuplicate = vi.fn();
    const { getByRole } = renderWithCtx(
      <CuratorLotFormModal open={true} data={{ tobacco: tob1, lot: tob1.lots[0], idx: 0 }}
        onClose={() => {}} onSave={() => {}} onDelete={onDelete} onDuplicate={onDuplicate} />,
      { data: { tobaccos: [tob1], pipes: [], accessories: [], sessions: [], wishlist: [] } },
    );
    const dlg = getByRole("dialog") as HTMLElement;
    const del = (Array.from(dlg.querySelectorAll("[role='button'], button")) as HTMLElement[])
      .find((b) => b.getAttribute("aria-label") === "aria_delete_lot");
    expect(del, "the Supprimer button cannot be found").toBeTruthy();
    fireEvent.click(del!);
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onDuplicate).not.toHaveBeenCalled();
  });

  it("Dupliquer calls onDuplicate, never onDelete", () => {
    // The mirror case: the two buttons are neighbours in the same bottom bar,
    // and it is precisely the adjacency that makes the swap painless to write.
    const onDelete = vi.fn(); const onDuplicate = vi.fn();
    const { getByRole } = renderWithCtx(
      <CuratorLotFormModal open={true} data={{ tobacco: tob1, lot: tob1.lots[0], idx: 0 }}
        onClose={() => {}} onSave={() => {}} onDelete={onDelete} onDuplicate={onDuplicate} />,
      { data: { tobaccos: [tob1], pipes: [], accessories: [], sessions: [], wishlist: [] } },
    );
    const dlg = getByRole("dialog") as HTMLElement;
    const dup = (Array.from(dlg.querySelectorAll("[role='button'], button")) as HTMLElement[])
      .find((b) => /lot_duplicate|aria_duplicate/.test((b.textContent || "") + (b.getAttribute("aria-label") || "")));
    expect(dup, "the Dupliquer button cannot be found").toBeTruthy();
    fireEvent.click(dup!);
    expect(onDuplicate).toHaveBeenCalledTimes(1);
    expect(onDelete).not.toHaveBeenCalled();
  });
});

// The user's rule (29 Dec 2026): a tobacco created without a weight ASKS for
// it. `addTobacco` leaves `starterLotAsk`; this component opens the lot form
// on the starter lot, fills THAT lot on save and leaves it alone on close.
describe("CuratorStarterLotAsk — the weight asked after a tobacco is created", () => {
  const starter = mkLot({ id: "S1", uid: "u-s1", weightG: "", weightInitial: "", boxNumber: "4", datePurchased: "2026-12-29" });
  const tob = mkTob({ id: 9, brand: "Brackwater", name: "Duskfall", lots: [starter] });
  const buttonNamed = (label: string) => Array.from(document.querySelectorAll("[role='button'], button"))
    .find(b => (b.textContent || "").trim() === label) as HTMLElement | undefined;

  it("renders nothing while no tobacco is waiting for its weight", () => {
    const { container } = renderWithCtx(<CuratorStarterLotAsk />, { starterLotAsk: null });
    expect(container.querySelector("[role='dialog']")).toBeNull();
  });

  it("opens the lot form, which names the tobacco (no fiche is behind it)", () => {
    renderWithCtx(<CuratorStarterLotAsk />, { starterLotAsk: { tobacco: tob, lot: starter } });
    const dialog = document.querySelector("[role='dialog']");
    expect(dialog).toBeTruthy();
    expect(dialog!.textContent).toContain("Brackwater");
    expect(dialog!.textContent).toContain("Duskfall");
  });

  it("saving fills the STARTER lot (same id, same uid) and clears the request", () => {
    const updateLotInTobacco = vi.fn();
    const addLotToTobacco = vi.fn();
    const setStarterLotAsk = vi.fn();
    const setDetail = vi.fn();
    renderWithCtx(<CuratorStarterLotAsk />, {
      starterLotAsk: { tobacco: tob, lot: starter }, setStarterLotAsk,
      updateLotInTobacco, addLotToTobacco, setDetail, detail: null,
    });
    fireEvent.click(buttonNamed("btn_add")!);
    expect(updateLotInTobacco).toHaveBeenCalledTimes(1);
    const call = updateLotInTobacco.mock.calls[0]!;
    expect(call[0]).toBe(9);
    expect(call[1]).toBe("S1");
    expect(call[2].uid).toBe("u-s1");
    // The form's own prefill, a figure the user had in front of them.
    expect(call[2].weightG).toBe("50");
    // The starter lot's number and purchase date are kept.
    expect(call[2].boxNumber).toBe("4");
    expect(call[2].datePurchased).toBe("2026-12-29");
    // One lot asked for: nothing is ADDED beside the starter.
    expect(addLotToTobacco).not.toHaveBeenCalled();
    expect(setStarterLotAsk).toHaveBeenCalledWith(null);
    // The lot writers open the fiche as a side effect; with none open before,
    // it is closed again so the user stays where they were.
    expect(setDetail).toHaveBeenCalledWith(null);
  });

  it("closing asks nothing more and writes nothing: the lot stays unweighed", () => {
    const updateLotInTobacco = vi.fn();
    const setStarterLotAsk = vi.fn();
    renderWithCtx(<CuratorStarterLotAsk />, {
      starterLotAsk: { tobacco: tob, lot: starter }, setStarterLotAsk, updateLotInTobacco,
    });
    const closeBtn = document.querySelector("[role='dialog'] [aria-label='btn_close']") as HTMLElement | null;
    expect(closeBtn, "the form has a close button").toBeTruthy();
    fireEvent.click(closeBtn!);
    expect(setStarterLotAsk).toHaveBeenCalledWith(null);
    expect(updateLotInTobacco).not.toHaveBeenCalled();
  });

  // The save that created the tobacco held the iOS Drive re-sign-in back
  // while this question was up (it navigates the page away, and the question
  // with it). Whichever way the question ends, the re-sign-in is offered
  // again — AFTER the request is cleared, or it would be held back once more.
  it("answered or closed, the held iOS re-sign-in is offered again, after the request is cleared", () => {
    for (const how of ["close", "save"] as const) {
      const order: string[] = [];
      const setStarterLotAsk = vi.fn(() => { order.push("cleared"); });
      const triggerIosAutosaveReauth = vi.fn(() => { order.push("reauth"); });
      const { unmount } = renderWithCtx(<CuratorStarterLotAsk />, {
        starterLotAsk: { tobacco: tob, lot: starter }, setStarterLotAsk, triggerIosAutosaveReauth,
        updateLotInTobacco: vi.fn(), addLotToTobacco: vi.fn(), setDetail: vi.fn(), detail: null,
      });
      if (how === "close") {
        fireEvent.click(document.querySelector("[role='dialog'] [aria-label='btn_close']") as HTMLElement);
      } else {
        fireEvent.click(buttonNamed("btn_add")!);
      }
      expect(order, how).toEqual(["cleared", "reauth"]);
      unmount();
    }
  });

  it("the form does not reset when the app re-renders around it", () => {
    const ask = { tobacco: tob, lot: starter };
    // A host that hands down a NEW ctx object on demand, with the same
    // request in it: a tasting ticking, a cloud status moving.
    function Host() {
      const base = useAppCtx();
      const [tick, setTick] = useState(0);
      return (
        <AppCtx.Provider value={{ ...base } as any}>
          <button data-testid="tick" onClick={() => setTick(tick + 1)}>{tick}</button>
          <CuratorStarterLotAsk />
        </AppCtx.Provider>
      );
    }
    renderWithCtx(<Host />, { starterLotAsk: ask });
    const weightField = () => Array.from(document.querySelectorAll("[role='dialog'] input"))
      .find(i => ["50", "100"].includes((i as HTMLInputElement).value)) as HTMLInputElement | undefined;
    expect(weightField(), "the weight field, prefilled").toBeTruthy();
    fireEvent.change(weightField()!, { target: { value: "100" } });
    expect(weightField()!.value).toBe("100");
    fireEvent.click(document.querySelector("[data-testid='tick']")!);
    expect(weightField()!.value).toBe("100");
  });
});
