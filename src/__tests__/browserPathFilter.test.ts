// THE PATH FILTER OF THE BROWSER CAMPAIGNS — and why it cannot be left to
// review.
//
// `.github/workflows/browser.yml` only triggers on files that can change a
// rendered pixel. The saving is modest and MEASURED — four runs out of
// twenty, all of them pure test or documentation commits — but the mechanism
// itself is a HAND-WRITTEN LIST OF PATHS, i.e. exactly the class of frozen
// list this repository has found six times (the six silent language
// fallbacks, the layout checker's default, the `reset.html` list, the
// `useStartupNotice` one…). Its failure mode is the worst there is: **it
// keeps looking green after it has stopped covering**, since a workflow that
// is not triggered reports nothing at all.
//
// THE BURDEN IS THEREFORE INVERTED. The test does not restate the list — that
// would be a second source of truth, the drift this repository keeps paying
// for. It walks the files TRACKED by git and requires each one to be in one
// of two states:
//
//   · covered by a filter pattern → it triggers the campaign;
//   · covered by a NAMED exemption below, carrying its reason.
//
// Anything that is neither fails the suite, naming itself. A new file under
// `src/` is therefore covered automatically; a seventh top-level directory
// cannot drop out of coverage silently.

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";

const WF = ".github/workflows/browser.yml";
const wf = readFileSync(WF, "utf8");

/**
 * The patterns, and the engine that applies them, are those of
 * `scripts/browserScope.cjs` — the script that decides AT DEPLOY TIME whether
 * the campaign runs. This file used to have its own copy, written for itself
 * alone; since the same list also serves `deploy.yml`, two engines could have
 * diverged, and the test would have guarded a filter the deploy does not
 * apply. A single engine: the one that runs is the one that is checked.
 *
 * It stays deliberately poor (a literal path, or a prefix followed by `**`,
 * optionally negated) and THROWS on any other form, otherwise a richer syntax
 * introduced later would make this guard silent.
 */
const scope = createRequire(import.meta.url)("../../scripts/browserScope.cjs") as {
  patterns: (wf: string) => string[];
  triggers: (file: string, pats: string[]) => boolean;
};
function patterns(): string[] {
  expect(wf.indexOf("paths: &browser_paths"), "the `&browser_paths` anchor has disappeared from the workflow").toBeGreaterThan(-1);
  return scope.patterns(wf);
}
const triggers = scope.triggers;

/**
 * WHAT CANNOT CHANGE A PIXEL — each entry is a decision, not a convenience.
 * Short by construction: as soon as an exemption needs an awkward sentence,
 * the file should be triggering the campaign.
 */
