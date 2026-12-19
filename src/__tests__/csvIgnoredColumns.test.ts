/**
 * IGNORED COLUMNS — the report, and the list that stops it from crying wolf.
 *
 * A header column the reader cannot place used to be skipped IN SILENCE: the
 * import succeeded, the report said nothing, and the user discovered later
 * that « Blend » or « Tin date » had never arrived. It is the failure shape
 * this repository has already paid for on the unrecognised status — a
 * perfect-looking row, with a piece cut off — and it strikes precisely the
 * first population of a cellar, the one moment when the user has nothing to
 * compare against.
 *
 * TWO HALVES, and the second is the more fragile:
 *
 *  • the report must SEE a foreign column;
 *  • it must stay SILENT on the columns the application writes itself and
 *    deliberately does not read back. Without that it would fire on EVERY
 *    round trip of an export — the most common use of the import — accusing
 *    the app of its own columns. A warning that is wrong every single time is
 *    a warning people learn to stop reading, which would destroy the value of
 *    the real ones.
 *
 * `CSV_UNREAD_BY_DESIGN` is written by hand, so it is the class of frozen list
 * found six times in this repository. The burden is inverted here: we read the
 * columns `buildCsvLines` ACTUALLY writes and require each one to be readable
 * OR registered in the list. A new, unread export column turns red, instead of
 * becoming a permanent false alarm on the user's side — that is, in the one
 * place where nobody would see it.
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  parseTobaccoCsv, CSV_UNREAD_BY_DESIGN, MAX_IGNORED_COLUMNS,
  csvHeader, _CSV_COLUMNS_FOR_TESTS,
} from "../utils/csvImport";

const LANGS = ["fr", "en", "es", "de", "it", "pt"];

/** The columns the tobacco export writes, read from the export's source.
 *
 *  READ BACK RATHER THAN COPIED: a copied list always agrees with itself and
 *  never with the application. It is the first array of fields that
 *  `buildCsvLines` pushes, the tobaccos block's. */
function colonnesDeLExportTabac(): string[] {
  const src = readFileSync("src/hooks/useExportImport.ts", "utf8");
  const i = src.indexOf("function buildCsvLines");
  expect(i, "buildCsvLines not found — the test would measure nothing").toBeGreaterThan(0);
  const bloc = /\(\[([\s\S]*?)\] as const\)/.exec(src.slice(i));
  expect(bloc, "first field array not found").toBeTruthy();
  return [...bloc![1]!.matchAll(/"([A-Za-z]+)"/g)].map((m) => m[1]!);
}

describe("ignored columns — the report", () => {
  it("a foreign column is REPORTED, with its original label", () => {
    // The use case: a cellar built in a personal spreadsheet.
    //
    // THE LABELS ARE VERIFIED FOREIGN BELOW, NOT ASSUMED TO BE. My first
    // version took « Blend » for an unknown column; it is the ENGLISH alias of
    // « Composition », so perfectly well read, and the case measured the
    // opposite of what it announced. The header table covers six languages:
    // a hunch about what it ignores is worth nothing.
    const csv = "Marque;Nom;Tin date;Rayon\nHalvorsen;Brackwater;2021;3";
    const r = parseTobaccoCsv(csv);
    expect(r.tobaccos.length, "the import must SUCCEED — the ignored column is not an error").toBe(1);
    expect(r.headers, "« Tin date » would then be read — the sample is hollow").not.toContain("dateProduction");
    expect(r.badColumn).toBe(2);
    expect(r.ignoredColumns).toEqual(["Tin date", "Rayon"]);
    // The label is returned RAW: the user must recognise what they read in
    // their spreadsheet, not a folded form they never wrote.
    expect(r.ignoredColumns.join(""), "labels folded instead of raw")
      .not.toContain("tin date");
  });

  it("they reach the issue list, on the header row", () => {
    // This is what makes them appear in the existing panel without touching a
    // component: the panel groups by `kind` and displays `row`.
    const r = parseTobaccoCsv("Marque;Nom;Qté\nHalvorsen;Brackwater;3");
    const cols = r.issues.filter((i) => i.kind === "column");
    expect(cols.length).toBe(1);
    expect(cols[0]!.row, "row 1 IS the header row").toBe(1);
    expect(cols[0]!.value).toBe("Qté");
  });

  it("an EMPTY or DUPLICATED column does not count", () => {
    // Spreadsheets produce empty headers galore (an erased scratch column, a
    // trailing semicolon): they designate no data. And a repeated column is
    // one column, not two problems.
    const r = parseTobaccoCsv("Marque;Nom;;Qté;Qté;\nHalvorsen;Brackwater;;3;3;");
    expect(r.badColumn).toBe(1);
    expect(r.ignoredColumns).toEqual(["Qté"]);
  });

  it("an UNREADABLE file still says what it read", () => {
    // Without identity, the import fails with « aucun tabac valide trouvé »
    // (no valid tobacco found) — a message that says what did not work
    // without saying why. This is the case where the labels read are worth
    // the most.
    const r = parseTobaccoCsv("Brand name;Product;Amount\nHalvorsen;Brackwater;50");
    expect(r.tobaccos.length).toBe(0);
    expect(r.badColumn).toBe(3);
    expect(r.ignoredColumns).toEqual(["Brand name", "Product", "Amount"]);
  });

  it("the list is bounded, the COUNT stays exact", () => {
    const n = MAX_IGNORED_COLUMNS + 10;
    const head = ["Marque", "Nom"].concat(
      Array.from({ length: n }, (_v, i) => "Inconnue" + i),
    ).join(";");
    const r = parseTobaccoCsv(head + "\nHalvorsen;Brackwater" + ";x".repeat(n));
    expect(r.badColumn, "the count was bounded along with the list").toBe(n);
    expect(r.ignoredColumns.length).toBe(MAX_IGNORED_COLUMNS);
  });
});

