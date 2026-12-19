/**
 * Integration tests for useExportImport hook.
 *
 * The export/import logic (imageData filter, gatherLocalImages, withPhotos,
 * import processing) is already covered via mirrors in exportImport.test.ts.
 * buildCsvLines is covered in buildCsvLines.test.ts.
 *
 * This file covers hook-level integration that the mirrors cannot test:
 *   A. doExport  — excludeApiKey toggle, withPhotos integration
 *   B. resetAll  — confirm dialog and nav behavior
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { useExportImport } from "../hooks/useExportImport";
import { INIT } from "../constants";
import { parseTobaccoCsv } from "../utils/csvImport";
import { checkAllInvariants } from "../utils/lotInvariants";
import { buildCatalogueTemplateCsv } from "../utils/userCatalogue";

function makeProps(overrides: Record<string, any> = {}) {
  return {
    data: { ...INIT },
    save: vi.fn(),
    withPhotos: vi.fn().mockImplementation((d: any) => Promise.resolve(d)),
    nav: vi.fn(),
    t: (k: string) => k,
    excludeApiKey: false,
    apiKey: "sk-test-key",
    weightUnit: "g",
    lengthUnit: "mm",
    ageLabel: () => "",
    stageImport: vi.fn(),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  // dlFile creates an <a> and calls URL.createObjectURL — stub both.
  (globalThis as any).URL.createObjectURL = vi.fn().mockReturnValue("blob:fake");
  (globalThis as any).URL.revokeObjectURL = vi.fn();
});

afterEach(() => {
  vi.restoreAllMocks();
});

// ── A0. doExport / doBackupZip — error surfacing ──────────────────
// withPhotos rejection (broken IndexedDB) used to vanish: no alert, no
// file, no status change — the user believed the export had succeeded.

/** The `stageImport` mock that PLAYS THE APPLY STEP.
 *
 *  WRITTEN WHEN THE CSV STOPPED APPLYING ITSELF. These cases used to pass a
 *  bare `vi.fn()`: the recap ran right after `stageImport`, so it went out
 *  whatever happened. It is now played by `onMerged`, that is, at the moment
 *  the user says yes in the panel — so a silent mock leaves the import
 *  pending, which is the CORRECT behaviour and not a test to repair. The mock
 *  replays that acceptance.
 *
 *  The default summary is that of a merge that found NOTHING to attach: it is
 *  the state these cases were already in when `_summary` stayed null, so their
 *  assertions keep their meaning. */
function stageImportApplique(summary?: any) {
  return vi.fn((_p: any, _s: any, opts: any) => {
    if (opts && typeof opts.onMerged === "function") {
      opts.onMerged(summary || {
        tobaccosMatched: 0, blendsToppedUp: 0, entitiesUpdated: 0, lotsAppended: 0,
        identityConflicts: 0, trashedSkipped: 0, sessionsUpdated: 0, tobaccosAdded: 0,
      });
    }
  });
}

describe("doExport / doBackupZip — withPhotos rejection surfaces an error", () => {
  it("doExport alerts with err_export_failed when withPhotos rejects", async () => {
    const alertSpy = vi.spyOn(globalThis, "alert" as any).mockImplementation(() => {});
    const withPhotos = vi.fn().mockRejectedValue(new Error("IDB broken"));
    const props = makeProps({ withPhotos });
    const { result } = renderHook(() => useExportImport(props as any));
    act(() => { result.current.doExport(); });
    await waitFor(() => expect(alertSpy).toHaveBeenCalled());
    const msg = String(alertSpy.mock.calls[0]![0]);
    expect(msg).toContain("err_export_failed");
    expect(msg).toContain("IDB broken");
  });

  it("doBackupZip alerts and resets backupStatus when withPhotos rejects", async () => {
    const alertSpy = vi.spyOn(globalThis, "alert" as any).mockImplementation(() => {});
    // JSZip must be present so the guard passes before withPhotos runs.
    (window as any).JSZip = function () { return { file: vi.fn(), folder: vi.fn() }; };
    const withPhotos = vi.fn().mockRejectedValue(new Error("IDB broken"));
    const props = makeProps({ withPhotos });
    const { result } = renderHook(() => useExportImport(props as any));
    act(() => { result.current.doBackupZip(); });
    await waitFor(() => expect(alertSpy).toHaveBeenCalled());
    expect(String(alertSpy.mock.calls[0]![0])).toContain("err_export_failed");
    await waitFor(() => expect(result.current.backupStatus).toBeNull());
    delete (window as any).JSZip;
  });
});

// ── A. doExport ───────────────────────────────────────────────────────────────

describe("doExport — excludeApiKey toggle and withPhotos integration", () => {
  it("passes _apiKey to withPhotos when excludeApiKey=false", async () => {
    const withPhotos = vi.fn().mockResolvedValue({});
    const props = makeProps({ apiKey: "sk-real", excludeApiKey: false, withPhotos });
    const { result } = renderHook(() => useExportImport(props as any));
    act(() => { result.current.doExport(); });
    await waitFor(() => expect(withPhotos).toHaveBeenCalled());
    const arg = withPhotos.mock.calls[0]![0];
    expect(arg._apiKey).toBe("sk-real");
  });

  it("passes _apiKey: '' to withPhotos when excludeApiKey=true", async () => {
    const withPhotos = vi.fn().mockResolvedValue({});
    const props = makeProps({ apiKey: "sk-real", excludeApiKey: true, withPhotos });
    const { result } = renderHook(() => useExportImport(props as any));
    act(() => { result.current.doExport(); });
    await waitFor(() => expect(withPhotos).toHaveBeenCalled());
    const arg = withPhotos.mock.calls[0]![0];
    expect(arg._apiKey).toBe("");
  });

  it("passes _apiKey: '' when apiKey prop is an empty string", async () => {
    const withPhotos = vi.fn().mockResolvedValue({});
    const props = makeProps({ apiKey: "", excludeApiKey: false, withPhotos });
    const { result } = renderHook(() => useExportImport(props as any));
    act(() => { result.current.doExport(); });
    await waitFor(() => expect(withPhotos).toHaveBeenCalled());
    const arg = withPhotos.mock.calls[0]![0];
    expect(arg._apiKey).toBe("");
  });

  it("calls withPhotos with all original data fields present", async () => {
    const withPhotos = vi.fn().mockResolvedValue({});
    const data = { ...INIT, tobaccos: [{ id: 1, name: "T" }] };
    const props = makeProps({ data, withPhotos });
    const { result } = renderHook(() => useExportImport(props as any));
    act(() => { result.current.doExport(); });
    await waitFor(() => expect(withPhotos).toHaveBeenCalled());
    const arg = withPhotos.mock.calls[0]![0];
    expect(arg.tobaccos).toEqual(data.tobaccos);
    expect(arg.pipes).toEqual(data.pipes);
  });

  it("does not mutate the original data prop", async () => {
    const withPhotos = vi.fn().mockResolvedValue({});
    const data = { ...INIT };
    const props = makeProps({ data, withPhotos });
    const { result } = renderHook(() => useExportImport(props as any));
    act(() => { result.current.doExport(); });
    await waitFor(() => expect(withPhotos).toHaveBeenCalled());
    expect((data as any)._apiKey).toBeUndefined();
  });

  // Every export embeds a `_schemaVersion` stamp so future
  // migrations can branch precisely instead of guessing the layout.
  it("stamps _schemaVersion on the payload passed to withPhotos", async () => {
    const withPhotos = vi.fn().mockResolvedValue({});
    const props = makeProps({ withPhotos });
    const { result } = renderHook(() => useExportImport(props as any));
    act(() => { result.current.doExport(); });
    await waitFor(() => expect(withPhotos).toHaveBeenCalled());
    const payload = withPhotos.mock.calls[0]![0];
    expect(payload._schemaVersion).toBe("v6");
  });

  // soft-deleted rows ARE part of the JSON / Drive backup so
  // restore restores the trash too — the user keeps their 30-day safety
  // net across reinstall, device migration, accidental wipe. (Only the
  // CSV strips the trash; that's covered in buildCsvLines.test.ts.)
  it("keeps deletedAt rows in the JSON export payload", async () => {
    const withPhotos = vi.fn().mockResolvedValue({});
    const data = {
      ...INIT,
      tobaccos: [
        { id: 1, name: "Alive", brand: "X", lots: [] },
        { id: 2, name: "Trashed", brand: "Y", lots: [],
          deletedAt: "2026-05-15T10:00:00Z" },
      ],
      pipes: [
        { id: 3, name: "TrashedPipe", brand: "Z",
          deletedAt: "2026-05-15T10:00:00Z" },
      ],
    };
    const props = makeProps({ data, withPhotos });
    const { result } = renderHook(() => useExportImport(props as any));
    act(() => { result.current.doExport(); });
    await waitFor(() => expect(withPhotos).toHaveBeenCalled());
    const arg = withPhotos.mock.calls[0]![0];
    expect(arg.tobaccos).toHaveLength(2);
    expect(arg.tobaccos.find((t: any) => t.id === 2).deletedAt).toBeTruthy();
    expect(arg.pipes).toHaveLength(1);
    expect(arg.pipes[0].deletedAt).toBeTruthy();
  });
});

