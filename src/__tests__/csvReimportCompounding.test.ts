/**
 * MEASUREMENT: does a CSV re-import compound on a cellar ALREADY holding
 * duplicates?
 *
 * `docs/history.md` carried this residual, stated and never measured: « CSV
 * re-import compounds on a cellar that already holds two same-name rows
 * (28/300, announced each time but the recap does not convey that repeating
 * multiplies) ». It survived several builds because it requires a real
 * import against a 300-row cellar — which no amount of review replaces.
 *
 * THE MECHANISM CAN BE NAMED BEFORE IT IS MEASURED, and that is what makes
 * the measurement readable rather than anecdotal:
 *   • the CSV carries NO `uid` (checked against the export columns — the file
 *     says so itself: « ni lot ni uid »), so every incoming record is
 *     anonymous as far as the merge is concerned;
 *   • `resolveMergeMatch` matches on `uid` first; without a uid it falls back
 *     to `brand|name`;
 *   • `mergeAmbiguousName` REFUSES that match as soon as the local cellar
 *     holds MORE THAN ONE record with that `brand|name` — an anonymous row
 *     cannot be attributed to either one, and picking at random would be
 *     worse.
 * So the record is added as NEW. The refusal is deliberate and correct; the
 * open question was how it COMPOUNDS over repeated imports.
 *
 * THE PIPELINE IS THE REAL ONE, with nothing simulated in between —
 * `buildCsvLines()` (the real export columns) → `parseTobaccoCsv()` (the real
 * parser) → `useImportConfirm` with `autoApply:"merge"`. That was the caveat I
 * had raised when proposing the measurement: a hand-written fixture would be
 * my reconstruction of the format, not the format.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useExportImport } from "../hooks/useExportImport";
import { useImportConfirm } from "../hooks/useImportConfirm";
import { parseTobaccoCsv } from "../utils/csvImport";
import { migrateData } from "../utils.ts";
import { INIT } from "../constants";
import { writeFileSync } from "node:fs";

beforeEach(() => { vi.clearAllMocks(); });

/** Invented vocabulary — no real brand in the fixtures. */
const HOUSES = ["Brackwater", "Halvorsen", "Vondel", "Aldwych", "Corvane", "Østergaard", "Marlow & Finch", "R.T. Mallow"];

function mkTobacco(i: number, uid: string, brand: string, name: string) {
  return {
    id: i, uid, brand, name,
    category: "Anglais", cut: "Ribbon", blend: "", force: "3", roomNote: "3",
    taste: "3", rating: "4", rebuy: true, tastingNotes: "", description: "",
    agingMax: "", imageUrl: "",
    lots: [{
      id: 1000 + i, uid: "lot-" + uid, status: "cellar",
      weightG: "50", weightInitial: "50", originalStatus: "cellar",
      datePurchased: "2024-03-15", dateProduction: "2022",
      boxNumber: String(i), storageLocation: "", price: "14.90",
      seller: "", sellerUrl: "", disposed: false,
    }],
  };
}

/**
 * A cellar of `total` records, `doubled` of which are engaged in PAIRS with
 * the same `brand|name` but distinct uids — exactly the "already diverged"
 * state the note describes (two devices having created the same record
 * separately, which `mergeRefusedByUid` refused to join).
 */
function makeCellar(total: number, doubled: number) {
  const tobaccos: any[] = [];
  let i = 1;
  for (let p = 0; p < doubled / 2; p++) {
    const brand = HOUSES[p % HOUSES.length]!;
    const name = "Twinned " + p;
    tobaccos.push(mkTobacco(i, "uid-a-" + p, brand, name)); i++;
    tobaccos.push(mkTobacco(i, "uid-b-" + p, brand, name)); i++;
  }
  while (tobaccos.length < total) {
    tobaccos.push(mkTobacco(i, "uid-u-" + i, HOUSES[i % HOUSES.length]!, "Unique " + i)); i++;
  }
  return { ...INIT, tobaccos, nxT: i, nxP: 1, nxJ: 1, nxW: 1, nxA: 1 };
}

