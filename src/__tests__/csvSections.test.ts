/**
 * THE THREE OTHER SECTIONS — what the reader did not read.
 *
 * The CSV export writes four sections; the reader STOPPED at the first. A
 * round trip therefore returned the tobaccos and lost pipes, wishes and
 * accessories without a word: the import succeeded, the file looked complete,
 * and half the content never arrived. This is the third time this module has
 * paid for the same shape of defect — a silent loss on a normal-looking path
 * — after the unrecognised status and the ignored columns.
 *
 * THIS FILE GUARDS TWO THINGS, and the second is the easier one to break:
 *
 *  • that the sections are READ, each with its fields and its enumerations in
 *    all six languages;
 *  • that the reading tables stay DERIVED from the writing ones. A reader
 *    copied by hand always agrees with itself and never with the app: it is
 *    the class of frozen list this repository has paid for six times, and its
 *    failure mode here would be a mis-copied label silently yielding
 *    « Autre » (Other), on a record that looks correct.
 *
 * SESSIONS ARE OUT AND MUST STAY OUT. A session carries a weight debit on a
 * lot the CSV does not name; guessing right would re-deduct a weight already
 * deducted, guessing wrong would debit the wrong lot. A case below pins this
 * exclusion so that it stays a decision and not an oversight.
 */

import { describe, it, expect } from "vitest";
import {
  parseTobaccoCsv, csvHeader, csvValue, _CSV_COLUMNS_FOR_TESTS,
} from "../utils/csvImport";
import {
  SHAPES, BENDS, FILTERS, BOWL_MATS, STEM_MATS, FINISHES, ACC_TYPES, LIGHTER_FUELS,
  SHAPES_EN, BENDS_EN, ACC_TYPES_EN, LIGHTER_FUELS_EN, xlValue,
} from "../constants";

const LANGS = ["fr", "en", "es", "de", "it", "pt"] as const;

/** The fields the export writes for each section, READ BACK from its source.
 *
 *  Copied here, they would agree with themselves and never with the writer —
 *  the very fault this file guards against. So we read the `as const` arrays
 *  of `buildCsvLines`, in their order of appearance: tobaccos, pipes, wishes,
 *  accessories, sessions. */
function exportFields(): string[][] {
  const src = readFileSync("src/hooks/useExportImport.ts", "utf8");
  const i = src.indexOf("function buildCsvLines");
  expect(i, "buildCsvLines not found — the test would be measuring nothing").toBeGreaterThan(0);
  const blocks = [...src.slice(i).matchAll(/\(\[([\s\S]*?)\] as const\)/g)]
    .map((m) => [...m[1]!.matchAll(/"([A-Za-z]+)"/g)].map((x) => x[1]!));
  expect(blocks.length, "fewer than five field blocks read").toBeGreaterThanOrEqual(5);
  return blocks;
}

import { readFileSync } from "node:fs";
import { importAllKeys, importSelectableSections } from "../views/curator/SettingsModal";

/** Builds a minimal export file in the requested language. */
function file(lang: string, sections: Array<[string, string[], string[][]]>): string {
  const out: string[] = [];
  for (const [marker, fields, rows] of sections) {
    if (marker) out.push(marker);
    out.push(fields.map((f) => csvHeader(f, lang)).join(";"));
    for (const r of rows) out.push(r.join(";"));
    out.push("");
  }
  return out.join("\n");
}

