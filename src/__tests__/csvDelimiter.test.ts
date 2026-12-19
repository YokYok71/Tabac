// One single delimiter for everything the app WRITES — and reading stays
// agnostic.
//
// The four CSV outputs already produced `;`, but through THREE spellings in
// two modules: a `var sep = ";"` local to `buildCsvLines`, a literal
// `join(";")` four hundred lines further down in the SAME file for the
// template, and a `CATALOGUE_TEMPLATE_DELIM` in `userCatalogue`. Three copies
// of a single decision, hence three ways to diverge — the failure this
// repository keeps paying for (the tag predicate in four copies,
// `FAMILY_AGING_MAX` copied into the importer, `CATS` in the validator).
//
// WHAT THE DELIMITER DECIDES, and it is not the parsing: `detectDelim` sniffs
// the header line, so a comma-, semicolon- or tab-separated file imports
// identically. What changes is what happens when the file is DOUBLE-CLICKED —
// which is the whole point of a template. Excel takes its delimiter from the
// system list, and in every decimal-comma locale that is `;`; five of the
// app's six languages are such locales.
//
// These cases lock the PROPERTY (all writers agree, the reader is not
// constrained), never a spelling: they read `CSV_DELIM` rather than writing
// `";"`, otherwise they would be a fourth copy.

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { CSV_DELIM, detectDelim, parseTobaccoCsv } from "../utils/csvImport.ts";
import { buildCatalogueTemplateCsv, parseCatalogueCsv } from "../utils/userCatalogue.ts";

const HOOK = "src/hooks/useExportImport.ts";
const CAT = "src/utils/userCatalogue.ts";

/** Comments blanked out: several of them QUOTE `";"` in prose. */
function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/(^|[^:])\/\/[^\n]*/g, (_m, p) => p);
}

describe("one single separator for everything the app writes", () => {
  it("no writer hard-codes the separator again", () => {
    // The exact form that existed: `var sep = ";"` and `join(";")`.
    for (const path of [HOOK, CAT]) {
      const src = code(path);
      expect(src, `${path}: a literal separator is a fourth copy`)
        .not.toMatch(/join\(\s*"[;,]"\s*\)/);
      expect(src, `${path}: same for a local variable`)
        .not.toMatch(/\bsep\s*=\s*"[;,]"/);
    }
  });

  it("both modules do go through the shared constant", () => {
    // Non-vacuity: without this, the case above would pass on a file that had
    // stopped writing CSV.
    expect(code(HOOK)).toContain("CSV_DELIM");
    expect(code(CAT)).toContain("CSV_DELIM");
  });

  it("the catalogue template comes out with this separator", () => {
    const tpl = buildCatalogueTemplateCsv();
    const head = tpl.split(/\r?\n/)[0]!;
    expect(head).toContain(CSV_DELIM);
    expect(detectDelim(head), "a spreadsheet must open it in columns").toBe(CSV_DELIM);
  });

  it("a cell containing the separator is quoted, so it does not break the row", () => {
    // The guarantee that makes the choice safe whatever it is. The template
    // deliberately carries a sample line with a semicolon in its prose.
    const tpl = buildCatalogueTemplateCsv();
    const parsed = parseCatalogueCsv(tpl);
    expect(parsed.db, "the template must read itself back").toBeTruthy();
    expect(parsed.skippedNoIdentity).toBe(0);
  });
});

describe("READING stays agnostic — it is not the same decision", () => {
  const HEAD = "Marque;Nom;Poids (g);Prix (€)";

  it("a semicolon-separated file imports", () => {
    const r = parseTobaccoCsv(`${HEAD}\nVondel;Nº 7;50;12\n`);
    expect(r.tobaccos.length).toBe(1);
    expect(r.tobaccos[0]!.brand).toBe("Vondel");
  });

  it("a COMMA-separated file still imports — old exports depend on it", () => {
    // The point the constant must never endanger: the app has emitted
    // comma-separated files, and the user can produce one from any
    // English-language spreadsheet.
    const r = parseTobaccoCsv("Marque,Nom,Poids (g),Prix (€)\nVondel,Nº 7,50,12\n");
    expect(r.tobaccos.length).toBe(1);
    expect(r.tobaccos[0]!.brand).toBe("Vondel");
  });

  it("a comma-separated catalogue reads back identically", () => {
    const csv = "brand_key,brand_name,blend_name,category,cut\nVondel,Vondel,Nº 7,Anglais,Ribbon\n";
    const r = parseCatalogueCsv(csv);
    expect(r.db, "an already-loaded catalogue must lose nothing").toBeTruthy();
    expect(r.blends).toBe(1);
  });

  it("`detectDelim` is never constrained by the write constant", () => {
    // The forbidden direction, pinned: the sniffer decides when READING.
    expect(detectDelim("a,b,c")).toBe(",");
    expect(detectDelim("a;b;c")).toBe(";");
    expect(detectDelim("a\tb\tc")).toBe("\t");
  });
});

describe("the decimal comma survives the round trip", () => {
  it("a weight « 2,5 » goes through export and re-import", () => {
    // The reason `;` is consistent and not merely preferable: the app stores
    // weights AS TYPED, so a French cellar legitimately carries « 2,5 ». A file
    // whose delimiter IS the decimal mark is one editing mistake away from a
    // line cut in two.
    const line = ["Vondel", "Nº 7", "2,5", "12,90"].join(CSV_DELIM);
    const r = parseTobaccoCsv(`Marque${CSV_DELIM}Nom${CSV_DELIM}Poids (g)${CSV_DELIM}Prix (€)\n${line}\n`);
    expect(r.tobaccos.length, "the row must not be split").toBe(1);
    expect(r.tobaccos[0]!.lots[0]!.weightG).toBe("2.5");
  });
});