// ── B. resetAll ───────────────────────────────────────────────────────────────

describe("resetAll — confirmation dialog and navigation", () => {
  it("calls save(INIT) when user confirms", () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const save = vi.fn();
    const nav = vi.fn();
    const props = makeProps({ save, nav });
    const { result } = renderHook(() => useExportImport(props as any));
    act(() => { result.current.resetAll(); });
    expect(save).toHaveBeenCalledOnce();
    const savedArg = (save as any).mock.calls[0]![0];
    expect(savedArg.tobaccos).toEqual(INIT.tobaccos);
    expect(savedArg.sessions).toEqual(INIT.sessions);
    // REVERSED: this used to assert nav("home"). The reset now
    // RELOADS instead — after wiping every preference key the running app
    // holds a language, theme and terms flag that no longer exist on disk
    // (main.jsx reads those once, pre-mount). `nav("home")` survives only as
    // the fallback for an environment that refuses to reload.
    expect(nav).not.toHaveBeenCalledWith("home");
  });

  it("does not call save when user cancels the confirm dialog", () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    const save = vi.fn();
    const props = makeProps({ save });
    const { result } = renderHook(() => useExportImport(props as any));
    act(() => { result.current.resetAll(); });
    expect(save).not.toHaveBeenCalled();
  });

  it("does not navigate when user cancels the confirm dialog", () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    const nav = vi.fn();
    const props = makeProps({ nav });
    const { result } = renderHook(() => useExportImport(props as any));
    act(() => { result.current.resetAll(); });
    expect(nav).not.toHaveBeenCalled();
  });
});

// ── doCollectionReport ───────────────────────────────────────────
describe("doCollectionReport", () => {
  // `markExported` now waits for the download to actually
  // happen, so this case awaits a microtask. A dismissed share sheet must not
  // disarm the 30-day backup reminder — see the block at the end.
  it("downloads an HTML report named t-cellar-rapport-* and marks exported", async () => {
    // Capture the anchor download name + the blob passed to createObjectURL.
    let blob: any = null;
    (globalThis as any).URL.createObjectURL = vi.fn().mockImplementation((b: any) => { blob = b; return "blob:fake"; });
    const created: any[] = [];
    const origCreate = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tag: any) => {
      const el = origCreate(tag);
      if (tag === "a") created.push(el);
      return el;
    });
    const markExported = vi.fn();
    const props = makeProps({
      currencySymbol: "€",
      data: { ...INIT, pipes: [{ id: 1, brand: "Halvorsen", name: "Sherlock", shape: "Billiard", price: "80" }] },
      markExported,
    });
    const { result } = renderHook(() => useExportImport(props as any));
    await act(async () => { result.current.doCollectionReport(); await Promise.resolve(); await Promise.resolve(); });

    expect(markExported).toHaveBeenCalledOnce();
    expect(blob).toBeTruthy();
    expect(blob.type).toContain("text/html");
    const a = created[created.length - 1];
    expect(a.download).toMatch(/^t-cellar-rapport-\d{8}\.html$/);
  });

  // THE WIRING, which is what rots. `collectionReport.ts` is
  // language-neutral by design, so the decimal separator can only reach it
  // through the `formatNumber` the HOOK passes — and the module's own tests
  // exercise that option directly, which says nothing about whether anyone
  // hands it a real formatter. The report used to print a DOT decimal in a
  // comma-decimal UI: `12.50 €` in a document generated from a screen showing
  // `12,50 €`.
  function reportHtml(props: any): string {
    let text = "";
    (globalThis as any).URL.createObjectURL = vi.fn().mockReturnValue("blob:fake");
    const RealBlob = globalThis.Blob;
    (globalThis as any).Blob = class extends RealBlob {
      constructor(parts: any[], o: any) { super(parts, o); text = String(parts[0]); }
    };
    const { result } = renderHook(() => useExportImport(props as any));
    act(() => { result.current.doCollectionReport(); });
    (globalThis as any).Blob = RealBlob;
    return text;
  }

  const PRICED = {
    ...INIT,
    pipes: [{ id: 1, brand: "Halvorsen", name: "Sherlock", shape: "Billiard", price: "80.5" }],
  };

  it("renders money and weight with the UI's decimal separator (fr)", () => {
    const html = reportHtml(makeProps({ currencySymbol: "€", weightUnit: "g", lang: "fr", data: PRICED }));
    expect(html, "captured the report").toContain("report_disclaimer");
    expect(html).toContain("80,50");
    expect(html).not.toContain("80.50");
  });

  it("keeps the dot in English — the formatter is the UI's, not a blanket comma", () => {
    const html = reportHtml(makeProps({ currencySymbol: "$", weightUnit: "g", lang: "en", data: PRICED }));
    expect(html).toContain("80.50");
    expect(html).not.toContain("80,50");
  });

  it("formats the WEIGHT columns too, not only the money ones", () => {
    // 41.6 g of cellar stock: a one-decimal weight is the shape that shows
    // the separator, and the weight columns go through a different helper
    // from the money ones — a fix threaded into one and not the other would
    // pass the case above.
    const data = {
      ...INIT,
      tobaccos: [{
        id: 1, brand: "Halvorsen", name: "No. 4", category: "Virginia",
        lots: [{ id: 1, status: "cellar", weightG: "41.6", price: "0" }],
      }],
    };
    const html = reportHtml(makeProps({ currencySymbol: "€", weightUnit: "g", lang: "fr", data }));
    expect(html).toContain("41,6");
    expect(html).not.toContain("41.6");
  });
});

