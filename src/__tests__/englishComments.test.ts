// What a developer reads is in English (CLAUDE.md, convention 8): if the code
// is taken over, the next developer must be able to read it. The 19 Dec 2026
// pass translated ~6,500 comment lines and ~1,400 test strings; this test keeps
// new French prose out. It reads (1) the COMMENTS of every tracked code and
// config file (TS/JS, YAML, HTML, JSONC, .gitignore/.npmrc/.env, *.txt) and
// (2) in test files, the suite/test TITLES and the MESSAGE of expect/assert;
// (3) in tooling (scripts/, eslint-rules/, vite/eslint config, .github YAML),
// EVERY string — check output, rule messages, CI step names. Nothing else —
// UI strings, i18n dictionaries, AI prompts and test data stay French. Quotations (« … », "…", `…`) are ignored, so English text may still
// cite a French UI label or the user's own words. Classifier:
// scripts/commentLanguage.cjs.
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

const ROOT = join(__dirname, "..", "..");
const lang = createRequire(import.meta.url)("../../scripts/commentLanguage.cjs") as {
  isFrenchProse: (text: string) => boolean;
  frenchComments: (t: typeof ts, file: string, text: string) => { start: number; end: number; excerpt: string }[];
  frenchTestStrings: (t: typeof ts, file: string, text: string) => { line: number; excerpt: string }[];
  frenchToolStrings: (t: typeof ts, file: string, text: string) => { line: number; excerpt: string }[];
  SCANNED: RegExp;
  TOOLING: RegExp;
};

const files = execFileSync("git", ["ls-files"], { cwd: ROOT, encoding: "utf8" })
  .split("\n")
  .filter(f => lang.SCANNED.test(f) && !f.startsWith("node_modules/") && existsSync(join(ROOT, f)));
const testFiles = files.filter(f => /\.test\.(ts|tsx|js|jsx|cjs|mjs)$/.test(f));
// The classifier's own French word lists are data, not messages.
const toolFiles = files.filter(f => lang.TOOLING.test(f) && f !== "scripts/commentLanguage.cjs");