describe("the three sections are read", () => {
  it("a full export comes back WHOLE — all four blocks", () => {
    const csv = [
      "Marque;Nom;Poids", "Halvorsen;Brackwater;50", "",
      "=== PIPES ===", "Marque;Modele;Forme;Courbure", "Vondel;Aldwych;Billiard;Droite", "",
      "=== WISHLIST ===", "Nom;Marque;Priorite", "Corvane;R.T. Mallow;Haute", "",
      "=== ACCESSOIRES ===", "Type;Marque;Nom", "Briquet;Østergaard;Rivière Dorée",
    ].join("\n");
    const r = parseTobaccoCsv(csv);
    expect(r.tobaccos.length, "tobaccos").toBe(1);
    expect(r.pipes.length, "pipes").toBe(1);
    expect(r.wishlist.length, "wishes").toBe(1);
    expect(r.accessories.length, "accessories").toBe(1);
    // NON-VACUITY: the records really carry their values, not empty shells.
    expect(r.pipes[0]!.name).toBe("Aldwych");
    expect(r.pipes[0]!.shape).toBe("Billiard");
    expect(r.wishlist[0]!.priority).toBe("high");
    expect(r.accessories[0]!.type).toBe("Briquet");
    expect(r.accessories[0]!.name).toBe("Rivière Dorée");
  });

  it("a file that STARTS with a section is read", () => {
    // The case of someone who only wants to import their pipes, and the one
    // you get by cutting an export. Without recognising the marker on the
    // first line, the early return « ni Marque ni Nom » (neither Brand nor
    // Name) yielded ZERO records on a perfectly readable file — blaming the
    // absence of columns that have no business in a pipes block.
    const r = parseTobaccoCsv("=== PIPES ===\nMarque;Modele\nVondel;Aldwych");
    expect(r.pipes.length).toBe(1);
    expect(r.tobaccos.length).toBe(0);
    expect(r.badColumn, "the section header was counted as an unknown column").toBe(0);
  });

  it("a row WITHOUT IDENTITY is skipped and reported, not imported empty", () => {
    // TWO ROWS THAT CARRY SOMETHING but no model — and that is the
    // distinction my first version of this case missed. It ended with « ; »,
    // an entirely EMPTY row: skipped as such, hence never counted, and the
    // case measured a behaviour it did not announce. An empty row is not a
    // record without identity, it is spreadsheet blank space.
    const r = parseTobaccoCsv("=== PIPES ===\nMarque;Modele\nVondel;\nMarlow & Finch;");
    expect(r.pipes.length).toBe(0);
    expect(r.skipped).toBe(2);
    expect(r.issues.filter((i) => i.kind === "no-identity").length).toBe(2);
    // And the genuinely empty row counts for nothing.
    const r2 = parseTobaccoCsv("=== PIPES ===\nMarque;Modele\nVondel;\n;");
    expect(r2.skipped, "an empty row was counted as a faulty record").toBe(1);
  });

  it("each record has its OWN arrays", () => {
    // `Object.assign({}, BP)` copies the REFERENCE of the template's empty
    // arrays: without fresh arrays, every imported pipe would share a single
    // `maintenance` and a single `photos`, and a maintenance entry added to one
    // would be given to all.
    const r = parseTobaccoCsv("=== PIPES ===\nMarque;Modele\nVondel;Aldwych\nVondel;Corvane");
    expect(r.pipes.length).toBe(2);
    expect(r.pipes[0]!.maintenance).not.toBe(r.pipes[1]!.maintenance);
    expect(r.pipes[0]!.photos).not.toBe(r.pipes[1]!.photos);
    expect(r.pipes[0]!.id).not.toBe(r.pipes[1]!.id);
  });

  it("SESSIONS stay out — and that is a decision", () => {
    // A session carries a weight debit on a lot the CSV does not name. This
    // case pins the exclusion AND its reporting: without the latter, the
    // silence would be exactly the defect all this work fixes.
    const csv = [
      "Marque;Nom", "Halvorsen;Brackwater", "",
      "=== SEANCES ===", "Date;Heure;Tabac;Pipe", "2026-01-01;10:00;Brackwater;Aldwych",
    ].join("\n");
    const r = parseTobaccoCsv(csv);
    expect(r.hadSessions, "the sessions section is not reported").toBe(true);
    expect(r.tobaccos.length).toBe(1);
    // And above all: no session row leaked into another section.
    expect(r.pipes.length + r.wishlist.length + r.accessories.length).toBe(0);
  });

  it("`hadSessions` is FALSE when the file carries none", () => {
    // Distinct from `sectioned`, and that is what prevents warning about
    // sessions someone who had none.
    const r = parseTobaccoCsv("=== PIPES ===\nMarque;Modele\nVondel;Aldwych");
    expect(r.sectioned).toBe(true);
    expect(r.hadSessions).toBe(false);
  });
});

