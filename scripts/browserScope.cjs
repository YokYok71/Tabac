"use strict";
/**
 * MUST THIS DEPLOY BE MEASURED IN A BROWSER? AND IN HOW MANY PIECES?
 *
 * Two questions that `deploy.yml` asks on every push to main, and that it must
 * not settle by hand.
 *
 * 1. THE SCOPE. The two campaigns (`i18n:layout`, `theme:contrast`) cannot find
 *    anything on a commit that touches no file capable of changing a pixel — a
 *    commit of `.md`, of tests, of tooling. The filter already existed, for pull
 *    requests (`browser.yml`), and it had been REFUSED for the deploy for a
 *    precise reason: diffed against `github.event.before`, it has a hole, because
 *    `cancel-in-progress` cancels the intermediate runs — a view pushed, then
 *    documentation pushed right after, and the surviving run sees only the
 *    documentation. The view would ship unmeasured.
 *
 *    THE BASE HERE IS NOT THE PREVIOUS PUSH, IT IS THE LAST SUCCESSFULLY
 *    DEPLOYED COMMIT. A cancelled run deployed nothing, so its files stay in the
 *    next one's diff. By induction, every commit online was measured, or differs
 *    from the last measured commit only by files that render nothing. The hole
 *    is closed at its source rather than worked around.
 *
 *    FAIL-CLOSED, NO EXCEPTIONS: no base, unreadable base, diff impossible,
 *    manual dispatch → we measure. A gate skipped by mistake is the failure this
 *    repository has paid for most dearly; a gate that runs for nothing costs a
 *    few minutes.
 *
 *    THE PATH LIST IS NOT COPIED: it is read from `browser.yml` (anchor
 *    `&browser_paths`), which `browserPathFilter.test.ts` already guards against
 *    drift. One list, two uses.
 *
 * 2. THE SPLIT. The layout check ran as one job, six languages on 4 vCPUs,
 *    5 min 28 on its own. One job PER LANGUAGE ran them side by side (~4 min 07
 *    of rendering each, MEASURED, the new critical path), then one job per
 *    LANGUAGE × WIDTH: the widths are read from `DEFAULT_WIDTHS`, the checker's
 *    own default, for the same reason.
 *    The languages are read from the registry (`registryLangs()` in
 *    `i18n-layout.cjs`, which reads `src/i18n/languages.ts` — and not `LANGS`,
 *    which `--langs` or I18N_LAYOUT_LANGS narrow), NEVER written into the
 *    workflow: a literal matrix is exactly the frozen list that made the checker
 *    skip Portuguese for weeks. The union of the pieces is the full matrix by
 *    construction, and the test checks it.
 */

const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const ROOT = path.resolve(__dirname, "..");
const BROWSER_WF = ".github/workflows/browser.yml";

/** The `paths:` patterns of `browser.yml`, read from the file (no YAML dependency). */
function patterns(wfText) {
  const start = wfText.indexOf("paths: &browser_paths");
  if (start < 0) throw new Error("browserScope: the `&browser_paths` anchor has disappeared from " + BROWSER_WF);
  const rest = wfText.slice(start);
  const end = rest.indexOf("\n  workflow_dispatch:");
  if (end < 0) throw new Error("browserScope: the pattern list is not followed by workflow_dispatch");
  const pats = (rest.slice(0, end).match(/^\s*- "([^"]+)"/gm) || [])
    .map((l) => (l.match(/"([^"]+)"/) || [])[1])
    .filter(Boolean);
  if (!pats.length) throw new Error("browserScope: no pattern read in " + BROWSER_WF);
  return pats;
}

/**
 * A literal path, or a prefix followed by `**`, optionally negated by `!`.
 * A richer form THROWS instead of being ignored — otherwise a syntax added
 * later would silently make the filter narrower.
 */
function matches(pattern, file) {
  const p = pattern.startsWith("!") ? pattern.slice(1) : pattern;
  if (p.endsWith("/**")) return file.startsWith(p.slice(0, -2));
  if (!p.includes("*")) return file === p;
  throw new Error("browserScope: unrecognised pattern: " + pattern);
}

/** The last matching pattern decides, as in GitHub's filter. */
function triggers(file, pats) {
  let on = false;
  for (const p of pats) {
    if (!matches(p, file)) continue;
    on = !p.startsWith("!");
  }
  return on;
}

/** The campaign's pieces: the whole contrast check, then one language per job. */
function shards(langs, widths) {
  if (!Array.isArray(langs) || !langs.length) throw new Error("browserScope: no language in the registry");
  if (!Array.isArray(widths) || !widths.length) throw new Error("browserScope: no default width");
  const layout = [];
  for (const l of langs) {
    for (const w of widths) {
      layout.push({ name: "Layout — " + l + " · " + w + "px", check: "i18n:layout", langs: l, widths: String(w) });
    }
  }
  return [{ name: "Contrast — all palettes", check: "theme:contrast", langs: "", widths: "" }]
    .concat(layout)
    // The offline launch (build 57): one job, it is not split by any axis.
    .concat([{ name: "Offline launch", check: "offline:check", langs: "", widths: "" }]);
}

/**
 * The decision, pure: `base` is the last deployed commit (or empty), `changed`
 * the list of files modified since (or null if the diff failed).
 */
function decide({ event, base, changed, pats }) {
  if (event !== "push") return { browser: true, why: "trigger \"" + event + "\": full campaign" };
  if (!base) return { browser: true, why: "no successful deployment found: full campaign" };
  if (!Array.isArray(changed)) return { browser: true, why: "diff against " + base.slice(0, 7) + " failed: full campaign" };
  const hits = changed.filter((f) => triggers(f, pats));
  if (hits.length) {
    return { browser: true, why: hits.length + " rendered file(s) since " + base.slice(0, 7) + ", including " + hits.slice(0, 3).join(", ") };
  }
  return { browser: false, why: changed.length + " file(s) since " + base.slice(0, 7) + ", none changes a rendered pixel" };
}

function main() {
  const event = process.env.GITHUB_EVENT_NAME || "";
  const base = (process.env.BROWSER_SCOPE_BASE || "").trim();
  let changed = null;
  if (base) {
    try {
      changed = execFileSync("git", ["diff", "--name-only", base, "HEAD"], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
        .split("\n").map((s) => s.trim()).filter(Boolean);
    } catch (_e) { changed = null; }
  }
  const pats = patterns(fs.readFileSync(path.join(ROOT, BROWSER_WF), "utf8"));
  const d = decide({ event, base, changed, pats });
  const layout = require("./i18n-layout.cjs");
  const list = shards(layout.registryLangs(), layout.DEFAULT_WIDTHS);
  console.log("browserScope: " + (d.browser ? "MEASURE" : "skip") + " — " + d.why);
  console.log("browserScope: " + list.length + " shard(s): " + list.map((s) => s.name).join(" · "));
  const out = process.env.GITHUB_OUTPUT;
  if (out) {
    fs.appendFileSync(out, "browser=" + (d.browser ? "true" : "false") + "\n");
    fs.appendFileSync(out, "shards=" + JSON.stringify(list) + "\n");
  }
}

module.exports = { patterns, matches, triggers, shards, decide };

if (require.main === module) main();
