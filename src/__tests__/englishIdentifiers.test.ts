// Names are in English too (CLAUDE.md, convention 8). On 19 Dec 2026, 193
// French names were renamed, the last 40 only after an exhaustive review of
// all 9,622 declared identifiers — keyword lists had missed `MARQUE`, `JUSTE`,
// `ouverts`, `journalFilterCommune`. This test keeps new ones out: every name
// DECLARED in a tracked TS/JS file is split into words and checked against a
// closed list of French words (scripts/identifierLanguage.cjs). Names that are
// data — stored values used as map keys, the CSV header aliases, i18n keys —
// are exempt by rule, and the few remaining exceptions are listed by name.
//
// MEASURED when it was written: of the 167 distinct names renamed that day it
// flags 152. The 15 it misses are French words English also uses (`suite`,
// `pas`, `avant`, `fin`, `depart`…), left out of the list on purpose because
// flagging them would forbid good English names — review still covers those.
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

type Hit = { line: number; name: string; words: string[] };
const ROOT = join(__dirname, "..", "..");
const ids = createRequire(import.meta.url)("../../scripts/identifierLanguage.cjs") as {
  FRENCH_WORDS: Set<string>;
  ALLOWED: Map<string, string>;
  SCANNED: RegExp;
  wordsOf: (name: string) => string[];
  frenchWordsIn: (name: string, ignoreAllowed?: boolean) => string[];
  frenchIdentifiers: (file: string, text: string, ignoreAllowed?: boolean) => Hit[];
};

const files = execFileSync("git", ["ls-files"], { cwd: ROOT, encoding: "utf8" })
  .split("\n")
  .filter(f => ids.SCANNED.test(f) && existsSync(join(ROOT, f)));
const read = (f: string) => readFileSync(join(ROOT, f), "utf8");

describe("declared names are in English", () => {
  it("scans the repository (non-vacuity)", () => {
    expect(files.length, "git ls-files returned too few code files").toBeGreaterThan(400);
    for (const f of ["src/App.tsx", "src/AppContext.tsx", "scripts/doc-check.cjs", "src/__tests__/locationDrill.test.tsx"]) {
      expect(files, f + " is not scanned").toContain(f);
    }
  });

  it("splits names into words and flags the French ones", () => {
    expect(ids.wordsOf("journalFilterCommune")).toEqual(["journal", "filter", "commune"]);
    expect(ids.wordsOf("FORM_CASES_2")).toEqual(["form", "cases"]);
    for (const name of ["journalFilterCommune", "MARQUE", "ouverts", "JUSTE", "seuil", "aUneMarque"]) {
      expect(ids.frenchWordsIn(name), name + " should be flagged").not.toEqual([]);
    }
    for (const name of ["hasMark", "journalFilterCity", "makeEncryptionVerifier", "unknownCategories", "noteDate"]) {
      expect(ids.frenchWordsIn(name), name + " is English and must pass").toEqual([]);
    }
  });

  it("reads declared names only, and treats data keys as data", () => {
    const src = [
      "const seuil = 1;",                                 // 1: flagged
      "function f(marque: string) { return marque; }",    // 2: flagged (parameter)
      "const m = { Autre: 1, \"marque\": 2, nom: 3 };",  // 3: only `nom`
      "useMarque(seuil);",                                // 4: a call, not a declaration
    ].join("\n");
    const hits = ids.frenchIdentifiers("probe.ts", src).map(h => h.line + ":" + h.name);
    expect(hits).toEqual(["1:seuil", "2:marque", "3:nom"]);
  });

  it("every ALLOWED entry is still needed", () => {
    const declared = new Set<string>();
    for (const f of files) for (const h of ids.frenchIdentifiers(f, read(f), true)) declared.add(h.name);
    const stale = [...ids.ALLOWED.keys()].filter(name => !declared.has(name));
    expect(stale, "ALLOWED entries that no file declares any more — delete them").toEqual([]);
  }, 30_000);

  it("no tracked file declares a name with a French word", () => {
    const bad: string[] = [];
    for (const f of files) {
      for (const h of ids.frenchIdentifiers(f, read(f))) bad.push(f + ":" + h.line + "  " + h.name + "  (" + h.words.join(", ") + ")");
    }
    expect(bad, "Rename these in English (TypeScript rename, then grep the old name in strings), "
      + "or, if the name is DATA, see the exceptions in scripts/identifierLanguage.cjs:\n" + bad.join("\n")).toEqual([]);
  }, 30_000);
});
