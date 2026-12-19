// shopping.ts — the "Liste de courses" engine. Pure, like
// computeWatchlist: derives, at render time, an actionable shopping list from
// data the app already holds. Two sources:
//   • restock — OWNED tobaccos, for one of three reasons (`shoppingReason`):
//               « manual »  put on the list by hand from the fiche (`toBuy`);
//               « low »     running low (active weight ≤ threshold) and not
//                           marked « à ne pas reprendre » (rebuy !== false) nor
//                           « plus disponible » (discontinued);
//               « out »     used up — every lot finished — AND marked
//                           « À reprendre » (rebuy === true), not discontinued.
//               The "buy more of what you love before it runs out" list.
//   • wishes  — the wishlist (things you want to try).
// Each item carries a stable `key` ("restock:<id>" / "wish:<id>") so the view
// can persist a "got it" checkbox per row. Sorted brand → name within each
// group. Tested in shopping.test.ts.

import { safeNonNeg } from "./stats.ts";

export interface ShoppingItem {
  key: string;
  kind: "restock" | "wish";
  id: string;
  brand: string;
  name: string;
  imageUrl?: string;
  /** restock → remaining active weight (rounded, user's unit); wish → 0. */
  value: number;
  /** restock only: why the tabac is on the list. */
  reason?: ShoppingReason;
  /** restock only: no active lot left (every lot finished) — shown « épuisé ». */
  soldOut?: boolean;
}
export type ShoppingReason = "manual" | "low" | "out";
export interface ShoppingList {
  restock: ShoppingItem[];
  wishes: ShoppingItem[];
}

function byBrandThenName(a: ShoppingItem, b: ShoppingItem): number {
  return String(a.brand || "").localeCompare(String(b.brand || ""))
    || String(a.name || "").localeCompare(String(b.name || ""));
}

// Active (non-finished, non-trashed) weight of a tobacco, in the
// user's display unit. Shared by the shopping list, the "Stock bas" inventory
// filter chip and its count so all three agree on one definition.
export function tobaccoActiveWeight(tob: any): number {
  if (!tob) return 0;
  return ((tob.lots || []) as any[]).reduce(function (sum: number, l: any) {
    if (!l || l.deletedAt || l.status === "finished") return sum;
    return sum + safeNonNeg(l.weightG);
  }, 0);
}
export function isLowStock(tob: any, threshold: number): boolean {
  var w = tobaccoActiveWeight(tob);
  return w > 0 && w <= threshold;
}

/** « Épuisé » — the tabac HAD lots and every live one is finished. The SAME
 *  predicate as the inventory's « Épuisé » chip (`countActive === 0 &&
 *  lots.length > 0`), written against soft-deleted lots too because this
 *  module may be handed the raw cellar. A tabac with NO lot is « sans lot »,
 *  incomplete data, not something you finished. */
export function isUsedUp(tob: any): boolean {
  if (!tob) return false;
  var live = ((tob.lots || []) as any[]).filter(function (l: any) { return l && !l.deletedAt; });
  return live.length > 0 && live.every(function (l: any) { return l.status === "finished"; });
}

/** Why a tabac sits under « À racheter », or null when it does not. ONE
 *  definition for the list, its badge count and the fiche's shopping control —
 *  the fiche must never say « dans la liste » about a row the list leaves out.
 *
 *  Order matters. A manual add wins over everything, `rebuy === false`
 *  included: it is the later, explicit act. A used-up tabac needs an explicit
 *  « À reprendre » (`rebuy === true`) — merely undecided would put every blend
 *  ever finished on the list, which for a long-standing cellar is dozens. */
export function shoppingReason(tob: any, threshold: number): ShoppingReason | null {
  if (!tob || tob.deletedAt) return null;
  if (tob.toBuy === true) return "manual";
  if (tob.rebuy === false) return null;
  // « Plus disponible à l'achat »: low or used up, it cannot be bought back.
  if (tob.discontinued === true) return null;
  if (isLowStock(tob, threshold)) return "low";
  if (tob.rebuy === true && isUsedUp(tob)) return "out";
  return null;
}