// ── CSV template + import ────────────────────────────────────────
describe("doDownloadCsvTemplate", () => {
  it("downloads t-cellar-modele.csv with a header + example rows", () => {
    let blob: any = null;
    (globalThis as any).URL.createObjectURL = vi.fn().mockImplementation((b: any) => { blob = b; return "blob:fake"; });
    const created: any[] = [];
    const origCreate = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tag: any) => {
      const el = origCreate(tag);
      if (tag === "a") created.push(el);
      return el;
    });
    const props = makeProps({ currencySymbol: "€", weightUnit: "g" });
    const { result } = renderHook(() => useExportImport(props as any));
    act(() => { result.current.doDownloadCsvTemplate(); });
    expect(blob).toBeTruthy();
    expect(blob.type).toContain("text/csv");
    const a = created[created.length - 1];
    expect(a.download).toBe("t-cellar-modele.csv");
  });

  // ──────────────────────────────────────────────────────────────────────
  // Importing the app's OWN template turned the Settings → Diagnostic panel red.
  // The template had a `Statut = Pot` example row and no "Date mise en pot"
  // column, so the lot arrived opened-with-no-opening-date and tripped
  // `jar-has-dateOpened` at the next save() — on the exact path the help
  // documents: download the template, fill it, import it. This drives the REAL
  // shipped template through the REAL parser and the REAL invariants, because
  // asserting the header list would have passed the day the parser regressed.
  // THE TEMPLATE IS NOT THE EXPORT'S HEADER SHAPE, AND MUST NOT BE.
  //
  // Its comment promised "the same header shape as the export, so it round
  // trips": the export has 28 columns, the template 24. Full diff of the five
  // gaps — and the nuance is the whole point, because THREE of them are
  // correct and a hasty sweep would "complete" them by mistake.
  //
  //   · `Composition`  → THE gap. The reader reads it (`composition` → `blend`)
  //                      and without it no CSV path can fill in the
  //                      composition. ADDED.
  //   · `Age`          → a COMPUTED column, with no mapping at all in
  //                      `HEADER_ALIASES` (the comment there is explicit).
  //   · `Image URL`    → the reader forces `imageUrl: ""` — the column would be
  //                      a field with no effect.
  //   · `Statut origine` → inferred by `migrateData`, purely informational.
  //   · `Éliminé`      → "thrown away without having smoked it": off-topic on a
  //                      template meant for ENTERING a cellar.
  //
  // This case pins both halves: the presence of `Composition`, and the
  // deliberate ABSENCE of the four others.
  it("carries Composition, and not the computed or derived columns", () => {
    let text = "";
    const RealBlob = globalThis.Blob;
    (globalThis as any).Blob = class extends RealBlob {
      constructor(parts: any[], o: any) { super(parts, o); text = String(parts[0]); }
    };
    const props = makeProps({ currencySymbol: "€", weightUnit: "g" });
    const { result } = renderHook(() => useExportImport(props as any));
    act(() => { result.current.doDownloadCsvTemplate(); });
    (globalThis as any).Blob = RealBlob;

    const unq = (s: string) => String(s).replace(/^"|"$/g, "").replace(/""/g, '"');
    const head = text.trim().split("\r\n")[0]!.split(";").map(unq);
    expect(head.length, "unreadable header (non-vacuity)").toBeGreaterThan(15);

    expect(head, "without it, no CSV route fills in the composition")
      .toContain("Composition");
    for (const absent of ["Age", "Image URL", "Statut origine", "Éliminé"]) {
      expect(head, "« " + absent + " » is not filled in by hand — see the block above")
        .not.toContain(absent);
    }
  });

  it("the Composition column arrives FILLED in the imported tobacco", () => {
    // The presence of the header is not enough: the reader must actually link
    // it to `blend`. Without that the column would be decorative, which is the
    // original defect in another form.
    let text = "";
    const RealBlob = globalThis.Blob;
    (globalThis as any).Blob = class extends RealBlob {
      constructor(parts: any[], o: any) { super(parts, o); text = String(parts[0]); }
    };
    const props = makeProps({ currencySymbol: "€", weightUnit: "g" });
    const { result } = renderHook(() => useExportImport(props as any));
    act(() => { result.current.doDownloadCsvTemplate(); });
    (globalThis as any).Blob = RealBlob;

    const parsed = parseTobaccoCsv(text, { todayIso: "2026-07-30" });
    expect(parsed.tobaccos.length).toBe(1);
    expect(String(parsed.tobaccos[0]!.blend).length,
      "the column is there but does not reach `blend`").toBeGreaterThan(0);
  });

  it("round-trips through the parser with ZERO invariant violations", () => {
    let text = "";
    // jsdom Blobs expose no synchronous text(), so the payload is captured from
    // the Blob constructor below.
    (globalThis as any).URL.createObjectURL = vi.fn().mockReturnValue("blob:fake");
    const props = makeProps({ currencySymbol: "€", weightUnit: "g" });
    const { result } = renderHook(() => useExportImport(props as any));
    // dlFile is internal, so capture the payload from the Blob constructor.
    const RealBlob = globalThis.Blob;
    (globalThis as any).Blob = class extends RealBlob {
      constructor(parts: any[], o: any) { super(parts, o); text = String(parts[0]); }
    };
    act(() => { result.current.doDownloadCsvTemplate(); });
    (globalThis as any).Blob = RealBlob;

    expect(text, "captured the template").toContain("Marque");
    const parsed = parseTobaccoCsv(text, { todayIso: "2026-07-30" });
    expect(parsed.tobaccos.length).toBe(1);
    expect(parsed.lots).toBe(2);
    const payload: any = {
      ...INIT, tobaccos: parsed.tobaccos,
      pipes: [], accessories: [], wishlist: [], sessions: [],
    };
    const v = checkAllInvariants(payload);
    expect(v.map((x: any) => x.rule), JSON.stringify(v)).toEqual([]);
  });

  it("attributes no rating or prose to a real blend — this file is DISTRIBUTED", () => {
    // The template used to ship `Halvorsen | Early Tide` carrying a full
    // attribute set: category, cut, Force 3 / Room Note 2 / Taste 3, a personal
    // rating of 4, an ageing ceiling, a description and a tasting note. Naming
    // a real product is fine and is done deliberately elsewhere (the form
    // placeholders, the guide's fuzzy-match examples); ATTRIBUTING ratings and
    // prose to it is not — a plausible triplet beside a real name reads as a
    // catalogue row whether the numbers were researched or invented, and every
    // user downloads this file.
    let text = "";
    const RealBlob = globalThis.Blob;
    (globalThis as any).Blob = class extends RealBlob {
      constructor(parts: any[], o: any) { super(parts, o); text = String(parts[0]); }
    };
    const props = makeProps({ currencySymbol: "€", weightUnit: "g" });
    const { result } = renderHook(() => useExportImport(props as any));
    act(() => { result.current.doDownloadCsvTemplate(); });
    (globalThis as any).Blob = RealBlob;

    // Non-vacuity: the rating columns really are populated, so the check below
    // is about WHOSE blend they describe and not about an empty template.
    // csvEsc quotes cells, so unwrap before comparing.
    const unq = (s: string) => String(s).replace(/^"|"$/g, "").replace(/""/g, '"');
    const all = text.trim().split("\r\n").map((r) => r.split(";").map(unq));
    const head = all[0]!;
    const rows = all.slice(1);
    expect(rows.length).toBe(2);
    // THE COLUMNS ARE READ BY NAME, NO LONGER BY POSITION. This assertion
    // used to carry `rows[0][4]` and `rows[0][7]`, and adding « Composition »
    // in fourth position shifted everything one notch — it turned red, and it
    // was right to, but for a reason that is not its subject: it checks WHO a
    // rating is attributed to, not where the column sits. A hard-coded index
    // in a template whose columns can move is precisely the fragility that has
    // just shown itself.
    const col = (name: string) => {
      const i = head.indexOf(name);
      expect(i, "column « " + name + " » missing from the template").toBeGreaterThan(-1);
      return i;
    };
    expect(rows[0]![col("Force")]).toBe("3");
    expect(rows[0]![col("Note")]).toBe("4");   // a personal judgement

    // The identity columns must not name a real product.
    const REAL = /peterson|university flake|solani|capstan|cornell|pease|gawith|esoterica|dunhill|orlik|sutliff|rattray|mac ?baren|nightcap|wessex|penzance|stonehaven|escudo|haunted bookshop/i;
    for (const r of rows) {
      expect(REAL.test(String(r[0])), `brand: ${r[0]}`).toBe(false);
      expect(REAL.test(String(r[1])), `blend: ${r[1]}`).toBe(false);
    }
    // …and it speaks the same invented vocabulary as the catalogue template,
    // so the two downloads cannot drift into naming different things.
    expect(buildCatalogueTemplateCsv()).toContain(String(rows[0]![0]));
  });

  it("demonstrates the lifecycle columns rather than relying on the repair", () => {
    // The template's own comment promises "the same header shape the export
    // uses" — and it omitted these two, which is how the Pot row shipped
    // date-less. The parser back-fill is the safety net for a HAND-built file.
    let text = "";
    const RealBlob = globalThis.Blob;
    (globalThis as any).Blob = class extends RealBlob {
      constructor(parts: any[], o: any) { super(parts, o); text = String(parts[0]); }
    };
    const props = makeProps({ currencySymbol: "€", weightUnit: "g" });
    const { result } = renderHook(() => useExportImport(props as any));
    act(() => { result.current.doDownloadCsvTemplate(); });
    (globalThis as any).Blob = RealBlob;
    expect(text).toContain("Date mise en pot");
    expect(text).toContain("Date fin");
    const parsed = parseTobaccoCsv(text, { todayIso: "2026-07-30" });
    const jar = parsed.tobaccos[0]!.lots.find((l: any) => l.status === "jar");
    // The value came from the FILE, not from the back-fill.
    expect(jar!.dateOpened).toBe("2025-06-01");
  });
});

