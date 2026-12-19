// The CSV reader understands all six languages — and the error message
// already PROMISED it in five of them.
//
// This is the clearest form of the defect: `csv_import_empty` has always been
// translated and names, in each language, the two mandatory columns with that
// language's words — « Marca » and « Nombre » in Spanish, „Marke“ and „Name“
// in German. Yet `HEADER_ALIASES` knew only FRENCH and ENGLISH. A Spanish
// reader therefore followed the message to the letter and got the same
// message back. The app documented, in five languages, a contract it did not
// honour.
//
// The WRITER was French, and these lines said it had to stay so: a file
// exported under one language must re-import under another, and that only
// held as long as there was ONE canonical header form. The premise died at
// the next commit, when the reader learned all six languages — the writer now
// writes them all (`CSV_COLUMNS`). The sentence is corrected rather than
// deleted: what changed is its REASON, not an opinion.
//
// The ORDER, on the other hand, remains the guarantee: the READER first, the
// writer second. An old build reading a new file then finds neither brand nor
// name and fails LOUDLY, instead of reaching the Status column where the
// failure would be silent.
//
// These cases tie the promise to the behaviour: for each language, the words
// the message names are the ones handed to the reader.

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { parseTobaccoCsv, CSV_DELIM, csvHeader } from "../utils/csvImport.ts";
import { LANGUAGES } from "../i18n/languages.ts";

/** The two mandatory columns, as each language names them — DERIVED from
 *  the table the writer uses, never rewritten. They were copied here as long
 *  as the writer was French and had no such table; now that it has one, a
 *  copy would be a second source of truth, i.e. exactly the failure that
 *  `CSV_DELIM` and then `CSV_COLUMNS` closed. */
const IDENTITY: Record<string, [string, string]> = Object.assign(
  Object.create(null),
  Object.fromEntries(
    LANGUAGES.map((l) => [l.code, [csvHeader("brand", l.code), csvHeader("name", l.code)]]),
  ),
);

/** The word the app displays for an OPENED lot, per language (`lot_jar`). */
const JAR: Record<string, string> = Object.assign(Object.create(null), {
  fr: "Pot", en: "Jar", es: "Tarro", de: "Glas", it: "Barattolo", pt: "Frasco",
});

function dictValue(lang: string, key: string): string {
  const src = readFileSync(`src/i18n/${lang}.ts`, "utf8");
  const m = new RegExp(`\\b${key}:"((?:[^"\\\\]|\\\\.)*)"`).exec(src);
  expect(m, `${lang}.${key} must exist`).toBeTruthy();
  return m![1]!;
}

describe("the two mandatory columns, in all six languages", () => {
  it("the test table covers exactly the registry", () => {
    // Non-vacuity, and a guard for the seventh language: adding a dictionary
    // without teaching its headers to the reader would leave the message
    // promising columns the import refuses.
    const codes = LANGUAGES.map((l) => l.code).sort();
    expect(Object.keys(IDENTITY).sort()).toEqual(codes);
    expect(Object.keys(JAR).sort()).toEqual(codes);
  });

  for (const { code } of LANGUAGES) {
    const [brandCol, nameCol] = IDENTITY[code]!;

    it(`${code}: the error message names these two columns`, () => {
      // The « promise » half. Without it, the next case would check that the
      // reader accepts words the app recommends to nobody.
      const msg = dictValue(code, "csv_import_empty");
      expect(msg, `${code} must cite its brand column`).toContain(brandCol);
      expect(msg, `${code} must cite its name column`).toContain(nameCol);
    });

    it(`${code}: and a file written with these columns imports`, () => {
      // The « behaviour » half. It is exactly what a reader does after
      // reading the message.
      const head = [brandCol, nameCol].join(CSV_DELIM);
      const r = parseTobaccoCsv(`${head}\nVondel${CSV_DELIM}Nº 7\n`);
      expect(r.tobaccos.length, `${code}: following the message must work`).toBe(1);
      expect(r.tobaccos[0]!.brand).toBe("Vondel");
      expect(r.tobaccos[0]!.name).toBe("Nº 7");
    });

    it(`${code}: an « opened » lot no longer arrives SEALED`, () => {
      // The silent defect, and the worst of the four: `normStatus` returned ""
      // for a word it could not place, and the caller did `|| "cellar"`. The
      // row was otherwise perfect — an opened jar imported as a sealed tin,
      // without a word.
      const head = [brandCol, nameCol, "Statut"].join(CSV_DELIM);
      const r = parseTobaccoCsv(`${head}\nVondel${CSV_DELIM}Nº 7${CSV_DELIM}${JAR[code]}\n`);
      expect(r.tobaccos[0]!.lots[0]!.status).toBe("jar");
      expect(r.badStatus, "an understood word must flag nothing").toBe(0);
    });
  }
});

