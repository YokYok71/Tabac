/**
 * THE UNSAVED-CHANGES GUARD WAS WIRED BY NOTHING.
 *
 * `useUnsavedFormGuard` has its own suite (`useUnsavedFormGuard.test.tsx`) and
 * it covers it well: the snapshot taken on entry, the JSON comparison, the
 * latest-value refs. What nothing covered were its FIVE CALL SITES — the shape
 * this repository keeps paying for (`chooseAutoSaveTarget`,
 * `reDeductRestoredSessions`, `findParityGaps`): a rule proven where it is
 * DEFINED and not guarded where it is CALLED.
 *
 * MEASURED, each probe run against the WHOLE SUITE (5818 cases):
 *
 *   guard DISARMED on PipeFormView         → 5818 green
 *   guard DISARMED on TobaccoFormView      → 5818 green
 *   `submit` and `cancel` SWAPPED          → 5818 green
 *
 * The consequences, in the order they hurt. Disarmed, a modified form is left
 * with a system back gesture **without a word**: the input is silently lost,
 * and that is precisely the defect this hook was written to prevent. Swapped,
 * it is worse — the modal does open, but its « Enregistrer » button calls
 * `cancel` and DISCARDS the input, while « Quitter sans enregistrer » saves
 * it. A user who answers the question correctly loses their work.
 *
 * No invariant can see this: both outcomes produce valid data. Only the
 * WIRING tells the two apart.
 *
 * THIS FILE DRIVES THE REAL VIEWS and inspects what they hand to
 * `ctx.setFormGuard` — it is the only point where the agreement between the
 * view and the hook is observable.
 */

import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, act } from "@testing-library/react";
import { renderWithCtx } from "../viewTestUtils";
import { AppCtx } from "../../AppContext";
import { CuratorTobaccoFormView } from "../../views/curator/TobaccoFormView";
import { CuratorPipeFormView } from "../../views/curator/PipeFormView";
import { CuratorAccessoryFormView } from "../../views/curator/AccessoryFormView";

/** Each form: the view, the view key in ADD mode, the context keys the view
 *  destructures (they do NOT carry the name the view gives them internally —
 *  `TobaccoFormView` reads `form`, `PipeFormView` reads `pipeForm`), and the
 *  expected write action. Checked in the source before being written here: a
 *  misnamed context yields NOTHING, and three cases have already accused the
 *  code when the fault lay with the reader. */
/** The few keys that `renderWithCtx` provides by default and that the views
 *  need. The stateful harness below provides its own Provider, so it must
 *  carry them itself. */
const BASE_CTX = {
  t: (k: string) => k, xl: (v: string) => v, lang: "fr",
  weightUnit: "g", lengthUnit: "mm", dateFormat: "fr", currencySymbol: "\u20ac",
};

const FORMULAIRES = [
  {
    formName: "tabac",
    View: CuratorTobaccoFormView,
    view: "addT",
    formKey: "form", setFormKey: "setForm",
    addKey: "addTobacco",
    base: { name: "", brand: "", category: "", cut: "", blend: "", lots: [] },
    edit: { name: "Foxtrot" },
  },
  {
    formName: "pipe",
    View: CuratorPipeFormView,
    view: "addP",
    formKey: "pipeForm", setFormKey: "setPipeForm",
    addKey: "addPipe",
    base: { name: "", brand: "", shape: "", status: "active" },
    edit: { name: "Corvane" },
  },
  {
    formName: "accessoire",
    View: CuratorAccessoryFormView,
    view: "addA",
    formKey: "accForm", setFormKey: "setAccForm",
    addKey: "addAccessory",
    base: { name: "", brand: "", type: "", status: "active" },
    edit: { name: "Aldwych" },
  },
] as const;

function mounted(f: (typeof FORMULAIRES)[number], form: any) {
  const setFormGuard = vi.fn();
  const write = vi.fn();
  const nav = vi.fn();
  const ctx: Record<string, any> = {
    view: f.view,
    setFormGuard,
    nav,
    [f.formKey]: form,
    [f.setFormKey]: vi.fn(),
    [f.addKey]: write,
    data: { tobaccos: [], pipes: [], accessories: [], wishlist: [], sessions: [] },
  };
  const r = renderWithCtx(<f.View />, ctx);
  return { setFormGuard, write, nav, r };
}