function exportCsv(data: any): string {
  const { result } = renderHook(() => useExportImport({
    data, save: vi.fn(), withPhotos: (d: any) => Promise.resolve(d), nav: vi.fn(),
    t: (k: string) => k, excludeApiKey: false, apiKey: "", weightUnit: "g",
    lengthUnit: "mm", currencySymbol: "€", dateFormat: "fr", ageLabel: () => "",
    stageImport: vi.fn(),
  } as any));
  return result.current.buildCsvLines().join("\r\n");
}

/** One full export → parse → merge round. Returns the resulting cellar + the recap. */
function reimportOnce(cellar: any) {
  const parsed = parseTobaccoCsv(exportCsv(cellar));
  const save = vi.fn();
  let summary: any = null;
  const { result } = renderHook(() => useImportConfirm({
    data: cellar, save, migrateData, saveApiKey: vi.fn(), setImgLocal: vi.fn(),
    setImportModal: vi.fn(), nav: vi.fn(), t: (k: string) => k,
  } as any));
  act(() => {
    result.current.stageImport({ tobaccos: parsed.tobaccos }, "file", {
      autoApply: "merge", onMerged: (s: any) => { summary = s; },
    });
  });
  return { next: save.mock.calls[0]![0], summary, parsedCount: parsed.tobaccos.length };
}

describe("repeated CSV re-import onto a cellar that already has duplicates", () => {
  it("MEASUREMENT: three successive imports, 300 records of which 28 duplicated", () => {
    let cellar: any = makeCellar(300, 28);
    expect(cellar.tobaccos).toHaveLength(300);

    const trail: Array<{ pass: number; before: number; after: number; added: number; identity: number }> = [];
    for (let pass = 1; pass <= 3; pass++) {
      const before = cellar.tobaccos.length;
      const r = reimportOnce(cellar);
      cellar = r.next;
      trail.push({
        pass, before, after: cellar.tobaccos.length,
        added: cellar.tobaccos.length - before,
        identity: r.summary?.identityConflicts ?? 0,
      });
    }
    if (process.env["COMPOUND_TRAIL_OUT"]) {
      // Console output is suppressed by the run configuration, and the
      // MEASUREMENT is this test's product — not just its assertion. Written
      // on request, so the figure can be read and reported.
      writeFileSync(process.env["COMPOUND_TRAIL_OUT"]!, JSON.stringify(trail, null, 2));
    }

    // What the note claimed: every pass adds, and repeating multiplies.
    expect(trail[0]!.added).toBeGreaterThan(0);
    expect(trail[1]!.added).toBeGreaterThan(0);
    expect(trail[2]!.added).toBeGreaterThan(0);
  });

  it("CONTROL: a cellar WITHOUT duplicates does not compound", () => {
    // Without this half, the measurement above cannot tell "the pre-existing
    // duplicate is the cause" from "every CSV re-import adds".
    const cellar: any = makeCellar(300, 0);
    const before = cellar.tobaccos.length;
    const r1 = reimportOnce(cellar);
    const r2 = reimportOnce(r1.next);
    expect(r1.next.tobaccos.length).toBe(before);
    expect(r2.next.tobaccos.length).toBe(before);
  });
});

describe("why 14 and not 28", () => {
  it("the parser COLLAPSES rows by brand+name: 28 rows = 14 names", () => {
    // The note said « 28/300 ». 28 is the number of ROWS engaged in a
    // duplicate; they form 14 PAIRS, hence 14 distinct `brand|name`. Since
    // `parseTobaccoCsv` groups rows by name, the file yields 286 records, not
    // 300 — and it is one ambiguous record PER NAME that gets added, not one
    // per row. Hence 14 additions per pass. The distinction is not cosmetic:
    // it says growth follows the duplicated NAMES, not the records.
    const cellar = makeCellar(300, 28);
    const parsed = parseTobaccoCsv(exportCsv(cellar));
    expect(cellar.tobaccos).toHaveLength(300);
    expect(parsed.tobaccos).toHaveLength(286); // 272 unique + 14 twinned names
  });
});
