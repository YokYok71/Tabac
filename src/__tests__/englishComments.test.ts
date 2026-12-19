// Code comments are in English (CLAUDE.md, convention 8): if the code is taken
// over, the next developer must be able to read it. The 19 Dec 2026 pass
// translated ~6,500 comment lines; this test keeps new French prose out. It
// scans the COMMENTS of every tracked code file (TS/JS, YAML, HTML) — never
// strings, so UI text, i18n dictionaries and AI prompts stay French — and
// ignores quotations (« … », "…", `…`), so an English comment may still cite a
// French UI label or the user's own words. Classifier: scripts/commentLanguage.cjs.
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
};

const CODE = /\.(ts|tsx|js|jsx|cjs|mjs|ya?ml|html)$/;
const files = execFileSync("git", ["ls-files"], { cwd: ROOT, encoding: "utf8" })
  .split("\n")
  .filter(f => CODE.test(f) && !f.startsWith("node_modules/") && existsSync(join(ROOT, f)));

describe("code comments are in English", () => {
  it("scans the repository (non-vacuity)", () => {
    expect(files.length, "git ls-files returned too few code files").toBeGreaterThan(400);
    expect(files.some(f => f.endsWith(".yml")), "no YAML file scanned").toBe(true);
    expect(files.some(f => f.endsWith(".html")), "no HTML file scanned").toBe(true);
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
  });

  it("no French comment in any tracked code file", () => {
    const bad: string[] = [];
    for (const f of files) {
      for (const c of lang.frenchComments(ts, f, readFileSync(join(ROOT, f), "utf8"))) {
        bad.push(`${f}:${c.start}${c.end > c.start ? `-${c.end}` : ""}  ${c.excerpt}`);
      }
    }
    expect(bad, "French comment(s) — translate to English (quote UI labels in « »)").toEqual([]);
  }, 30_000); // parses every tracked file: ~2.5 s here, kept clear of the 5 s default on a slow runner
});