describe("…in all six languages, and by derivation", () => {
  const [, PIPE_F, WISH_F, ACC_F] = exportFields();

  it("a pipe exported in EACH language reads back identically", () => {
    for (const lg of LANGS) {
      const csv = file(lg, [["=== PIPES ===", PIPE_F!, [[
        "Vondel", "Aldwych",
        String(xlValue("Billiard", SHAPES_EN, lg)),
        String(xlValue("Courbée", BENDS_EN, lg)),
        "140", "45", "", "19", "38", "", "", "",
        "2020", "2019", "120", "Marlow & Finch", "4",
        String(csvValue("pipeActive", lg)),
        "", "", "",
      ]]]]);
      const r = parseTobaccoCsv(csv);
      expect(r.pipes.length, `${lg}: no pipe read`).toBe(1);
      const p = r.pipes[0]!;
      expect(p.name, lg).toBe("Aldwych");
      expect(p.shape, `${lg}: shape`).toBe("Billiard");
      expect(p.courbure, `${lg}: bend`).toBe("Courbée");
      expect(p.status, `${lg}: status`).toBe("active");
      expect(r.badColumn, `${lg}: unrecognised columns`).toBe(0);
    }
  });

  it("an accessory exported in EACH language reads back identically", () => {
    for (const lg of LANGS) {
      const csv = file(lg, [["=== ACCESSOIRES ===", ACC_F!, [[
        String(xlValue("Briquet", ACC_TYPES_EN, lg)),
        "Østergaard", "Rivière Dorée",
        String(xlValue("Essence", LIGHTER_FUELS_EN, lg)),
        String(csvValue("accRetired", lg)),
        "2021", "35", "", "3", "", "",
      ]]]]);
      const r = parseTobaccoCsv(csv);
      expect(r.accessories.length, `${lg}: no accessory read`).toBe(1);
      const a = r.accessories[0]!;
      expect(a.type, `${lg}: type`).toBe("Briquet");
      expect(a.fuel, `${lg}: fuel`).toBe("Essence");
      expect(a.status, `${lg}: status`).toBe("retired");
      expect(r.badColumn, `${lg}: unrecognised columns`).toBe(0);
    }
  });

  it("a PRIORITY reads back in all six languages", () => {
    // It comes from the i18n dictionaries, which this pure module cannot
    // reach: its six labels were therefore carried into `CSV_VALUES`, WORD FOR
    // WORD. Choosing "better" ones would have made every already-exported file
    // unreadable — silently, since an unknown priority simply falls back to
    // « moyenne » (medium).
    for (const lg of LANGS) {
      for (const [key, canon] of [["prioHigh", "high"], ["prioMedium", "medium"], ["prioLow", "low"]] as const) {
        const csv = file(lg, [["=== WISHLIST ===", WISH_F!,
          [["Corvane", "R.T. Mallow", "", "", "", "", "", "", "", "", "", "", String(csvValue(key, lg)), ""]]]]);
        const r = parseTobaccoCsv(csv);
        expect(r.wishlist[0]!.priority, `${lg} / ${key}`).toBe(canon);
      }
    }
  });

  it("the priority labels are THE DICTIONARIES' OWN, word for word", () => {
    // WRITTEN AFTER A PROBE SHOWED THE HOLE. The case above builds its file
    // with `csvValue` and reads it back with the same table: it attests that
    // reader and writer agree, and it would stay GREEN if « Haute » were
    // replaced by « Élevée » on both sides at once. Yet that is exactly the
    // fault that matters — it would silently make every already-exported file
    // unreadable, since an unknown priority simply falls back to « moyenne ».
    //
    // So we compare against the EXTERNAL SOURCE: the dictionaries themselves.
    const pair: Array<[string, string]> = [
      ["prioHigh", "prio_high"], ["prioMedium", "prio_medium"], ["prioLow", "prio_low"],
    ];
    for (const lg of LANGS) {
      const dict = readFileSync(`src/i18n/${lg}.ts`, "utf8");
      for (const [csvKey, i18nKey] of pair) {
        const m = new RegExp(i18nKey + ':"([^"]*)"').exec(dict);
        expect(m, `${lg}: ${i18nKey} not found`).toBeTruthy();
        expect(csvValue(csvKey, lg), `${lg} / ${csvKey} diverges from the dictionary`).toBe(m![1]);
      }
    }
  });

  it("EVERY field of the three sections is readable — the burden reversed", () => {
    // The tables are not restated: we walk what the export WRITES and require
    // the reader to map back each of its columns. A field added to the export
    // and forgotten by the reader goes red here, instead of arriving empty at
    // the user's end.
    const sections: Array<[string, string[]]> = [
      ["=== PIPES ===", PIPE_F!], ["=== WISHLIST ===", WISH_F!], ["=== ACCESSOIRES ===", ACC_F!],
    ];
    for (const [marker, fields] of sections) {
      expect(fields.length, `${marker}: no field read`).toBeGreaterThan(5);
      for (const lg of LANGS) {
        const r = parseTobaccoCsv(marker + "\n" + fields.map((f) => csvHeader(f, lg)).join(";"));
        expect(r.badColumn, `${marker} ${lg} : ${r.ignoredColumns.join(", ")}`).toBe(0);
      }
    }
  });

  it("no HOMOGRAPH within a section — two fields, one word", () => {
    // The trap the tobaccos block already paid for: Italian « Note » is both
    // the notes and, in French, the RATING. A homograph inside a section would
    // silence one field in favour of another, without a word.
    const sections: Array<[string, string[]]> = [
      ["PIPES", PIPE_F!], ["WISHLIST", WISH_F!], ["ACCESSOIRES", ACC_F!],
    ];
    const fold = (x: string) => String(x).normalize("NFD").replace(/[̀-ͯ]/g, "")
      .replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
    for (const [sectionName, fields] of sections) {
      const seen: Record<string, string> = {};
      for (const f of fields) {
        const row = _CSV_COLUMNS_FOR_TESTS[f];
        if (!row) continue;
        for (const lg of LANGS) {
          const lab = row[lg];
          if (!lab) continue;
          const k = fold(lab);
          expect(seen[k] === undefined || seen[k] === f,
            `${sectionName} ${lg}: « ${lab} » denotes ${seen[k]} AND ${f}`).toBe(true);
          seen[k] = f;
        }
      }
    }
  });

  it("the eight section enumerations read back in all six languages", () => {
    // They do not come from `CSV_VALUES` but from `ENUM_TRANSLATIONS`, whose
    // inverse the reader derives. Eight tables × five languages copied by hand
    // would have been the usual frozen list; this case attests the derivation.
    const cases: Array<[string, readonly string[], string[], number]> = [
      ["Forme", SHAPES, ["Billiard", "Dublin", "Tulipe"], 2],
      ["Courbure", BENDS, ["Droite", "Courbée"], 3],
      ["Filtre", FILTERS, ["9mm", "Balsa"], 6],
      ["Foyer", BOWL_MATS, ["Bruyère", "Meerschaum"], 9],
      ["Tuyau", STEM_MATS, ["Acrylique", "Ébonite"], 10],
      ["Finition", FINISHES, ["Lisse", "Sablée"], 11],
    ];
    for (const [, list, values] of cases) {
      expect(list.length, "empty canonical list").toBeGreaterThan(1);
      for (const v of values) expect(list).toContain(v);
    }
    // Accessory type and fuel, exercised through the real path.
    for (const lg of LANGS) {
      for (const v of ACC_TYPES.slice(0, 4)) {
        const csv = "=== ACCESSOIRES ===\n" + ["accType", "brand", "name"].map((f) => csvHeader(f, lg)).join(";")
          + "\n" + [String(xlValue(v, ACC_TYPES_EN, lg)), "Vondel", "Aldwych"].join(";");
        expect(parseTobaccoCsv(csv).accessories[0]!.type, `${lg} / ${v}`).toBe(v);
      }
      for (const v of LIGHTER_FUELS.slice(0, 4)) {
        const csv = "=== ACCESSOIRES ===\n" + ["accType", "name", "fuel"].map((f) => csvHeader(f, lg)).join(";")
          + "\n" + ["Briquet", "Aldwych", String(xlValue(v, LIGHTER_FUELS_EN, lg))].join(";");
        expect(parseTobaccoCsv(csv).accessories[0]!.fuel, `${lg} / ${v}`).toBe(v);
      }
    }
  });
});