/** The low-stock threshold fallback values, PER DISPLAY UNIT.
 *
 *  25 g ≈ 0.88 oz: the ounce fallback is rounded to 0.9, which is the
 *  historical value — do not « correct » it to 0.88, it is shown in a field
 *  the user edits and a round number is better there than an exact
 *  conversion. */
export var LOW_STOCK_DEFAULT_G = 25;
export var LOW_STOCK_DEFAULT_OZ = 0.9;

/** THE effective low-stock threshold, from the stored preference.
 *
 *  THE EXPRESSION EXISTED IN FIVE COPIES — `App.tsx`, `HomeViewV2`,
 *  `InventoryListView` (twice) and `ShoppingModal` — all written
 *  `parseFloat(watchLowWeight) || (weightUnit === "oz" ? 0.9 : 25)`. They
 *  agreed, which is precisely what makes the class dangerous: nothing flags
 *  a copy that drifts, and the « Stock bas » chip, its counter, the shopping
 *  list and the Home's « À surveiller » section would then select different
 *  sets while claiming to name the same one. It is the duplication this repo
 *  has already paid for on the collections predicate (four copies), on
 *  `FAMILY_AGING_MAX` and on `CATS`.
 *
 *  THE `|| ` IS KEPT, AND DELIBERATELY: the preference is a hand-typed
 *  string, so `parseFloat` returns `NaN` on an empty or unreadable value, and
 *  **zero must also fall back** — a threshold of 0 would mean `isLowStock`
 *  (which requires `w > 0 && w <= threshold`) NEVER selects anything again,
 *  i.e. a chip that disappears without anyone knowing why. A `?? ` or an
 *  `isFinite` test would let the 0 through. A NEGATIVE value falls back too,
 *  for the same reason. */
export function lowStockThreshold(stored: any, weightUnit: string): number {
  var n = parseFloat(String(stored));
  if (isFinite(n) && n > 0) return n;
  return weightUnit === "oz" ? LOW_STOCK_DEFAULT_OZ : LOW_STOCK_DEFAULT_G;
}

export function computeShoppingList(
  tobaccos: any[] | null | undefined,
  wishlist: any[] | null | undefined,
  opts?: { lowWeightThreshold?: number },
): ShoppingList {
  var lowThreshold = (opts && opts.lowWeightThreshold) || 50;

  var restock: ShoppingItem[] = [];
  (tobaccos || []).forEach(function (t: any) {
    if (!t || t.deletedAt || t.id === undefined || t.id === null) return;
    var reason = shoppingReason(t, lowThreshold);
    if (!reason) return;
    var totalActive = tobaccoActiveWeight(t);
    restock.push({
      key: "restock:" + String(t.id),
      kind: "restock",
      id: String(t.id),
      brand: String(t.brand || ""),
      name: String(t.name || ""),
      ...(t.imageUrl ? { imageUrl: String(t.imageUrl) } : {}),
      value: Math.round(totalActive * 100) / 100, // 2 dp: the ounce grid
      reason: reason,
      soldOut: isUsedUp(t),
    });
  });

  var wishes: ShoppingItem[] = [];
  (wishlist || []).forEach(function (w: any) {
    if (!w || w.deletedAt || w.id === undefined || w.id === null) return;
    wishes.push({
      key: "wish:" + String(w.id),
      kind: "wish",
      id: String(w.id),
      brand: String(w.brand || ""),
      name: String(w.name || ""),
      ...(w.imageUrl ? { imageUrl: String(w.imageUrl) } : {}),
      value: 0,
    });
  });

  restock.sort(byBrandThenName);
  wishes.sort(byBrandThenName);
  return { restock: restock, wishes: wishes };
}

// Total number of shopping rows (for the badge on the cart icon).
export function shoppingCount(list: ShoppingList | null | undefined): number {
  if (!list) return 0;
  return (list.restock ? list.restock.length : 0) + (list.wishes ? list.wishes.length : 0);
}