describe("code comments are in English", () => {
  it("scans the repository (non-vacuity)", () => {
    expect(files.length, "git ls-files returned too few code files").toBeGreaterThan(400);
    expect(files.some(f => f.endsWith(".yml")), "no YAML file scanned").toBe(true);
    expect(files.some(f => f.endsWith(".html")), "no HTML file scanned").toBe(true);
    for (const f of [".gitignore", ".npmrc", ".env", "public/robots.txt", "workers/contact/wrangler.jsonc"]) {
      expect(files, `${f} is not scanned`).toContain(f);
    }
    expect(testFiles.length, "too few test files scanned").toBeGreaterThan(300);
    for (const f of ["scripts/doc-check.cjs", "eslint-rules/no-storage-read-after-remove.cjs", "vite.config.js", ".github/workflows/deploy.yml"]) {
      expect(toolFiles, `${f} is not scanned as tooling`).toContain(f);
    }
  });

  it("the classifier flags French prose and spares English that quotes French", () => {
    expect(lang.isFrenchProse("Ce bouton ouvre la modale quand l'utilisateur a déjà une sauvegarde.")).toBe(true);
    expect(lang.isFrenchProse("The button opens « Restaurer la sauvegarde » when a backup exists.")).toBe(false);
    expect(lang.isFrenchProse("Clamp the counter to an integer >= 1 before it is saved.")).toBe(false);
    expect(lang.frenchComments(ts, "x.ts", "const a = 1; // on garde la valeur car elle est déjà triée\n")).toHaveLength(1);
    expect(lang.frenchComments(ts, "x.ts", 'const s = "une chaîne en français, pas un commentaire";\n')).toHaveLength(0);
    expect(lang.frenchComments(ts, "x.tsx", "const p = <p>// Ceci est le texte visible de la page, pas un commentaire.</p>;\n")).toHaveLength(0);
    expect(lang.frenchComments(ts, "x.tsx", "const p = <p>{/* ce bloc est masqué quand la liste est vide */}</p>;\n")).toHaveLength(1);
    expect(lang.frenchComments(ts, "x.yml", "# ce job ne tourne que sur main\nname: x\n")).toHaveLength(1);
    expect(lang.frenchComments(ts, "x.html", "<p>Texte</p><!-- ce bloc est masqué pour les autres langues -->")).toHaveLength(1);
    expect(lang.frenchComments(ts, ".gitignore", "# fichiers générés par le build, à ne pas versionner\ndist/\n")).toHaveLength(1);
    expect(lang.frenchComments(ts, ".env", "VITE_X=a#b\n# Never a secret: these values are public identifiers.\n")).toHaveLength(0);
    const jsonc = '{\n  "name": "x",\n  // la limite est remise à zéro chaque jour à minuit\n  "max": 1\n}\n';
    expect(lang.frenchComments(ts, "w.jsonc", jsonc)).toEqual([expect.objectContaining({ start: 3, end: 3 })]);
  });

  it("the test-string scan reads titles and assertion messages, not data", () => {
    const src = [
      'describe("le formulaire garde la saisie quand on quitte la vue", () => {',
      '  it.each([1])("rejette la valeur quand elle est vide %s", () => {});',
      '  it("keeps « Annuler » visible", () => {',
      '    expect(x, "la valeur doit être conservée après la sauvegarde").toBe(1);',
      '    expect(t("btn")).toBe("Ce bouton ouvre la fenêtre de la sauvegarde");',
      '  });',
      '});',
    ].join("\n");
    expect(lang.frenchTestStrings(ts, "x.test.ts", src).map(r => r.line)).toEqual([1, 2, 4]);
  });

  it("the tooling scan reads every string of a script and every YAML value", () => {
    const js = [
      'console.error("check FAILED: " + n + " file(s) are missing");',
      'out.push(`le fichier ${f} est absent alors que la page le charge`);',
      'const msg = "Run « npm run build » first, then the check.";',
    ].join("\n");
    expect(lang.frenchToolStrings(ts, "scripts/x.cjs", js).map(r => r.line)).toEqual([2]);
    const yml = "steps:\n  - name: Vérifie que le build est à jour avant le déploiement\n  - run: npm test # lance les tests\n";
    expect(lang.frenchToolStrings(ts, ".github/workflows/x.yml", yml).map(r => r.line)).toEqual([2]);
  });

  it("no French comment in any tracked code file", () => {
    const bad: string[] = [];
    for (const f of files) {
      for (const c of lang.frenchComments(ts, f, readFileSync(join(ROOT, f), "utf8"))) {
        bad.push(`${f}:${c.start}${c.end > c.start ? `-${c.end}` : ""}  ${c.excerpt}`);
      }
    }
    expect(bad, "French comment(s) — translate to English (quote UI labels in « »)").toEqual([]);
  }, 30_000);

  it("no French string in tooling (script output, rule messages, CI)", () => {
    const bad: string[] = [];
    for (const f of toolFiles) {
      for (const r of lang.frenchToolStrings(ts, f, readFileSync(join(ROOT, f), "utf8"))) bad.push(`${f}:${r.line}  ${r.excerpt}`);
    }
    expect(bad, "French tooling text — translate to English (quote UI text in « »)").toEqual([]);
  }, 30_000);

  it("no French test title or assertion message", () => {
    const bad: string[] = [];
    for (const f of testFiles) {
      for (const r of lang.frenchTestStrings(ts, f, readFileSync(join(ROOT, f), "utf8"))) bad.push(`${f}:${r.line}  ${r.excerpt}`);
    }
    expect(bad, "French title/message — translate to English (quote UI text in « »)").toEqual([]);
  }, 30_000); // parses every tracked file: ~2.5 s here, kept clear of the 5 s default on a slow runner
});