const INERT: Array<{ re: RegExp; why: string }> = [
  { re: /^src\/__tests__\//, why: "tests do not enter the measured bundle" },
  { re: /^CLAUDE\.md$/, why: "internal documentation, never rendered" },
  // The six files the `CLAUDE.md` narrative was moved into at the split: same
  // nature, same reason. They are read by `doc:check` (`docChecks.DOC_FILES`),
  // never by the bundle.
  { re: /^docs\/.*\.md$/, why: "internal documentation, never rendered" },
  { re: /^README|^LICENSE|^SECURITY\.md$/, why: "repository documentation" },
  // The ROOT CNAME, not to be confused with `public/CNAME`, which is copied
  // into `dist/` and therefore triggers the campaign via `public/**`. This one
  // is the domain GitHub Pages reads; it builds nothing.
  { re: /^CNAME$/, why: "GitHub Pages domain, outside the built artifact" },
  { re: /^\.github\/workflows\/(?!browser\.yml|deploy\.yml)/, why: "the other workflows do not build the measured artifact" },
  { re: /^\.github\/(?!workflows\/)/, why: "repository configuration (dependabot, templates)" },
  { re: /^scripts\//, why: "tooling — the FIVE scripts that carry the campaigns are themselves in the filter" },
  { re: /^eslint-rules\//, why: "lint rules: they fail at build time, they render nothing" },
  // This test reads `git ls-files`: an UNTRACKED file escapes it, so it passed
  // locally before the commit that added `workers/` and only went red in CI.
  // Run the suite AFTER `git add` when adding files.
  { re: /^workers\//, why: "Cloudflare Worker deployed separately, never copied into dist/" },
  { re: /^\.githooks\//, why: "local git hooks (commit-title rule), never part of the build" },
  { re: /^(eslint\.config\.js|tsconfig[^/]*\.json|knip\.json|vitest[^/]*|\.npmrc|\.gitignore|\.lighthouserc\.json)$/,
    why: "tooling configuration, outside the dist/ build chain" },
];

function inertReason(file: string): string | null {
  for (const e of INERT) if (e.re.test(file)) return e.why;
  return null;
}

const tracked = execFileSync("git", ["ls-files"], { encoding: "utf8" })
  .split("\n").map((s) => s.trim()).filter(Boolean);

describe("the path filter of the browser campaigns", () => {
  const pats = patterns();

  it("the list is readable and non-empty (non-vacuity)", () => {
    // Without this, a renamed anchor would make the WHOLE sweep below pass for
    // lack of any pattern — green having checked nothing.
    expect(pats.length).toBeGreaterThanOrEqual(10);
    expect(pats).toContain("src/**");
    expect(pats).toContain("public/**");
  });

  it("the repository is readable (non-vacuity)", () => {
    expect(tracked.length).toBeGreaterThan(300);
  });

  it("every tracked file triggers the campaign OR carries an exemption", () => {
    const orphans = tracked.filter((f) => !triggers(f, pats) && !inertReason(f));
    expect(orphans,
      "these files would NOT trigger the campaigns and are declared inert nowhere — " +
      "either add them to the filter, or record the reason in INERT")
      .toEqual([]);
  });

  it("no exemption is dead", () => {
    // An exemption that no longer covers anything is a dormant licence: it
    // protects no file and will whitewash the first one that falls under it.
    const dead = INERT.filter((e) => !tracked.some((f) => e.re.test(f)));
    expect(dead.map((e) => String(e.re))).toEqual([]);
  });

  it("the five scripts that CARRY the campaigns trigger the campaign", () => {
    // The `^scripts/` exemption is broad; these four must be carved out of it,
    // or a widened checker would ship without ever having been exercised —
    // « le câblage est ce qui pourrit » (the wiring is what rots), again.
    for (const s of ["scripts/i18n-layout.cjs", "scripts/theme-contrast.cjs",
                     "scripts/parallelRun.cjs", "scripts/distFreshness.cjs",
                     // The fifth decides AT DEPLOY TIME to run the campaign and
                     // splits it; deploy.yml carries it. Both are its wiring.
                     "scripts/browserScope.cjs", ".github/workflows/deploy.yml",
                     // The offline-launch checker (build 57).
                     "scripts/offline-launch.cjs"]) {
      expect(triggers(s, pats), s + " does not trigger the campaigns").toBe(true);
    }
  });

  it("a tests-only commit triggers nothing, a view commit does", () => {
    // Both directions of the decision, one line each: without the second, a
    // filter that no longer caught anything would pass for thrifty.
    expect(triggers("src/__tests__/curator/HomeViewV2.test.tsx", pats)).toBe(false);
    expect(triggers("src/views/curator/HomeViewV2.tsx", pats)).toBe(true);
    expect(triggers("src/hooks/useGdriveSync.ts", pats),
      "a hook can write a status that Réglages displays — and Réglages is a screen of the matrix").toBe(true);
    expect(triggers("public/help.html", pats),
      "the guide IS a screen of the matrix").toBe(true);
  });

  it("this workflow NO LONGER fires on push — deploy.yml guards main", () => {
    // REVERSAL, recorded on the assertion rather than rewritten silently.
    // This case required `push:`, arguing that « un filtre limité aux pull
    // requests ne se déclencherait presque jamais, la convention étant de
    // pousser directement sur main » (a filter limited to pull requests would
    // almost never fire, the convention being to push straight to main). The
    // argument held, and it was resolved from the other end: on main the
    // campaigns run INSIDE `deploy.yml`, where they hold the artifact back.
    // Keeping them here too would run 864 renders twice for a single commit.
    const code = wf.replace(/^\s*#[^\n]*$/gm, "");
    expect(code, "the push trigger is back: the campaigns would run twice on main")
      .not.toMatch(/^\s*push:\s*$/m);
    expect(wf).toMatch(/^\s*pull_request:\s*$/m);
    expect(wf).toMatch(/^\s*workflow_dispatch:\s*$/m);
  });

  it("and deploy.yml does carry the campaigns instead", () => {
    // Without this case, the removal above would amount to deleting the
    // coverage: green with nothing left measuring main.
    const dep = readFileSync(".github/workflows/deploy.yml", "utf8");
    expect(dep).toContain("npm run theme:contrast");
    expect(dep).toContain("npm run i18n:layout");
  });
});