describe("an unreadable status is REPORTED, not silently sealed", () => {
  // The weight is there so that the row really produces a LOT: with no lot
  // data at all, `hasLot` is false and the status is not even read — which
  // is correct, but measures nothing.
  const head = ["Marque", "Nom", "Poids (g)", "Statut"].join(CSV_DELIM);
  const row = (st: string) => `Vondel${CSV_DELIM}Nº 7${CSV_DELIM}50${CSV_DELIM}${st}`;

  it("it falls back to cellar — the fallback stays — but it is counted", () => {
    const r = parseTobaccoCsv(`${head}\n${row("Zigzag")}\n`);
    expect(r.tobaccos[0]!.lots[0]!.status, "the fallback is kept").toBe("cellar");
    expect(r.badStatus, "…but it must no longer be silent").toBe(1);
    const issue = r.issues.find((i) => i.kind === "status");
    expect(issue, "and the row must be nameable").toBeTruthy();
    expect(issue!.value).toBe("Zigzag");
    expect(issue!.row, "the row counted as in a spreadsheet").toBe(2);
  });

  it("an EMPTY cell is not counted — it means « en cave »", () => {
    // The counter-case, and it carries the rule: most hand-written files have
    // no Status column at all. Counting the absence would fill the anomalies
    // panel on a perfectly healthy import.
    const r = parseTobaccoCsv(`${head}\n${row("")}\n`);
    expect(r.tobaccos[0]!.lots[0]!.status).toBe("cellar");
    expect(r.badStatus).toBe(0);
    expect(r.issues.filter((i) => i.kind === "status")).toEqual([]);
  });

  it("no Statut column at all is not counted either", () => {
    const r = parseTobaccoCsv(
      `Marque${CSV_DELIM}Nom${CSV_DELIM}Poids (g)\nVondel${CSV_DELIM}Nº 7${CSV_DELIM}50\n`,
    );
    expect(r.tobaccos[0]!.lots[0]!.status).toBe("cellar");
    expect(r.badStatus).toBe(0);
  });
});

describe("no alias overwrites another", () => {
  it("two languages may share a word, never for different fields", () => {
    // The rule that makes the widening safe, re-derived over the whole table.
    // A homograph is real: the Italian « Note » (tasting notes) folds to
    // `note`, which is already the French NOTE (rating) — hence `Voto` and
    // `Note di degustazione` on the Italian side.
    const src = readFileSync("src/utils/csvImport.ts", "utf8");
    const blk = src.slice(src.indexOf("var HEADER_ALIASES"));
    const body = blk.slice(0, blk.indexOf("};"));
    const pairs = [...body.matchAll(/"([^"]+)"\s*:\s*"(\w+)"/g)];
    expect(pairs.length, "the table must be found").toBeGreaterThan(100);

    const seen: Record<string, string> = Object.create(null);
    const clashes: string[] = [];
    for (const [, label, key] of pairs) {
      const l = label!, k = key!;
      if (seen[l] !== undefined && seen[l] !== k) clashes.push(`${l}: ${seen[l]} vs ${k}`);
      seen[l] = k;
    }
    expect(clashes, "a homograph would make one column read as another").toEqual([]);
  });

  it("the keys are already folded — otherwise they would never be found", () => {
    // `foldIndex` folds the lookup key, not the table: an entry with a
    // capital letter or an accent would be dead on arrival.
    const src = readFileSync("src/utils/csvImport.ts", "utf8");
    const blk = src.slice(src.indexOf("var HEADER_ALIASES"));
    const body = blk.slice(0, blk.indexOf("};"));
    for (const [, label] of body.matchAll(/"([^"]+)"\s*:\s*"\w+"/g)) {
      expect(label, `« ${label} » must be lower-case without accents`)
        .toBe(label!.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase());
    }
  });
});