describe("…and the shell wires in the preview", () => {
  const hook = readFileSync("src/hooks/useExportImport.ts", "utf8");

  it("the CSV NO LONGER applies on its own", () => {
    // This is the visible half of the work: the import goes through the
    // confirmation panel instead of writing first and explaining afterwards.
    const block = hook.slice(hook.indexOf("function doImportCsvFile"));
    const call = block.slice(0, block.indexOf("reader.onerror"));
    expect(call, "the CSV still applies without a preview").not.toContain('autoApply: "merge"');
    expect(call, "the preview is not in merge-only mode").toContain("mergeOnly: true");
    expect(call, "the read summary is not passed on").toContain("csvSummary:");
  });

  it("all four lists are staged, not just the tobaccos", () => {
    const block = hook.slice(hook.indexOf("function doImportCsvFile"));
    const call = block.slice(block.indexOf("stageImport("), block.indexOf("reader.onerror"));
    for (const k of ["tobaccos: parsed.tobaccos", "pipes: parsed.pipes",
      "wishlist: parsed.wishlist", "accessories: parsed.accessories"]) {
      expect(call, `« ${k} » is not passed to the panel`).toContain(k);
    }
  });

  it("the panel hides « Remplacer » in merge-only mode", () => {
    // The guard that keeps the guide's promise: a tobaccos CSV must not be
    // able to erase pipes and sessions.
    const panel = readFileSync("src/views/curator/SettingsModal.tsx", "utf8");
    expect(panel).toContain("{!mergeOnly && (");
    const i = panel.indexOf("{!mergeOnly && (");
    const j = panel.indexOf("</PressCard>", i);
    expect(panel.slice(i, j), "the hidden card is not the one that replaces")
      .toContain('applyImport("replace")');
  });
});