describe("…and it stays SILENT on our own columns", () => {
  it("an export round trip flags NOTHING, in all six languages", () => {
    // THE HALF THAT PROTECTS THE REPORT FROM ITSELF. If this case falls, every
    // re-import of an export accuses the application of its own « Âge » column.
    for (const lg of LANGS) {
      const head = colonnesDeLExportTabac().map((f) => csvHeader(f, lg)).join(";");
      const r = parseTobaccoCsv(head);
      expect(r.badColumn, `${lg} : ${r.ignoredColumns.join(", ")}`).toBe(0);
    }
  });

  it("EVERY export column is readable, or declared unread", () => {
    // THE INVERTED BURDEN. We do not restate the list: we walk what the export
    // writes and demand a justification for each missing one.
    const cols = colonnesDeLExportTabac();
    expect(cols.length, "no column read — the case would be hollow").toBeGreaterThan(20);
    expect(cols).toContain("brand");

    // THREE STATES AND NOT TWO — my first version of this case got it wrong
    // here, and the probe said so. A column can be READ, or unread and
    // DENOUNCED, or unread and SILENCED by the list; measuring "read" by
    // `badColumn === 0` conflates the last two, i.e. exactly the distinction
    // this file exists to guard. It is `headers` that says what the reader
    // placed, `badColumn` what it denounced.
    const nonLues = cols.filter(
      (f) => parseTobaccoCsv(["Marque", "Nom", csvHeader(f, "fr")].join(";")).headers.indexOf(f) < 0,
    );
    expect(nonLues.sort(), "an export column is neither read nor declared")
      .toEqual([...CSV_UNREAD_BY_DESIGN].sort());
  });

  it("no DEAD entry in the unread list", () => {
    // A dormant exemption would whitewash the first column that happened to
    // land on it. Each entry must designate a field that the export ACTUALLY
    // writes, that the reader ACTUALLY ignores, and that the list ACTUALLY
    // silences — all three, otherwise it is useless or masks something other
    // than what it announces.
    const cols = colonnesDeLExportTabac();
    for (const f of CSV_UNREAD_BY_DESIGN) {
      expect(cols, `« ${f} » is no longer written by the export`).toContain(f);
      expect(_CSV_COLUMNS_FOR_TESTS[f], `« ${f} » has no label`).toBeTruthy();
      const r = parseTobaccoCsv(["Marque", "Nom", csvHeader(f, "fr")].join(";"));
      expect(r.headers, `« ${f} » is READ — the exemption is dead`).not.toContain(f);
      expect(r.badColumn, `« ${f} » is not silenced by the list`).toBe(0);
    }
  });
});
