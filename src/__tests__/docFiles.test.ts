/**
 * THE PROJECT DOCUMENT IS SEVEN FILES, AND THE GATES MUST SEE ALL OF THEM.
 *
 * `CLAUDE.md` is injected in full into every session AND every subagent.
 * MEASURED at 1.08 MB (~270k tokens), it crowded subagents out of their own
 * context: three probing agents out of four died before their first probe,
 * and the only survivor was the one whose target fitted in a single view. The
 * narrative was therefore moved VERBATIM into `docs/*.md` — nothing was
 * rewritten or summarised, which is the only form of split that does not lose
 * the REASONING this document exists to carry.
 *
 * WHAT THIS FILE GUARDS IS NOT THE SPLIT, IT IS THAT THE GATES KEEP READING
 * THE WHOLE. Four gates of `doc-check.cjs` grep this document: « tout module
 * de `src/utils/` y est nommé » (every `src/utils/` module is named there)
 * (2), the same for `src/hooks/` (3), « toute clé de stockage figure dans la
 * table » (every storage key appears in the table) (4), and the repository
 * tree (9). Each is a gate that, deprived of its subject, reports NOTHING —
 * that is, reads exactly like a clean repository. It is this repository's
 * oldest failure shape (`prune` red for nine releases under prose announcing
 * it green), and a split into files is precisely the opportunity to repeat
 * it: all it takes is adding a `docs/*.md` without registering it in
 * `DOC_FILES`.
 *
 * THE BURDEN IS THEREFORE INVERTED, as in `browserPathFilter.test.ts`: rather
 * than restating the list — which would teach nothing, since a list written
 * twice always agrees with itself — we walk the files git TRACKS and require
 * each one to be covered.
 */

import { describe, it, expect } from "vitest";
import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";

const D = createRequire(import.meta.url)("../../scripts/docChecks.cjs");
const DOC_FILES: string[] = D.DOC_FILES;

/** The top-level `.md` files git tracks, excluding dependencies and artifacts. */
function docsTrackedByGit(): string[] {
  const out = execSync("git ls-files 'docs/*.md' 'docs/**/*.md'", { encoding: "utf8" });
  return out.split("\n").map((l) => l.trim()).filter(Boolean);
}

describe("DOC_FILES covers the whole document", () => {
  it("lists files that exist, without duplicates, with CLAUDE.md first", () => {
    expect(DOC_FILES.length, "empty list — every gate would read nothing").toBeGreaterThan(1);
    expect(new Set(DOC_FILES).size, "duplicate in DOC_FILES").toBe(DOC_FILES.length);
    // The first one stays `CLAUDE.md`: it is the file the tooling loads
    // automatically, hence the one that must carry the normative core.
    expect(DOC_FILES[0]).toBe("CLAUDE.md");
    for (const f of DOC_FILES) expect(existsSync(f), f + " is listed but missing").toBe(true);
  });

  it("every git-tracked `docs/*.md` is in it", () => {
    // THE HALF THAT MATTERS. A doc file added and not registered here is
    // invisible to the four gates: they keep passing while no longer examining
    // their subject. That is the point of the inversion — start from the
    // repository, never from the list.
    const tracked = docsTrackedByGit();
    expect(tracked.length, "no tracked docs/*.md — the walk is empty, so the case is hollow")
      .toBeGreaterThan(0);
    const missing = tracked.filter((f) => !DOC_FILES.includes(f));
    expect(missing, "doc files escape the gates").toEqual([]);
  });
});

describe("the concatenation still carries what the gates look for in it", () => {
  const whole = DOC_FILES.map((f) => readFileSync(f, "utf8")).join("\n");

  it("the four subjects of gates 2/3/4/9 are present", () => {
    // Not a restatement of the split — these four headings are what the gates
    // SLICE or GREP, so moving one of them into an unlisted file would make it
    // disappear here first. Gate 9 would fail loudly (« section not found »);
    // gates 2/3/4, for their part, would simply find nothing more to complain
    // about.
    for (const title of [
      "## Repository Structure",
      "## Custom Hooks",
      "## Pure Utility Functions",
      "## localStorage / sessionStorage Keys Reference",
    ]) {
      expect(whole.includes(title), "heading missing from the concatenation: " + title).toBe(true);
    }
  });

  it("the repository tree still parses, wherever it lives", () => {
    const { paths, errors } = D.extractTreePaths(whole, "## Repository Structure");
    expect(errors).toEqual([]);
    expect(paths.length).toBeGreaterThan(50);
  });
});

describe("…and `doc-check.cjs` DOES read this list", () => {
  it("the gate takes DOC_FILES and keeps no copy of it", () => {
    // THE WIRING IS WHAT ROTS — the lesson already paid for on
    // `chooseAutoSaveTarget` and `reDeductRestoredSessions`: a perfect list and
    // a caller that does not read it make one guarantee, not two. A second
    // copy in `doc-check.cjs` would be free to diverge silently.
    const gate = readFileSync("scripts/doc-check.cjs", "utf8");
    expect(gate).toContain("docChecks.DOC_FILES");
    expect(
      /const\s+DOC_FILES\s*=/.test(gate),
      "doc-check.cjs redeclares DOC_FILES — two lists, only one will get fixed",
    ).toBe(false);
  });

  it("CLAUDE.md indexes the moved files", () => {
    // The core must say WHERE the rest went, otherwise the split merely hides
    // the documentation from whoever looks for it.
    const core = readFileSync("CLAUDE.md", "utf8");
    for (const f of DOC_FILES.slice(1)) {
      expect(core.includes(f), "CLAUDE.md does not point to " + f).toBe(true);
    }
  });
});