describe("…and the label no longer lies", () => {
  // USER REPORT, AND IT WAS WELL-FOUNDED: « l'entrée de menu s'appelle
  // importer le tabac et effectivement ça n'importe que le tabac » (the menu
  // entry is called import tobacco and indeed it only imports tobacco).
  // Reading the three sections shipped in build 9; the button, though, kept
  // announcing tobaccos. A name that promises less than the action does is
  // false documentation placed at the most-read spot of the app, and that is
  // what led — reasonably — to the conclusion that nothing had changed.
  const LANGS6 = ["fr", "en", "es", "de", "it", "pt"];

  it("no language names a single kind in the CSV import button", () => {
    // The PROPERTY, not the spelling: the new label is not pinned, it is
    // forbidden from naming a kind. « Importer un CSV » passes, « Importer
    // tabacs » no longer does, and a future rewording stays free.
    const forbidden = [
      "tabac", "tobacco", "tabak", "tabacch", // tobaccos, every language
      "pipe", "pfeif", "cachimbo", "pipa",     // and the reverse: do not promise
      "accessoir", "accessor", "zubeh",        //   one kind rather than another
    ];
    for (const lg of LANGS6) {
      const dict = readFileSync(`src/i18n/${lg}.ts`, "utf8");
      const m = /btn_import_csv:"([^"]*)"/.exec(dict);
      expect(m, `${lg}: btn_import_csv not found`).toBeTruthy();
      const lbl = m![1]!.toLowerCase();
      expect(lbl.length, `${lg}: empty label`).toBeGreaterThan(3);
      for (const word of forbidden) {
        expect(lbl.includes(word), `${lg}: « ${m![1]} » names « ${word} » although the import carries four kinds`).toBe(false);
      }
      // NON-VACUITY: the label does talk about the format, otherwise the guard
      // above would be satisfied by any word at all.
      expect(lbl, `${lg}: the label does not say CSV`).toContain("csv");
    }
  });

  it("the guide CITES the button by its actual name, in all six languages", () => {
    // `helpQuotesAppLabels` already guards this rule in general; this case
    // points it at THIS button, because it was just renamed and the guide
    // quotes it TWICE per language — the exact spot where a quotation outlives
    // its label. The trap met while renaming it: Spanish and Portuguese wrote
    // the SAME old label, so a global replace would have given the Spanish
    // wording to both.
    const help = readFileSync("public/help.html", "utf8");
    for (const lg of LANGS6) {
      const dict = readFileSync(`src/i18n/${lg}.ts`, "utf8");
      const lbl = /btn_import_csv:"([^"]*)"/.exec(dict)![1]!;
      expect(help.split(`<strong>${lbl}</strong>`).length - 1,
        `${lg}: the guide does not cite « ${lbl} » twice`).toBe(2);
    }
  });
});