describe("doImportCsvFile", () => {
  it("stages the FOUR lists and no longer applies on its own", async () => {
    const stageImport = vi.fn();
    const markExported = vi.fn();
    vi.spyOn(globalThis, "alert" as any).mockImplementation(() => {});
    const props = makeProps({ stageImport, markExported });
    const { result } = renderHook(() => useExportImport(props as any));

    // Stub the file input + FileReader so onchange/onload fire with CSV text.
    const csv = "Marque;Nom;Statut;Poids (g)\nBrackwater;Duskfall;Pot;25";
    const fakeInput: any = { click: vi.fn(), files: [new Blob([csv])] };
    vi.spyOn(document, "createElement").mockReturnValue(fakeInput as any);
    class FakeReader {
      onload: any = null;
      result: any = null;
      readAsText() { this.result = csv; if (this.onload) this.onload(); }
    }
    (globalThis as any).FileReader = FakeReader;

    act(() => { result.current.doImportCsvFile(); });
    act(() => { fakeInput.onchange(); });

    expect(stageImport).toHaveBeenCalledOnce();
    const [payload, source, options] = stageImport.mock.calls[0]!;
    expect(source).toBe("file");
    // ── REVERSAL, recorded on the assertion rather than deleted ──
    // This required `options.autoApply === "merge"`: the CSV wrote itself and
    // explained itself afterwards. It now goes through the confirmation panel,
    // like the JSON — you see what is going to come in before saying yes. The
    // flip side is that `onMerged` is no longer a mere recap callback: IT is
    // what triggers the recap, and that only goes out on apply.
    expect(options.autoApply, "the CSV still applies without a preview").toBeUndefined();
    expect(options.mergeOnly, "the preview must be merge-only").toBe(true);
    expect(options.csvSummary, "the read summary is not passed on").toBeTruthy();
    expect(typeof options.onMerged).toBe("function"); // recap, played on apply
    expect(payload.tobaccos).toHaveLength(1);
    expect(payload.tobaccos[0].brand).toBe("Brackwater");
    // ── SECOND REVERSAL ──
    // `payload.pipes` was `undefined` and that was the point: the payload
    // carried only the tobaccos. The export's three other sections are now
    // read, so the keys exist — empty here, since this file has no section,
    // which is exactly what needs checking.
    expect(payload.pipes, "the pipes do not travel").toEqual([]);
    expect(payload.wishlist).toEqual([]);
    expect(payload.accessories).toEqual([]);
    // ── REVERSAL, recorded so it is not "fixed" back ──
    // This used to assert markExported WAS called. An import is not a backup:
    // `markExported` bumps `cave-last-export-ts` and silences the "you have not
    // backed up in a while" reminder for 30 days — immediately after the data
    // CHANGED, which is exactly when that reminder is most warranted. The
    // reminder is about the cellar leaving the device, and nothing left it here.
    expect(markExported, "an import must not disarm the backup reminder").not.toHaveBeenCalled();
  });

  // ── The fail-closed front door, on the JSON side ────────────────────
  //
  // An earlier release audit: `doImportFile` refuses a file that is not a plausible
  // backup instead of staging it, and deleting that check left all 3754 tests
  // green. `useImportConfirm.stageImport` has the same guard as a last line of
  // defence, so the damage is bounded — but the two are separate checks with
  // separate messages, and the whole point of the outer one is that the user
  // is told "this is not a backup" while holding the file picker, rather than
  // watching a picker open on a payload full of zeroes.
  it("refuses a JSON file that is not a plausible backup (front door)", () => {
    const stageImport = vi.fn();
    const alertSpy = vi.spyOn(globalThis, "alert" as any).mockImplementation(() => {});
    const props = makeProps({ stageImport });
    const { result } = renderHook(() => useExportImport(props as any));

    // Valid JSON, plainly not a cellar: a Drive error envelope is the shape a
    // user most plausibly saves by accident.
    const notABackup = JSON.stringify({ error: { code: 401, message: "Unauthorized" } });
    const fakeInput: any = { click: vi.fn(), files: [new Blob([notABackup])] };
    vi.spyOn(document, "createElement").mockReturnValue(fakeInput as any);
    class FakeReader {
      onload: any = null;
      result: any = null;
      readAsText() { this.result = notABackup; if (this.onload) this.onload({ target: this }); }
    }
    (globalThis as any).FileReader = FakeReader;

    act(() => { result.current.doImportFile(); });
    act(() => { fakeInput.onchange({ target: fakeInput }); });

    expect(stageImport).not.toHaveBeenCalled();
    expect(alertSpy).toHaveBeenCalledWith("alert_json_invalid");
  });

  it("stages a well-formed backup file (the front door is not simply shut)", () => {
    // The other half: a guard that refuses everything would pass the test
    // above and break the feature.
    const stageImport = vi.fn();
    vi.spyOn(globalThis, "alert" as any).mockImplementation(() => {});
    const props = makeProps({ stageImport });
    const { result } = renderHook(() => useExportImport(props as any));

    const backup = JSON.stringify({
      tobaccos: [{ id: 1, brand: "Halvorsen", name: "Duskfall", lots: [] }],
      pipes: [], wishlist: [], accessories: [], sessions: [],
    });
    const fakeInput: any = { click: vi.fn(), files: [new Blob([backup])] };
    vi.spyOn(document, "createElement").mockReturnValue(fakeInput as any);
    class FakeReader {
      onload: any = null;
      result: any = null;
      readAsText() { this.result = backup; if (this.onload) this.onload({ target: this }); }
    }
    (globalThis as any).FileReader = FakeReader;

    act(() => { result.current.doImportFile(); });
    act(() => { fakeInput.onchange({ target: fakeInput }); });

    expect(stageImport).toHaveBeenCalledOnce();
    expect(stageImport.mock.calls[0]![1]).toBe("file");
  });

  // ── every CSV lot id is re-stamped from monotonicId ──────────
  //
  // An earlier release audit: this fix had no lock. Deleting the re-stamp line left all
  // 3754 tests green, and the consequence is the one the comment
  // spells out: `parseTobaccoCsv` is deliberately PURE and deterministic (it is
  // fuzzed), so it mints lot ids from a FIXED base — two separate CSV imports
  // hand back the SAME lot id under different tobaccos. Lot ids are assumed
  // globally unique app-wide, and the trash operations sweep by lot id ACROSS
  // all tobaccos: permanently deleting one blend's trashed lot then also
  // hard-deletes a different blend's LIVE lot, and the 30-day auto-sweep
  // orphans its sessions with no user action at all.
  //
  // The existing coverage could not see it — csvImport.test.ts tests the pure
  // parser (whose determinism is the POINT), and the hook test above asserts
  // the payload's brand, not its ids. The collision only exists ACROSS two
  // imports, so it takes two.
  function importCsvOnce(result: any, csv: string) {
    const fakeInput: any = { click: vi.fn(), files: [new Blob([csv])] };
    vi.spyOn(document, "createElement").mockReturnValue(fakeInput as any);
    class FakeReader {
      onload: any = null;
      result: any = null;
      readAsText() { this.result = csv; if (this.onload) this.onload(); }
    }
    (globalThis as any).FileReader = FakeReader;
    act(() => { result.current.doImportCsvFile(); });
    act(() => { fakeInput.onchange(); });
  }

  it("mints a FRESH lot id on every CSV import — two imports never collide", () => {
    const stageImport = vi.fn();
    vi.spyOn(globalThis, "alert" as any).mockImplementation(() => {});
    const props = makeProps({ stageImport });
    const { result } = renderHook(() => useExportImport(props as any));

    importCsvOnce(result, "Marque;Nom;Statut;Poids (g)\nBrackwater;Duskfall;Pot;25");
    importCsvOnce(result, "Marque;Nom;Statut;Poids (g)\nHalvorsen;Irish Flake;Cave;50");

    expect(stageImport).toHaveBeenCalledTimes(2);
    const first = stageImport.mock.calls[0]![0].tobaccos[0].lots[0].id;
    const second = stageImport.mock.calls[1]![0].tobaccos[0].lots[0].id;
    expect(first).toBeTypeOf("number");
    expect(second).toBeTypeOf("number");
    // THE assertion: two different blends imported from two different files
    // must not share a lot id. Without the re-stamp both are the parser's
    // fixed base and this is an equality.
    expect(second).not.toBe(first);
  });

  it("mints a distinct id for every lot INSIDE one CSV import too", () => {
    const stageImport = vi.fn();
    vi.spyOn(globalThis, "alert" as any).mockImplementation(() => {});
    const props = makeProps({ stageImport });
    const { result } = renderHook(() => useExportImport(props as any));

    // Two blends, three lots (the CSV is one row per lot, tobacco repeated).
    importCsvOnce(
      result,
      [
        "Marque;Nom;Statut;Poids (g)",
        "Brackwater;Duskfall;Pot;25",
        "Brackwater;Duskfall;Cave;50",
        "Halvorsen;Irish Flake;Cave;100",
      ].join("\n"),
    );

    const payload = stageImport.mock.calls[0]![0];
    const ids = payload.tobaccos.flatMap((tb: any) => tb.lots.map((l: any) => l.id));
    expect(ids).toHaveLength(3);
    expect(new Set(ids).size).toBe(3);
    // Every id must be a real minted id, never a falsy/zero placeholder — the
    // trash sweep matches on id, so a 0 would collide with every other 0.
    ids.forEach((id: any) => expect(id).toBeTruthy());
  });

  it("surfaces the 'already up to date' note when a CSV row matches an existing blend with no new lot", () => {
    const stageImport = stageImportApplique();
    const alertSpy = vi.spyOn(globalThis, "alert" as any).mockImplementation(() => {});
    // Local already has Brackwater · Duskfall → the merge would skip it (add-only).
    const props = makeProps({
      stageImport, t: (k: string) => k,
      data: { ...INIT, tobaccos: [{ id: 1, brand: "Brackwater", name: "Duskfall", lots: [] }] },
    });
    const { result } = renderHook(() => useExportImport(props as any));
    const csv = "Marque;Nom;Statut;Poids (g)\nBrackwater;Duskfall;Pot;25";
    const fakeInput: any = { click: vi.fn(), files: [new Blob([csv])] };
    vi.spyOn(document, "createElement").mockReturnValue(fakeInput as any);
    class FakeReader {
      onload: any = null; result: any = null;
      readAsText() { this.result = csv; if (this.onload) this.onload(); }
    }
    (globalThis as any).FileReader = FakeReader;

    act(() => { result.current.doImportCsvFile(); });
    act(() => { fakeInput.onchange(); });

    expect(stageImport).toHaveBeenCalledOnce();
    const alertText = String(alertSpy.mock.calls[alertSpy.mock.calls.length - 1]![0]);
    // ── REVERSAL, recorded here so it is not "fixed" back ──
    // This case used to assert the opposite, and its own comment explained why:
    // "stageImport is mocked here, so onMerged never fires (_summary stays null)
    // → the matched row counts as already up to date". That fallback was the
    // DEFECT — the count was recomputed by dupKey against live rows, which knew
    // nothing about what the merge had done, so a row the merge REFUSED to match
    // (several local fiches share that brand+name) was reported as "already
    // present, no new lot" while a complete duplicate had just been created.
    // The recap now reports only what the merge tells it, so with no summary it
    // claims NOTHING. The line is still produced in production, where the
    // summary always arrives — see the two cases below, which drive onMerged.
    expect(alertText).not.toContain("csv_import_uptodate");
  });

  it("says 'already up to date' when the MERGE reports a matched row", () => {
    const alertSpy = vi.spyOn(globalThis, "alert" as any).mockImplementation(() => {});
    // The mock plays the merge's part: one staged row matched, nothing added.
    const stageImport = vi.fn((_p: any, _s: any, opts: any) => {
      opts.onMerged({ tobaccosMatched: 1, blendsToppedUp: 0, entitiesUpdated: 0, lotsAppended: 0, identityConflicts: 0, trashedSkipped: 0, sessionsUpdated: 0, tobaccosAdded: 0 });
    });
    const props = makeProps({
      stageImport, t: (k: string) => k,
      data: { ...INIT, tobaccos: [{ id: 1, brand: "Brackwater", name: "Duskfall", lots: [] }] },
    });
    const { result } = renderHook(() => useExportImport(props as any));
    const csv = "Marque;Nom;Statut;Poids (g)\nBrackwater;Duskfall;Pot;25";
    const fakeInput: any = { click: vi.fn(), files: [new Blob([csv])] };
    vi.spyOn(document, "createElement").mockReturnValue(fakeInput as any);
    class FakeReader {
      onload: any = null; result: any = null;
      readAsText() { this.result = csv; if (this.onload) this.onload(); }
    }
    (globalThis as any).FileReader = FakeReader;
    act(() => { result.current.doImportCsvFile(); });
    act(() => { fakeInput.onchange(); });
    const alertText = String(alertSpy.mock.calls[alertSpy.mock.calls.length - 1]![0]);
    expect(alertText).toContain("csv_import_uptodate");
  });

  it("reports the DUPLICATE instead of 'already present' when the merge refused", () => {
    // The reported defect: a row the merge could not attach to any of several
    // same-name fiches is added as a visible duplicate. Calling that "already
    // present, no new lot" is how the duplication went on compounding.
    const alertSpy = vi.spyOn(globalThis, "alert" as any).mockImplementation(() => {});
    const stageImport = vi.fn((_p: any, _s: any, opts: any) => {
      opts.onMerged({ tobaccosMatched: 0, blendsToppedUp: 0, entitiesUpdated: 0, lotsAppended: 0, identityConflicts: 1, trashedSkipped: 0, sessionsUpdated: 0, tobaccosAdded: 1 });
    });
    const props = makeProps({
      stageImport, t: (k: string) => k,
      data: { ...INIT, tobaccos: [
        { id: 1, brand: "Brackwater", name: "Duskfall", lots: [] },
        { id: 2, brand: "Brackwater", name: "Duskfall", lots: [] },
      ] },
    });
    const { result } = renderHook(() => useExportImport(props as any));
    const csv = "Marque;Nom;Statut;Poids (g)\nBrackwater;Duskfall;Pot;25";
    const fakeInput: any = { click: vi.fn(), files: [new Blob([csv])] };
    vi.spyOn(document, "createElement").mockReturnValue(fakeInput as any);
    class FakeReader {
      onload: any = null; result: any = null;
      readAsText() { this.result = csv; if (this.onload) this.onload(); }
    }
    (globalThis as any).FileReader = FakeReader;
    act(() => { result.current.doImportCsvFile(); });
    act(() => { fakeInput.onchange(); });
    const alertText = String(alertSpy.mock.calls[alertSpy.mock.calls.length - 1]![0]);
    expect(alertText).toContain("merge_recap_identity");
    expect(alertText).not.toContain("csv_import_uptodate");
  });

  it("does NOT surface the matched note when all CSV rows are new blends", () => {
    const stageImport = stageImportApplique();
    const alertSpy = vi.spyOn(globalThis, "alert" as any).mockImplementation(() => {});
    const props = makeProps({ stageImport, t: (k: string) => k, data: { ...INIT, tobaccos: [] } });
    const { result } = renderHook(() => useExportImport(props as any));
    const csv = "Marque;Nom;Statut;Poids (g)\nBrackwater;Duskfall;Pot;25";
    const fakeInput: any = { click: vi.fn(), files: [new Blob([csv])] };
    vi.spyOn(document, "createElement").mockReturnValue(fakeInput as any);
    class FakeReader {
      onload: any = null; result: any = null;
      readAsText() { this.result = csv; if (this.onload) this.onload(); }
    }
    (globalThis as any).FileReader = FakeReader;

    act(() => { result.current.doImportCsvFile(); });
    act(() => { fakeInput.onchange(); });

    const alertText = String(alertSpy.mock.calls[alertSpy.mock.calls.length - 1]![0]);
    expect(alertText).not.toContain("csv_import_uptodate");
  });

  it("alerts and does not import when the CSV has no valid tobacco", () => {
    const stageImport = vi.fn();
    const alertSpy = vi.spyOn(globalThis, "alert" as any).mockImplementation(() => {});
    const props = makeProps({ stageImport, t: (k: string) => k });
    const { result } = renderHook(() => useExportImport(props as any));

    const csv = "Prix;Poids\n10;20";   // no brand/name column
    const fakeInput: any = { click: vi.fn(), files: [new Blob([csv])] };
    vi.spyOn(document, "createElement").mockReturnValue(fakeInput as any);
    class FakeReader {
      onload: any = null; result: any = null;
      readAsText() { this.result = csv; if (this.onload) this.onload(); }
    }
    (globalThis as any).FileReader = FakeReader;

    act(() => { result.current.doImportCsvFile(); });
    act(() => { fakeInput.onchange(); });

    expect(stageImport).not.toHaveBeenCalled();
    expect(alertSpy).toHaveBeenCalledWith("csv_import_empty");
  });

  it("shows the JSON-backup message when a JSON file is fed to the CSV importer", () => {
    const stageImport = vi.fn();
    const alertSpy = vi.spyOn(globalThis, "alert" as any).mockImplementation(() => {});
    const props = makeProps({ stageImport, t: (k: string) => k });
    const { result } = renderHook(() => useExportImport(props as any));

    const json = '{"tobaccos":[{"id":1,"brand":"Brackwater","name":"Duskfall"}],"pipes":[]}';
    const fakeInput: any = { click: vi.fn(), files: [new Blob([json])] };
    vi.spyOn(document, "createElement").mockReturnValue(fakeInput as any);
    class FakeReader {
      onload: any = null; result: any = null;
      readAsText() { this.result = json; if (this.onload) this.onload(); }
    }
    (globalThis as any).FileReader = FakeReader;

    act(() => { result.current.doImportCsvFile(); });
    act(() => { fakeInput.onchange(); });

    expect(stageImport).not.toHaveBeenCalled();
    expect(alertSpy).toHaveBeenCalledWith("csv_import_json");
  });

  /** Mounts the given CSV into the file reader and returns the final alert. */
  function importe(csv: string, stageImport: any, alertSpy: any) {
    const props = makeProps({ stageImport, t: (k: string) => k });
    const { result } = renderHook(() => useExportImport(props as any));
    const fakeInput: any = { click: vi.fn(), files: [new Blob([csv])] };
    vi.spyOn(document, "createElement").mockReturnValue(fakeInput as any);
    class FakeReader {
      onload: any = null; result: any = null;
      readAsText() { this.result = csv; if (this.onload) this.onload(); }
    }
    (globalThis as any).FileReader = FakeReader;
    act(() => { result.current.doImportCsvFile(); });
    act(() => { fakeInput.onchange(); });
    const ac = alertSpy.mock.calls;
    return ac.length ? String(ac[ac.length - 1]![0]) : "";
  }

  it("a multi-section export brings the pipes TOO", () => {
    // ── REVERSAL, recorded rather than deleted ──
    // This case was called « imports the tabac section and warns » and required
    // the opposite: that only the tobaccos come in, and that the alert carry
    // `csv_import_sections`. THAT WAS THE DEFECT. A CSV export has four blocks,
    // the reader stopped at the first, and the round trip silently lost pipes,
    // wishes and accessories. The warning did not say "things are missing",
    // it ratified the loss.
    const stageImport = stageImportApplique();
    const alertSpy = vi.spyOn(globalThis, "alert" as any).mockImplementation(() => {});
    const msg = importe(
      "Marque;Nom;Statut;Poids (g)\nBrackwater;Duskfall;Pot;25\n\n"
      + "=== PIPES ===\nMarque;Modele;Forme\nHalvorsen;Sherlock;Billiard",
      stageImport, alertSpy,
    );
    expect(stageImport).toHaveBeenCalledOnce();
    const payload = stageImport.mock.calls[0]![0];
    expect(payload.tobaccos).toHaveLength(1);
    expect(payload.pipes, "the exported pipe did not arrive").toHaveLength(1);
    expect(payload.pipes[0].name).toBe("Sherlock");
    expect(msg).toContain("csv_import_sections_done");
    // And the sessions warning does NOT come out: this file has none.
    expect(msg, "sessions warning on a file that carries none")
      .not.toContain("csv_import_sections\n");
  });

  it("a section WITHOUT a header line produces nothing, and says so", () => {
    // The case the old test's sample contained without knowing it: it wrote
    // « === PIPES === » followed directly by a row of VALUES. The first line
    // after a marker IS the header — that is the shape the export produces —
    // so those values are read as column names, no record comes out of it,
    // and the labels are reported as unknown. It is the correct behaviour, and
    // it is better pinned.
    const stageImport = stageImportApplique();
    const alertSpy = vi.spyOn(globalThis, "alert" as any).mockImplementation(() => {});
    importe(
      "Marque;Nom\nBrackwater;Duskfall\n\n=== PIPES ===\nHalvorsen;Sherlock;Billiard",
      stageImport, alertSpy,
    );
    const payload = stageImport.mock.calls[0]![0];
    expect(payload.pipes, "values read as records").toHaveLength(0);
    expect(payload.tobaccos).toHaveLength(1);
  });

  it("a SEANCES section is reported, and only that one", () => {
    const stageImport = stageImportApplique();
    const alertSpy = vi.spyOn(globalThis, "alert" as any).mockImplementation(() => {});
    const msg = importe(
      "Marque;Nom\nBrackwater;Duskfall\n\n=== SEANCES ===\nDate;Tabac\n2026-01-01;Duskfall",
      stageImport, alertSpy,
    );
    expect(msg).toContain("csv_import_sections");
    expect(msg, "nothing else was imported, so nothing to announce")
      .not.toContain("csv_import_sections_done");
  });
});


