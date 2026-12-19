/**
 * THE AGE CURVE'S FAMILY CHIPS REALLY DO NARROW IT.
 *
 * `computeAgingSweetSpot` takes an optional `category` — « les familles
 * vieillissent très différemment, donc une courbe globale moyenne des
 * comportements contradictoires » (families age very differently, so a global
 * curve averages contradictory behaviours) — and `stats.test.ts` covers that
 * parameter. What nothing guarded is that the VIEW passes it: PROBED, removing
 * the argument at the call site left the 81 cases of `StatsView.test.tsx` +
 * `stats.test.ts` entirely green.
 *
 * The consequence is a DEAD CONTROL: the chip lights up, the curve does not
 * move. This repository has already paid for that shape on the accessories'
 * collection chip, where it was worse than inert because the control claimed
 * to have filtered.
 *
 * WHY A SEPARATE FILE, AND WHY WE ASSERT THE CALL. A first version asserted
 * the rendered TEXT before/after the click and stayed red for an unrelated
 * reason: with lots all of the same age, `computeAgingSweetSpot` returns its
 * diagnostic empty state on BOTH sides, so the narrowing existed and was not
 * observable. The gap here is a WIRING gap, and the call is the right level
 * to pin it — as for `navToInvByRating` two cases further on. The module is
 * mocked, hence the separate file: the 17 other cases of `StatsView.test.tsx`
 * must keep seeing the real module.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent } from "@testing-library/react";
import { renderWithCtx } from "../viewTestUtils";

const spyAging = vi.fn();

vi.mock("../../utils/stats.ts", async (importOriginal) => {
  const vrai = await importOriginal<typeof import("../../utils/stats.ts")>();
  return {
    ...vrai,
    computeAgingSweetSpot: (...args: any[]) => {
      spyAging(...args);
      return (vrai.computeAgingSweetSpot as any)(...args);
    },
  };
});

const { CuratorStatsView } = await import("../../views/curator/StatsView");

const jour = (d: number) => new Date(Date.now() - d * 86400000).toISOString().slice(0, 10);

const tobaccos = [
  { id: 1, brand: "M1", name: "Anglais A", category: "Anglais", rating: 4,
    lots: [{ id: 11, status: "jar", weightG: "40", datePurchased: jour(1500) }] },
  { id: 2, brand: "M2", name: "Burley B", category: "Burley", rating: 4,
    lots: [{ id: 22, status: "jar", weightG: "40", datePurchased: jour(400) }] },
];
const sessions = [
  { id: 1, tobaccoId: 1, pipeId: 1, date: jour(10), duration: "30", rating: 5, weightG: "3", lotId: "11" },
  { id: 2, tobaccoId: 1, pipeId: 1, date: jour(11), duration: "30", rating: 5, weightG: "3", lotId: "11" },
  { id: 3, tobaccoId: 2, pipeId: 1, date: jour(12), duration: "30", rating: 2, weightG: "3", lotId: "22" },
  { id: 4, tobaccoId: 2, pipeId: 1, date: jour(13), duration: "30", rating: 2, weightG: "3", lotId: "22" },
];

function rendre() {
  return renderWithCtx(<CuratorStatsView />, {
    view: "stats",
    chartData: { catW: [["Anglais", 200]], monthW: [], ratings: [], topT: [], topP: [] },
    data: {
      tobaccos,
      pipes: [{ id: 1, name: "P", status: "active" }],
      accessories: [], sessions, wishlist: [],
    },
  });
}

/** The category passed to the engine on the last call. */
function derniereCategorie(): unknown {
  const c = spyAging.mock.calls;
  return c.length ? c[c.length - 1]![2] : undefined;
}

beforeEach(() => { spyAging.mockClear(); });

describe("StatsView — the age curve follows the chosen family", () => {
  it("NON-VACUITY: the engine is called on render, and with no family at first", () => {
    // Without this case, the next one could pass on a view that never calls
    // the engine — the « la famille est transmise » (the family is passed on)
    // assertion would be satisfied by the absence of any call.
    rendre();
    expect(spyAging.mock.calls.length, "the engine must be called").toBeGreaterThan(0);
    expect(derniereCategorie(), "no family chosen on first render").toBe("");
  });

  it("THE DEFECT: tapping a family PASSES it to the engine", () => {
    const { getAllByRole } = rendre();
    const puce = getAllByRole("button").find(
      (b) => (b.textContent || "").trim() === "Burley",
    );
    expect(puce, "the « Burley » family chip must be rendered").toBeTruthy();
    fireEvent.click(puce!);
    expect(derniereCategorie()).toBe("Burley");
  });

  it("« Tous » resets the curve to global", () => {
    // The counter-case: a hand-off that could not go back would leave the user
    // stuck in the last family tapped.
    const { getAllByRole } = rendre();
    const boutons = () => getAllByRole("button");
    const burley = boutons().find((b) => (b.textContent || "").trim() === "Burley");
    fireEvent.click(burley!);
    expect(derniereCategorie()).toBe("Burley");
    const tous = boutons().find((b) => (b.textContent || "").trim() === "f_all");
    expect(tous, "the « Tous » chip must be rendered").toBeTruthy();
    fireEvent.click(tous!);
    expect(derniereCategorie()).toBe("");
  });
});