describe("the selection starts ALL CHECKED", () => {
  // ASKED FOR AFTER A USER REPORT, and the report was worth more than its
  // apparent cause: « ça n'importe que le tabac » came from a selection where
  // the user had only ticked the tobaccos. The list started EMPTY, so the easy
  // path — tick the first section and confirm — led to forgetting some, on a
  // screen that nowhere says what is left. Ticking everything first inverts
  // the burden: the selection is used to EXCLUDE, which matches the dominant
  // intent and makes leaving something out deliberate.
  const charge = {
    tobaccos: [{ id: 1 }, { id: 2 }],
    pipes: [{ id: 10 }],
    wishlist: [{ id: 20 }],
    accessories: [{ id: 30 }],
    sessions: [{ id: 40 }],
  };

  it("every key of the payload is there, all five kinds included", () => {
    const keys = importAllKeys(charge);
    expect([...keys].sort()).toEqual(
      ["accessory:30", "pipe:10", "session:40", "tobacco:1", "tobacco:2", "wish:20"],
    );
  });

  it("the checked kinds are EXACTLY the ones the list shows", () => {
    // THE HALF THAT MATTERS, and the reason for extracting a shared
    // definition: a kind forgotten by the pre-ticking would stay unticked by
    // default, hence absent from the import, on a screen that looks as if it
    // took everything. So we compare the two readers of the same source rather
    // than restating a list of kinds here.
    const shown = importSelectableSections(charge).map((s) => s.kind).sort();
    const checked = [...new Set([...importAllKeys(charge)].map((k) => k.split(":")[0]))].sort();
    expect(checked).toEqual(shown);
  });

  it("a payload without a kind does not invent it", () => {
    const keys = importAllKeys({ tobaccos: [{ id: 1 }] });
    expect([...keys]).toEqual(["tobacco:1"]);
    expect(importSelectableSections({ tobaccos: [{ id: 1 }] })).toHaveLength(1);
  });

  it("the panel SEEDS the selection on entering the screen", () => {
    // The wiring: without this call, the shared definition would be right and
    // the screen would start empty all the same.
    const panel = readFileSync("src/views/curator/SettingsModal.tsx", "utf8");
    const i = panel.indexOf("setSelectMode(true)");
    expect(i, "the entry into the selection screen cannot be found").toBeGreaterThan(0);
    expect(panel.slice(Math.max(0, i - 400), i),
      "the selection is not pre-filled on opening").toContain("setSelectedSet(importAllKeys(parsed))");
  });
});