describe("the guide only promises words the reader places", () => {
  // The « promise » half at the scale of the GUIDE, not just of the error
  // message. The six blocks now enumerate the words accepted by the Status
  // column (« Pot, Tarro, Glas, Barattolo, Frasco… ») — a sentence nothing
  // checked and which, hand-written in six languages, is exactly the kind of
  // list that drifts as soon as a word moves in `normStatus`.
  //
  // It can be checked mechanically, so it is: every word cited must import as
  // a jar. The converse — the app understands a word the guide does not
  // cite — is NOT a fault and is not asserted: the list ends with « … » and
  // serves as examples, not an inventory.
  const help = readFileSync("public/help.html", "utf8");

  function blockOf(code: string): string {
    const i = help.indexOf(`id="sec-${code}"`);
    expect(i, `the ${code} block must exist`).toBeGreaterThan(-1);
    const j = help.indexOf('id="sec-', i + 10);
    return help.slice(i, j > 0 ? j : help.length);
  }

  for (const { code } of LANGUAGES) {
    it(`${code}: every word cited for the Statut column imports as jar`, () => {
      const blk = blockOf(code);
      // The parenthesis immediately follows the column name, whatever it is in
      // that language (Statut / Status / Estado / Stato).
      const m = /(?:Statut|Status|Estado|Stato)<\/em>[^(]{0,120}\(([^)]+)\)/.exec(blk);
      expect(m, `${code}: the sentence about the Statut column must exist`).toBeTruthy();
      const words = m![1]!
        .replace(/<[^>]+>/g, "")
        .split(",")
        .map((w) => w.replace(/…/g, "").trim())
        .filter(Boolean);
      expect(words.length, `${code}: the list must not be empty`).toBeGreaterThanOrEqual(4);

      const head = ["Marque", "Nom", "Poids (g)", "Statut"].join(CSV_DELIM);
      for (const w of words) {
        const r = parseTobaccoCsv(`${head}\nVondel${CSV_DELIM}Nº 7${CSV_DELIM}50${CSV_DELIM}${w}\n`);
        expect(r.tobaccos[0]!.lots[0]!.status, `${code}: « ${w} » is cited, it must be understood`).toBe("jar");
        expect(r.badStatus, `${code}: « ${w} » must flag nothing`).toBe(0);
      }
    });
  }

  it("and no block claims any longer to know only FR/EN", () => {
    // The replaced sentence. It already CONTRADICTED itself — it announced
    // FR/EN aliases then named « Marca » and « Nombre » two words later — and
    // the reader did not yet prove it wrong. It does now.
    expect(help).not.toContain("FR/EN");
  });
});

describe("the yes/no of all six languages", () => {
  const head = ["Marque", "Nom", "A reprendre"].join(CSV_DELIM);
  const rebuy = (v: string) =>
    parseTobaccoCsv(`${head}\nVondel${CSV_DELIM}Nº 7${CSV_DELIM}${v}\n`).tobaccos[0]!.rebuy;

  it("accepts every language's YES", () => {
    for (const v of ["Oui", "Yes", "Sí", "Ja", "Sì", "Sim"]) {
      expect(rebuy(v), `« ${v} » must mean yes`).toBe(true);
    }
  });

  it("accepts every language's NO", () => {
    // `no` already covered es/it/pt through the English alias; only « nein » was missing.
    for (const v of ["Non", "No", "Nein", "Não"]) {
      expect(rebuy(v), `« ${v} » must mean no`).toBe(false);
    }
  });

  it("an unknown word stays undecided — neither yes nor no", () => {
    expect(rebuy("peut-être")).toBeNull();
  });
});