/** The last guard handed to the context (the hook re-registers it on every
 *  activation). */
function lastGuard(setFormGuard: ReturnType<typeof vi.fn>) {
  const armed = setFormGuard.mock.calls.filter((c) => c[0]);
  return armed.length ? armed[armed.length - 1]![0] : null;
}

describe("every form hands a guard to the context", () => {
  for (const f of FORMULAIRES) {
    it(`${f.formName} — the guard is REGISTERED in add mode`, () => {
      // The probe that motivated this file: `useUnsavedFormGuard(false, …)` on
      // any of these views left the whole suite green, and a modified form was
      // then left without a word.
      const { setFormGuard } = mounted(f, { ...f.base });
      const g = lastGuard(setFormGuard);
      expect(g, `${f.formName}: no guard registered`).toBeTruthy();
      expect(typeof g.isDirty).toBe("function");
      expect(typeof g.onSave).toBe("function");
      expect(typeof g.onDiscard).toBe("function");
    });

    it(`${f.formName} — onSave SAVES, onDiscard does not save`, () => {
      // The `submit`/`cancel` swap is the costliest defect of the three: the
      // modal opens, the user answers « Enregistrer », and the input is
      // discarded. Both halves are required, otherwise a wiring that calls the
      // write on BOTH sides would pass the first.
      const a = mounted(f, { ...f.base, ...f.edit });
      lastGuard(a.setFormGuard).onSave();
      expect(a.write, `${f.formName}: onSave did not save`).toHaveBeenCalled();

      const b = mounted(f, { ...f.base, ...f.edit });
      lastGuard(b.setFormGuard).onDiscard();
      expect(b.write, `${f.formName}: onDiscard SAVED — submit and cancel are swapped`)
        .not.toHaveBeenCalled();
    });

    it(`${f.formName} — isDirty is FALSE on entry and TRUE after input`, () => {
      // Both halves are required, and that is the point: an ALWAYS dirty
      // guard makes the user confirm leaving a form nobody touched — one then
      // learns to tap « Quitter » without reading, and the guard becomes worse
      // than absent — while a NEVER dirty guard asks nothing at all.
      //
      // MY FIRST VERSION OF THIS CASE WAS HOLLOW: it asserted
      // `typeof isDirty() === "boolean"`, satisfied by anything. In a file
      // whose subject IS the hollow test, that was the mistake not to make. A
      // STATEFUL harness is needed, because the snapshot is taken on ENTRY:
      // mounting directly on a modified value does not give a « dirty » form,
      // only a pre-filled one.
      const setFormGuard = vi.fn();
      function Harness() {
        const [form, setForm] = React.useState<any>({ ...f.base });
        const ctx: Record<string, any> = {
          view: f.view, setFormGuard, nav: vi.fn(),
          [f.formKey]: form, [f.setFormKey]: setForm,
          [f.addKey]: vi.fn(),
          data: { tobaccos: [], pipes: [], accessories: [], wishlist: [], sessions: [] },
        };
        return (
          <AppCtx.Provider value={{ ...BASE_CTX, ...ctx } as any}>
            <button data-saisir onClick={() => setForm((p: any) => ({ ...p, ...f.edit }))} />
            <f.View />
          </AppCtx.Provider>
        );
      }
      const { container } = render(<Harness />);

      const before = lastGuard(setFormGuard);
      expect(before, `${f.formName}: no guard`).toBeTruthy();
      expect(before.isDirty(), `${f.formName}: dirty before any input`).toBe(false);

      // A REAL change to the working copy, through the path the view itself
      // takes (`setForm`), followed by the render React makes of it.
      act(() => { (container.querySelector("[data-saisir]") as HTMLElement).click(); });

      expect(
        lastGuard(setFormGuard).isDirty(),
        `${f.formName}: input did not make the form dirty — it would be left without a word`,
      ).toBe(true);
    });
  }
});