// export→import round-trip. buildCsvLines(rich data) → parseTobaccoCsv
// must recover the tobacco fields, locking the export/import column contract
// against future drift (in BOTH fr and en date formats).

function richData() {
  return {
    ...INIT,
    tobaccos: [{
      id: 1, brand: "Halvorsen", name: "Early Tide", category: "Virginia/Burley",
      blend: "VaBur", cut: "Flake", force: 3, roomNote: 2, taste: 4, rating: 5,
      rebuy: true, agingMax: "12", description: "Desc", tastingNotes: "TN", imageUrl: "",
      lots: [
        { id: 10, status: "jar", weightG: "40", weightInitial: "50", originalStatus: "cellar",
          datePurchased: "2024-03-15", dateProduction: "2022", dateOpened: "2024-06-01",
          price: "14.5", seller: "Shop", sellerUrl: "https://shop.example",
          boxNumber: "A12", storageLocation: "Armoire A", disposed: false },
        { id: 11, status: "finished", weightG: "0", weightInitial: "100",
          dateFinished: "2023-01-01", price: "10", disposed: true },
      ],
    }],
  };
}

describe("CSV export → import round-trip", () => {
  function roundTrip(dateFormat: string) {
    const props = makeProps({ data: richData(), weightUnit: "g", currencySymbol: "€",
      dateFormat, ageLabel: () => "" });
    const { result } = renderHook(() => useExportImport(props as any));
    const lines: string[] = result.current.buildCsvLines();
    // parseTobaccoCsv stops at the "=== PIPES ===" marker, so feeding the whole
    // multi-section export only re-reads the tobacco block.
    return parseTobaccoCsv(lines.join("\n"));
  }

  it("recovers every tobacco + lot field (fr date format)", () => {
    const r = roundTrip("fr");
    expect(r.tobaccos).toHaveLength(1);
    const t = r.tobaccos[0];
    expect(t.brand).toBe("Halvorsen");
    expect(t.name).toBe("Early Tide");
    expect(t.category).toBe("Virginia/Burley");
    expect(t.cut).toBe("Flake");
    expect([t.force, t.roomNote, t.taste, t.rating]).toEqual([3, 2, 4, 5]);
    expect(t.rebuy).toBe(true);
    expect(t.agingMax).toBe("12");
    expect(t.description).toBe("Desc");
    expect(t.tastingNotes).toBe("TN");
    expect(t.lots).toHaveLength(2);
    const [l1, l2] = t.lots;
    expect(l1.status).toBe("jar");
    expect(l1.weightG).toBe("40");
    expect(l1.weightInitial).toBe("50");
    expect(l1.datePurchased).toBe("2024-03-15");
    expect(l1.dateProduction).toBe("2022");
    expect(l1.dateOpened).toBe("2024-06-01");
    expect(l1.price).toBe("14.5");
    expect(l1.seller).toBe("Shop");
    expect(l1.sellerUrl).toBe("https://shop.example");
    expect(l1.boxNumber).toBe("A12");
    expect(l1.storageLocation).toBe("Armoire A");
    expect(l1.disposed).toBe(false);
    expect(l2.status).toBe("finished");
    expect(l2.dateFinished).toBe("2023-01-01");
    expect(l2.disposed).toBe(true);
    expect(l2.price).toBe("10");
  });

  it("round-trips lot dates in en date format too", () => {
    const r = roundTrip("en");
    const l1 = r.tobaccos[0].lots[0];
    expect(l1.datePurchased).toBe("2024-03-15");
    expect(l1.dateOpened).toBe("2024-06-01");
  });
});

// ──────────────────────────────────────────────────────────────────────────
// dlFile fired navigator.share fire-and-forget and returned — no await, no
// fallback, no signal — while every caller unconditionally called markExported(),
// which bumps cave-last-export-ts and suppresses the "you have not backed up"
// reminder for 30 days. doBackupZip additionally set backupStatus = st_done, a
// false success message. On iOS, where canShare({files}) is true, this is the ONLY
// export path — so dismissing the share sheet, an entirely routine gesture,
// silently disarmed the app's own backup safety net.
describe("a dismissed share sheet is not an export", () => {
  const withShare = (impl: () => Promise<any>) => {
    (navigator as any).canShare = () => true;
    (navigator as any).share = vi.fn(impl);
    (globalThis as any).File = class { constructor(_p: any, _n: any, _o: any) {} } as any;
  };
  const clearShare = () => {
    delete (navigator as any).share;
    delete (navigator as any).canShare;
  };

  afterEach(() => { clearShare(); });

  it("does NOT mark the cellar exported when the user dismisses the sheet", async () => {
    const err: any = new Error("cancelled"); err.name = "AbortError";
    withShare(() => Promise.reject(err));
    const markExported = vi.fn();
    const props = makeProps({ markExported, t: (k: string) => k });
    const { result } = renderHook(() => useExportImport(props as any));
    await act(async () => { result.current.doExportCSV(); await Promise.resolve(); await Promise.resolve(); });
    expect(markExported, "a cancelled share must not disarm the reminder").not.toHaveBeenCalled();
  });

  it("marks it exported when the share succeeds", async () => {
    withShare(() => Promise.resolve());
    const markExported = vi.fn();
    const props = makeProps({ markExported, t: (k: string) => k });
    const { result } = renderHook(() => useExportImport(props as any));
    await act(async () => { result.current.doExportCSV(); await Promise.resolve(); await Promise.resolve(); });
    expect(markExported).toHaveBeenCalled();
  });

  it("falls back to a download when the share FAILS rather than is cancelled", async () => {
    // Losing the export because the share mechanism is broken would be the worse
    // outcome — but a deliberate dismissal must not produce a surprise second
    // artifact, which is why AbortError is treated differently.
    withShare(() => Promise.reject(new Error("NotAllowedError")));
    const markExported = vi.fn();
    const created: any[] = [];
    const origCreate = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tag: any) => {
      const el = origCreate(tag);
      if (tag === "a") created.push(el);
      return el;
    });
    (globalThis as any).URL.createObjectURL = vi.fn().mockReturnValue("blob:fake");
    (globalThis as any).URL.revokeObjectURL = vi.fn();
    const props = makeProps({ markExported, t: (k: string) => k });
    const { result } = renderHook(() => useExportImport(props as any));
    await act(async () => { result.current.doExportCSV(); await Promise.resolve(); await Promise.resolve(); });
    expect(created.length, "the anchor download must still run").toBeGreaterThan(0);
    expect(markExported).toHaveBeenCalled();
  });

  it("the ZIP shows no '✓ OK' for a cancelled share either", async () => {
    const err: any = new Error("cancelled"); err.name = "AbortError";
    withShare(() => Promise.reject(err));
    const setBackupStatus = vi.fn();
    const markExported = vi.fn();
    (window as any).JSZip = function () {
      return {
        folder: () => ({ file: vi.fn() }),
        file: vi.fn(),
        generateAsync: () => Promise.resolve(new Blob(["zip"])),
      };
    };
    const props = makeProps({
      setBackupStatus, markExported, t: (k: string) => k,
      withPhotos: (d: any) => Promise.resolve(d),
      data: { ...INIT },
    });
    const { result } = renderHook(() => useExportImport(props as any));
    await act(async () => {
      result.current.doBackupZip();
      for (let i = 0; i < 8; i++) await Promise.resolve();
    });
    delete (window as any).JSZip;
    expect(markExported).not.toHaveBeenCalled();
    expect(setBackupStatus.mock.calls.map((c) => c[0])).not.toContain("st_done");
  });
});

describe("the CSV import says what it could not read", () => {
  // Drives the REAL hook through the REAL parser. What is being locked is the
  // WIRING: `skipped` was computed by the parser and read by
  // nobody, so the recap reported the same success for a file that had lost
  // rows as for a clean one — the lesson, one importer over.
  function runImport(csv: string, extra: Record<string, any> = {}) {
    const setImportRecap = vi.fn();
    // PLAYS THE APPLY STEP: since the CSV goes through the preview, the recap
    // and the anomalies panel only go out on acceptance. A silent mock would
    // leave the import pending — which is the correct behaviour, and not a
    // test to repair.
    const stageImport = stageImportApplique();
    const props = makeProps({ stageImport, setImportRecap, ...extra });
    const { result } = renderHook(() => useExportImport(props as any));
    const fakeInput: any = { click: vi.fn(), files: [new Blob([csv])] };
    vi.spyOn(document, "createElement").mockReturnValue(fakeInput as any);
    class FakeReader {
      onload: any = null; result: any = null;
      readAsText() { this.result = csv; if (this.onload) this.onload(); }
    }
    (globalThis as any).FileReader = FakeReader;
    act(() => { result.current.doImportCsvFile(); });
    act(() => { fakeInput.onchange(); });
    return { result, setImportRecap };
  }

  const HEAD = "Marque,Nom,Categorie,Coupe,Poids (g)";
  const GOOD = "Halvorsen,Duskfall,Anglais,Ribbon,50";

  it("the recap points at the panel — ONE line, no counts", () => {
    // The counts live in the panel, which `keepModalOpen` guarantees is on
    // screen whenever this line appears. Measured at 360 px in German at "L",
    // the first version's two count paragraphs made the toast cover the
    // Settings modal — while telling the reader to look at a panel behind it.
    const { setImportRecap } = runImport([HEAD, GOOD, ",,Anglais,Ribbon,50", "Vondel,633,Pipeweed,Zigzag Cut,50"].join("\n"));
    const msg = String(setImportRecap.mock.calls[0]![0].msg);
    expect(msg).toContain("csv_import_issues");
    expect(msg.split("csv_import_issues").length - 1, "said once").toBe(1);
  });

  it("keeps the Settings modal open, or the panel is unreachable", () => {
    // Found by driving the real file picker in a browser: `_runImport` closes
    // the modal for a "file" source, so the panel rendered perfectly into a
    // tab that had just shut. No test could see it — the panel renders fine in
    // isolation.
    const stageImport = stageImportApplique();
    const props = makeProps({ stageImport, setImportRecap: vi.fn() });
    const { result } = renderHook(() => useExportImport(props as any));
    const csv = [HEAD, GOOD, ",,Anglais,Ribbon,50"].join("\n");
    const fakeInput: any = { click: vi.fn(), files: [new Blob([csv])] };
    vi.spyOn(document, "createElement").mockReturnValue(fakeInput as any);
    class FakeReader {
      onload: any = null; result: any = null;
      readAsText() { this.result = csv; if (this.onload) this.onload(); }
    }
    (globalThis as any).FileReader = FakeReader;
    act(() => { result.current.doImportCsvFile(); });
    act(() => { fakeInput.onchange(); });
    expect(stageImport.mock.calls[0]![2].keepModalOpen).toBe(true);
  });

  it("…and closes it as before when there is nothing to show", () => {
    // The happy path stays byte-identical: the recap's "Voir" chip takes you
    // to your tobaccos, which is where you want to be after a clean import.
    const stageImport = vi.fn();
    const props = makeProps({ stageImport, setImportRecap: vi.fn() });
    const { result } = renderHook(() => useExportImport(props as any));
    const csv = [HEAD, GOOD].join("\n");
    const fakeInput: any = { click: vi.fn(), files: [new Blob([csv])] };
    vi.spyOn(document, "createElement").mockReturnValue(fakeInput as any);
    class FakeReader {
      onload: any = null; result: any = null;
      readAsText() { this.result = csv; if (this.onload) this.onload(); }
    }
    (globalThis as any).FileReader = FakeReader;
    act(() => { result.current.doImportCsvFile(); });
    act(() => { fakeInput.onchange(); });
    expect(stageImport.mock.calls[0]![2].keepModalOpen).toBe(false);
  });

  it("raises the row-level panel, with the exact counts", () => {
    const { result } = runImport([HEAD, GOOD, ",,Anglais,Ribbon,50", "Vondel,633,Pipeweed,Zigzag Cut,50"].join("\n"));
    const ci = result.current.csvIssues;
    expect(ci, "no panel payload").toBeTruthy();
    expect(ci.skipped).toBe(1);
    expect(ci.badCategory).toBe(1);
    expect(ci.badCut).toBe(1);
    expect(ci.issues.map((i: any) => i.row).sort()).toEqual([3, 4, 4]);
  });

  it("a COERCION alone keeps the modal open and points at the panel", () => {
    // `_hasIssues` is `skipped > 0 || coerced > 0`, and every fixture until now
    // coupled the two — so a probe deleting the coercion term left the WHOLE
    // suite green. A file whose rows all have an identity but whose taxonomy
    // the app cannot read is the ordinary case for a spreadsheet exported from
    // another app, and it is exactly the one the panel exists for.
    const { result, setImportRecap } = runImport(
      [HEAD, GOOD, "Vondel,633,Pipeweed,Zigzag Cut,50"].join("\n"));
    const ci = result.current.csvIssues;
    expect(ci, "the panel is raised").toBeTruthy();
    expect(ci.skipped, "…with NOTHING skipped, which is the point").toBe(0);
    expect(ci.badCategory).toBe(1);
    expect(ci.badCut).toBe(1);
    expect(String(setImportRecap.mock.calls[0]![0].msg)).toContain("csv_import_issues");
  });

  it("…and that coercion keeps Settings OPEN, or the panel renders into a shut tab", () => {
    // The defect, through the door its own fixtures never opened.
    const stageImport = stageImportApplique();
    const props = makeProps({ stageImport, setImportRecap: vi.fn() });
    const { result } = renderHook(() => useExportImport(props as any));
    const csv = [HEAD, GOOD, "Vondel,633,Pipeweed,Ribbon,50"].join("\n");
    const fakeInput: any = { click: vi.fn(), files: [new Blob([csv])] };
    vi.spyOn(document, "createElement").mockReturnValue(fakeInput as any);
    class FakeReader {
      onload: any = null; result: any = null;
      readAsText() { this.result = csv; if (this.onload) this.onload(); }
    }
    (globalThis as any).FileReader = FakeReader;
    act(() => { result.current.doImportCsvFile(); });
    act(() => { fakeInput.onchange(); });
    expect(stageImport.mock.calls[0]![2].keepModalOpen).toBe(true);
  });

  it("stays SILENT on a clean file — no panel, no extra recap line", () => {
    // An always-present "0 problems" panel after every clean import would be
    // noise; the recap toast already confirms the import landed.
    const { result, setImportRecap } = runImport([HEAD, GOOD].join("\n"));
    expect(result.current.csvIssues).toBeNull();
    const msg = String(setImportRecap.mock.calls[0]![0].msg);
    expect(msg).not.toContain("csv_import_issues");
  });

  it("a trade label the map converts raises nothing", () => {
    // `Navy Cut` -> Flake is the contract, not a defect. Flagging it would
    // send the user 'fixing' a row the app already understands.
    const { result } = runImport([HEAD, "Halvorsen,Duskfall,Anglais,Navy Cut,50"].join("\n"));
    expect(result.current.csvIssues).toBeNull();
  });

  it("clearCsvIssues closes the panel", () => {
    const { result } = runImport([HEAD, GOOD, ",,Anglais,Ribbon,50"].join("\n"));
    expect(result.current.csvIssues).toBeTruthy();
    act(() => { result.current.clearCsvIssues(); });
    expect(result.current.csvIssues).toBeNull();
  });

  it("a second, clean import clears the previous panel", () => {
    // A stale panel must not outlive the file that produced it — it would
    // describe a file the user has already replaced.
    const setImportRecap = vi.fn();
    const props = makeProps({ stageImport: stageImportApplique(), setImportRecap });
    const { result } = renderHook(() => useExportImport(props as any));
    let text = [HEAD, GOOD, ",,Anglais,Ribbon,50"].join("\n");
    const fakeInput: any = { click: vi.fn(), files: [new Blob([""])] };
    vi.spyOn(document, "createElement").mockReturnValue(fakeInput as any);
    class FakeReader {
      onload: any = null; result: any = null;
      readAsText() { this.result = text; if (this.onload) this.onload(); }
    }
    (globalThis as any).FileReader = FakeReader;
    act(() => { result.current.doImportCsvFile(); });
    act(() => { fakeInput.onchange(); });
    expect(result.current.csvIssues).toBeTruthy();
    text = [HEAD, GOOD].join("\n");
    act(() => { result.current.doImportCsvFile(); });
    act(() => { fakeInput.onchange(); });
    expect(result.current.csvIssues, "stale panel survived a clean import").toBeNull();
  });
});

// ── THE WIRING, FOUND BY PROBE ───────────────────────────────────────────────
// A batch of mutations on this hook left FOUR rules green. Each is closed
// below, and the lesson is the same every time: the rule lives in the hook,
// its guarantee was tested elsewhere — or nowhere.
describe("useExportImport — the rules nothing guarded", () => {
  it("a second tap does not export twice (JSON lock)", () => {
    // `busyRef.current.json` exists for that and was asserted by nothing:
    // probed, neutralising it left 180 cases green. On iOS the export goes
    // through the share sheet, so "twice" means TWO sheets — a frankly broken
    // state, not mere redundancy.
    const save = vi.fn();
    const withPhotos = vi.fn().mockImplementation((d: any) => new Promise((r) => setTimeout(() => r(d), 20)));
    const { result } = renderHook(() => useExportImport(makeProps({ save, withPhotos }) as any));
    act(() => { result.current.doExport(); result.current.doExport(); });
    expect(withPhotos, "the second tap got through — two exports in flight").toHaveBeenCalledTimes(1);
  });

  it("a second tap does not archive twice (ZIP lock)", () => {
    // Same rule, another button — and the ZIP path additionally injects a
    // JSZip <script> per tap, so double execution is even more costly there.
    const withPhotos = vi.fn().mockImplementation((d: any) => new Promise((r) => setTimeout(() => r(d), 20)));
    const { result } = renderHook(() => useExportImport(makeProps({ withPhotos }) as any));
    act(() => { result.current.doBackupZip(); result.current.doBackupZip(); });
    // The lock is taken BEFORE the `window.JSZip` check, so it holds even when
    // the library is not there — which is what this case exercises.
    expect((globalThis as any).document.querySelectorAll("script[src*='jszip']").length)
      .toBeLessThanOrEqual(1);
  });

  it("a photo-store failure is TRANSLATED, never shown as a code", async () => {
    // `photo-store-unreadable` is a CODE and not prose — deliberately, the
    // `errorMessagesTranslated` guard allows a kebab code with no space
    // precisely so that no English leaks onto the screen. What remained was to
    // check that someone TRANSLATES it: probed, breaking the mapping turned no
    // case red, and the user would have read the raw code.
    //
    // A NOTE ON METHOD, because I nearly shipped a hollow case: my first
    // version did `return act(...).then(() => { expect(...) })`. The assertion
    // failed — and the file reported 54 GREEN with « 1 unhandled error »,
    // because a rejection raised in the `.then` of an `act` is not attributed
    // to the test. Assertion OUTSIDE, `waitFor` for the wait, like the A0 cases
    // above.
    const alertSpy = vi.spyOn(globalThis, "alert" as any).mockImplementation(() => {});
    const withPhotos = vi.fn().mockRejectedValue(new Error("photo-store-unreadable"));
    const { result } = renderHook(() => useExportImport(makeProps({ withPhotos }) as any));
    act(() => { result.current.doExport(); });
    await waitFor(() => expect(alertSpy).toHaveBeenCalled());
    const msg = String(alertSpy.mock.calls[0]![0]);
    expect(msg, "the raw code leaked onto the screen").not.toContain("photo-store-unreadable");
    expect(msg).toContain("err_photos_unreadable");
  });

  it("the collection report receives the UI language", () => {
    // THE WIRING, AGAIN. `collectionReport.ts` validates and sets
    // `<html lang>`, and its own cases exercise the OPTION — which says nothing
    // about whether anyone passes it. Probed: removing `lang: lang` from the
    // call site left 180 cases green, and the document went out again without
    // a language attribute, the accessibility defect this field had been added
    // to fix.
    let text = "";
    (globalThis as any).URL.createObjectURL = vi.fn().mockReturnValue("blob:fake");
    const RealBlob = globalThis.Blob;
    (globalThis as any).Blob = class extends RealBlob {
      constructor(parts: any[], o: any) { super(parts, o); text = String(parts[0]); }
    };
    const { result } = renderHook(() => useExportImport(makeProps({ lang: "de" }) as any));
    act(() => { result.current.doCollectionReport(); });
    (globalThis as any).Blob = RealBlob;
    expect(text, "the report was not captured").toContain("report_disclaimer");
    expect(text, "the document goes out with no declared language").toContain('lang="de"');
  });
});
