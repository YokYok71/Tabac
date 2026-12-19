import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createRequire } from "node:module";

// The gates must gate the DEPLOY, not merely exist.
//
// The finding this locks: typecheck / lint / prune lived in
// `checks.yml` and size:check in `lighthouse.yml`, both running IN PARALLEL
// with `deploy.yml`. Neither could stop it. A push that failed any of them
// still uploaded its Pages artifact and shipped; the red X arrived afterwards,
// on a build users already had. An earlier release fixed "these gates run nowhere"; it
// did not fix "they gate nothing", and the difference is invisible in a green
// dashboard — which is why it survived.
//
// Deliberately NOT parsed as YAML: no YAML parser is a dependency here (adding
// one only for this would be flagged by knip), and the property under test is
// positional — does the gate appear before the upload? — which the raw text
// answers directly and without a schema to keep in sync.

const ROOT = resolve(__dirname, "../..");
const deploy = readFileSync(resolve(ROOT, ".github/workflows/deploy.yml"), "utf8");
const checks = readFileSync(resolve(ROOT, ".github/workflows/checks.yml"), "utf8");
// The two browser campaigns MOVED out of `checks.yml` into their own file.
// This is not tidying: `paths:` is a WORKFLOW filter, not a job filter, so
// splitting them out is what lets them run only when a file can actually
// change a pixel. See `browserPathFilter.test.ts`, which guards that filter —
// the path list is written by hand, i.e. the class of frozen list this repo
// has found six times.
const browser = readFileSync(resolve(ROOT, ".github/workflows/browser.yml"), "utf8");

// The jobs of deploy.yml, read by their header two spaces under `jobs:`.
// No YAML (see above): the question asked is « which text belongs to which
// job », which the indentation answers directly.
const jobsText = deploy.slice(deploy.indexOf("\njobs:\n"));
function jobNames(): string[] {
  return [...jobsText.matchAll(/^ {2}([a-z][\w-]*):\s*$/gm)].map((m) => m[1]!);
}
function jobBlock(name: string): string {
  const start = jobsText.search(new RegExp("^ {2}" + name + ":\\s*$", "m"));
  if (start < 0) return "";
  const rest = jobsText.slice(start + 1);
  const next = rest.search(/^ {2}[a-z][\w-]*:\s*$/m);
  return next < 0 ? rest : rest.slice(0, next);
}
const req = createRequire(import.meta.url);
const scope = req("../../scripts/browserScope.cjs") as {
  patterns: (wf: string) => string[];
  shards: (langs: string[], widths: number[]) => Array<{ name: string; check: string; langs: string; widths: string }>;
  decide: (o: object) => { browser: boolean; why: string };
};
const layoutMod = req("../../scripts/i18n-layout.cjs") as { registryLangs: () => string[]; DEFAULT_WIDTHS: number[] };
const registryLangs = layoutMod.registryLangs;
const DEFAULT_WIDTHS = layoutMod.DEFAULT_WIDTHS;

const UPLOAD = "upload-pages-artifact";

// Every gate that must hold the artifact back. `npm test` and `doc:check` are
// already in deploy.yml and pre-date this test; they are included so the list
// is the complete set of what gates a deploy, not just the part added last.
const GATES = [
  "npm test",
  "npm run doc:check",
  "npm run typecheck",
  "npm run lint",
  "npm run prune",
  "npm run size:check",
  // The two browser campaigns, brought into the deploy path to close the
  // window in which the build was on the phone without having been
  // measured. They are gates just like the four above: they must precede
  // the upload.
  "npm run theme:contrast",
  "npm run i18n:layout",
  // The offline launch (build 57): two defects reported from the iPhone,
  // reproduced, fixed — and replayed before every release.
  "npm run offline:check",
];
// `npm run catalogue:check` was a sixth gate. It read the
// catalogue the app shipped; the app ships none, so the script now REQUIRES a
// `--csv` argument and is a reviewer tool run against a delivery, not a gate
// with an input. A gate whose input no longer exists would either fail every
// push or pass having examined nothing — the vacuous pass this file is written
// against.

describe("deploy.yml — dot-files reach the site", () => {
  // `public/.well-known/security.txt` was built into dist/, carried by the run
  // artifact, and answered 404 online: `upload-pages-artifact` tars with
  // `--exclude=.[^/]*` unless told otherwise, and only the run artifact had
  // been told. BOTH steps that carry dist/ must keep hidden files.
  it("there is a dot-directory to protect (non-vacuity)", () => {
    expect(readFileSync(resolve(ROOT, "public/.well-known/security.txt"), "utf8")).toMatch(/^Contact:/m);
  });
  it("the Pages upload keeps hidden files", () => {
    const at = deploy.indexOf(UPLOAD);
    const step = deploy.slice(at, deploy.indexOf("- uses:", at + 1));
    expect(step, "upload-pages-artifact drops .well-known/ without this").toMatch(/^\s+include-hidden-files: true\s*$/m);
  });
  it("the run artifact that carries dist/ keeps hidden files", () => {
    const at = deploy.indexOf("actions/upload-artifact@");
    const step = deploy.slice(at, deploy.indexOf("\n\n", at));
    expect(step).toMatch(/name: dist/);
    expect(step).toMatch(/^\s+include-hidden-files: true\s*$/m);
  });
});

describe("deploy.yml — the gates gate the deploy", () => {
  it("uploads the Pages artifact exactly once (the anchor these assertions need)", () => {
    // Non-vacuity: if the upload step were renamed or removed, every
    // "appears before the upload" assertion below would pass trivially.
    const n = deploy.split(UPLOAD).length - 1;
    expect(n).toBe(1);
  });

  GATES.forEach((cmd) => {
    it(`runs \`${cmd}\` BEFORE the artifact upload`, () => {
      const at = deploy.indexOf(cmd);
      expect(at, `${cmd} is not in deploy.yml at all`).toBeGreaterThan(-1);
      expect(at).toBeLessThan(deploy.indexOf(UPLOAD));
    });
  });

  it("keeps checks.yml running on pull_request — it is the ONLY gate there", () => {
    // deploy.yml runs on push only. Dropping the pull_request trigger from
    // checks.yml while "the gates are in deploy.yml now" would leave PRs
    // completely unguarded — a plausible cleanup, so it is pinned.
    expect(checks).toMatch(/^\s*pull_request:\s*$/m);
  });

  it("does not let a failing gate be skipped by an earlier failure", () => {
    // Each gate after the first carries `!cancelled()` so one push reports
    // every class at once. Without it, the first failure short-circuits the
    // rest and a commit needs one re-run per problem.
    //
    // RE-SCOPED, not loosened: the gates used to share the build job, and
    // this read « every named step between typecheck and the upload ». They
    // have their own job now (`gates`, started beside the build), so it reads
    // that job — whose first named step, the tests, has nothing before it to
    // be skipped by.
    //
    // AND THEN THE SUITE LEFT TOO, into `tests`, split in two halves: the
    // halves are matrix jobs, so the equivalent of `!cancelled()` between them
    // is `fail-fast: false` — without it the first red half cancels the other.
    const steps = jobBlock("gates").split(/\n {6}- name: /).slice(1);
    // doc:check, typecheck, lint, prune — every one of them, none exempt.
    expect(steps.length).toBeGreaterThanOrEqual(4);
    steps.forEach((st) => expect(st).toContain("!cancelled()"));
    expect(jobBlock("tests")).toMatch(/^\s+fail-fast: false$/m);
  });

  it("splits the suite into halves whose UNION is the whole suite", () => {
    // `vitest --shard=i/N` partitions the test FILES. N must be the number of
    // jobs the matrix actually starts, or a half is never run — and a part that
    // is never run reports nothing at all, which reads as green. N is therefore
    // `strategy.job-total`, read by GitHub from the matrix, never a second
    // literal kept in step with it by hand.
    const job = jobBlock("tests");
    expect(job).toContain("npm test -- --shard=${{ matrix.part }}/${{ strategy.job-total }}");
    expect(job, "the shard total is a literal — it can drift from the matrix")
      .not.toMatch(/--shard=[^\n]*\/\d/);
    const parts = (job.match(/^\s+part: \[([^\]]*)\]$/m) || [])[1] || "";
    const list = parts.split(",").map((x) => Number(x.trim()));
    // 1..N with no gap and no repeat: a matrix `[1, 3]` would start two jobs
    // and run halves 1/2 and 3/2 — the second runs nothing.
    expect(list).toEqual(list.map((_, i) => i + 1));
    expect(list.length).toBeGreaterThanOrEqual(2);
  });

  // The one exception to "every gate runs regardless", and it earns it.
  //
  // `npm test` and `npm run build` share ONE step, so a failing test means
  // dist/ was never produced. size:check then printed `dist/ not found` — the
  // LAST error in the job log, and therefore the first thing a reader sees. A
  // flaky test in the suite was diagnosed as a build problem because of it.
  //
  // This does NOT weaken the `!cancelled()` intent: the gate is skipped only
  // when its input cannot exist, and every other class is still reported on the
  // same push.
  describe("the bundle-size gate does not report a phantom failure", () => {
    const stepIdx = deploy.indexOf("- name: Bundle size budget");
    const step = deploy.slice(stepIdx, deploy.indexOf("run:", stepIdx));

    it("is anchored (non-vacuity)", () => {
      expect(stepIdx).toBeGreaterThan(-1);
    });

    it("runs only when the build step SUCCEEDED", () => {
      expect(step).toContain("steps.build.outcome == 'success'");
    });

    it("still carries !cancelled(), so it is skipped for that reason alone", () => {
      expect(step).toContain("!cancelled()");
    });

    it("keeps the id on the build step that the condition keys on", () => {
      // Without the id the condition silently evaluates to an empty string and
      // the gate never runs at all — worse than the defect it fixes.
      expect(deploy).toMatch(/- name: Build \(Vite\)[^\n]*\n\s+id: build\n/);
    });
  });

  // ── THE CAMPAIGNS, DEPLOY SIDE ───────────────────────────────────────────
  //
  // The GATES loop above checks that they precede the upload. This block
  // checks that they measure something REAL once they get there — it is the
  // wiring that rots, and a narrowed campaign, or one launched without a
  // browser, reports green having seen nothing.
  describe("the browser campaigns in deploy.yml", () => {
    const from = deploy.indexOf("- name: Install playwright-core");
    const zone = from < 0 ? "" : deploy.slice(from, deploy.indexOf(UPLOAD));

    it("the zone can be located (non-vacuity)", () => {
      expect(from, "the browser install step has disappeared").toBeGreaterThan(-1);
    });

    it("no axis is narrowed", () => {
      // Narrowing is legitimate while iterating and must never become the CI
      // default: a run over `--langs de` reports green having measured one
      // language of six, and reads as full coverage.
      expect(zone, "an axis is narrowed — CI would report on a slice")
        .not.toMatch(/--langs|--scales|--widths|THEME_CONTRAST_THEMES|THEME_CONTRAST_MODES|THEME_CONTRAST_LANG/);
    });

    it("installs Chromium — the campaigns skip the headless shell", () => {
      expect(zone).toContain("npm i --no-save playwright-core");
      expect(zone).toMatch(/playwright-core install[^\n]*chromium/);
    });

    it("measures the dist/ that `bundle` built — and that `deploy` will publish", () => {
      // Both checkers REFUSE a dist/ older than src/, and that was the reason
      // for running them IN SERIES: « a separate job would have to rebuild ».
      // REVERSAL ON RECORD: a RUN artifact satisfies the same requirement
      // without the series. `bundle` uploads it, every shard of the campaign
      // downloads it, and `deploy` publishes that same artifact — what is
      // measured is what ships, byte for byte.
      expect(deploy.indexOf("npm run build")).toBeLessThan(deploy.indexOf("npm run theme:contrast"));
      expect(jobBlock("bundle")).toMatch(/upload-artifact@[^\n]*\n\s+if:[^\n]*\n\s+with:\n\s+name: dist\n\s+path: dist\n/);
      for (const j of ["browser", "deploy"]) {
        expect(jobBlock(j), j + " does not download the build artifact")
          .toMatch(/download-artifact@[^\n]*\n\s+with:\n\s+name: dist\n\s+path: dist\n/);
      }
      expect(jobBlock("deploy")).toMatch(/upload-pages-artifact@[^\n]*\n\s+with:\n\s+path: dist\n/);
    });

    it("every shard reports even if another one failed", () => {
      // RE-SCOPED: the two campaigns were two steps of one job, each under
      // `!cancelled()`. They are matrix jobs now, and the equivalent is
      // `fail-fast: false` — without it, the first red shard cancels the
      // others and a push reports only one class.
      expect(jobBlock("browser")).toMatch(/^\s+fail-fast: false$/m);
    });

    it("stays silent when the build failed, like size:check", () => {
      // Exactly the same reason: without dist/, the campaign would print a
      // freshness error LAST in the log, hence the first thing a human reads.
      // The `steps.build.outcome` guard cannot cross a job boundary;
      // `needs: bundle` replaces it — a job whose dependency failed does not
      // start.
      expect(jobBlock("browser")).toMatch(/^ {4}needs: bundle$/m);
    });
  });

  // ── THE SPLIT, AND THE ONLY JOB THAT PUBLISHES ────────────────────────────
  //
  // A single job did everything in series, ~11 min 30 of which 5 min 28 for
  // the layout check alone. Five jobs now: `bundle`, `gates` and `tests` (the
  // suite in two halves) in parallel, the campaigns split into one job per
  // language × width as soon as dist/ exists, then `deploy`. The GUARANTEE is
  // the one from before — nothing ships that a check refused — and this block
  // reads it on the new shape, because it is the wiring that rots: a job
  // forgotten in `needs` would publish without waiting.
  describe("five jobs, a single publication", () => {
    it("every gate lives in a job that `deploy` depends on", () => {
      const needs = (jobBlock("deploy").match(/^ {4}needs: \[([^\]]*)\]$/m) || [])[1] || "";
      const deps = needs.split(",").map((x) => x.trim()).filter(Boolean);
      expect(deps.length, "deploy no longer has a readable `needs`").toBeGreaterThanOrEqual(3);
      GATES.forEach((cmd) => {
        const j = jobNames().find((n) => n !== "deploy" && jobBlock(n).includes(cmd));
        expect(j, cmd + " is in no job").toBeDefined();
        expect(deps, cmd + " lives in `" + j + "`, which deploy does not wait for").toContain(j);
      });
    });

    it("only `deploy` publishes, and only if everything else succeeded", () => {
      jobNames().filter((n) => n !== "deploy").forEach((n) => {
        expect(jobBlock(n)).not.toContain("upload-pages-artifact");
        expect(jobBlock(n)).not.toContain("deploy-pages");
      });
      const cond = jobBlock("deploy").slice(0, jobBlock("deploy").indexOf("runs-on:"));
      expect(cond).toContain("needs.bundle.result == 'success'");
      expect(cond).toContain("needs.gates.result == 'success'");
      expect(cond).toContain("needs.tests.result == 'success'");
      expect(cond).toContain("needs.browser.result == 'success'");
      // The ONLY accepted skip: the one `bundle` decided. A `browser` skipped
      // while the measurement was requested does not publish.
      expect(cond).toContain("needs.browser.result == 'skipped' && needs.bundle.outputs.browser == 'false'");
      // On another branch (manual dispatch), a dry run.
      expect(cond).toContain("github.ref == 'refs/heads/main'");
    });

    it("the matrix comes from `bundle` — no language is written in the workflow", () => {
      // A literal matrix is the frozen list that already made the checker drop
      // Portuguese: it is DERIVED from the registry.
      const job = jobBlock("browser");
      expect(job).toContain("${{ fromJSON(needs.bundle.outputs.shards) }}");
      const langs = registryLangs();
      langs.forEach((l) => expect(job, "language \"" + l + "\" hard-coded").not.toMatch(new RegExp("[\"' ]" + l + "[\"',\\]]")));
      // The only language and the only width the campaign sees are those of
      // its shard.
      expect((job.match(/I18N_LAYOUT_LANGS:[^\n]*/g) || [])).toEqual(["I18N_LAYOUT_LANGS: ${{ matrix.shard.langs }}"]);
      expect((job.match(/I18N_LAYOUT_WIDTHS:[^\n]*/g) || [])).toEqual(["I18N_LAYOUT_WIDTHS: ${{ matrix.shard.widths }}"]);
      expect(job, "a hard-coded width").not.toMatch(/\b(360|820)\b/);
    });

    it("the union of the shards is the full matrix — every language × every width once, contrast once", () => {
      const list = scope.shards(registryLangs(), DEFAULT_WIDTHS);
      expect(list.filter((x) => x.check === "theme:contrast")).toHaveLength(1);
      const layout = list.filter((x) => x.check === "i18n:layout").map((x) => x.langs + "@" + x.widths).sort();
      const want: string[] = [];
      registryLangs().forEach((l) => DEFAULT_WIDTHS.forEach((w) => want.push(l + "@" + w)));
      expect(layout).toEqual(want.sort());
      // Non-vacuity: both of the checker's widths, not just one.
      expect(DEFAULT_WIDTHS.length).toBeGreaterThanOrEqual(2);
      expect(list.filter((x) => x.check === "offline:check")).toHaveLength(1);
      expect(list.every((x) => ["theme:contrast", "i18n:layout", "offline:check"].includes(x.check))).toBe(true);
    });

    it("a shard that no step recognises FAILS instead of passing green", () => {
      const job = jobBlock("browser");
      const i = job.indexOf("- name: Refuse an unknown shard");
      expect(i).toBeGreaterThan(-1);
      expect(job.slice(i)).toMatch(/exit 1/);
    });

    it("the filter's base is the last successful DEPLOYMENT, not the previous push", () => {
      // `github.event.before` has the documented hole: `cancel-in-progress`
      // cancels the intermediate runs, and the survivor would only see the
      // last push. Comments blanked: they QUOTE that name to explain why it is
      // not used.
      const code = deploy.replace(/^\s*#[^\n]*$/gm, "");
      expect(code).not.toContain("github.event.before");
      expect(code).toContain("actions/workflows/deploy.yml/runs?branch=main&status=success");
      expect(code).toContain("BROWSER_SCOPE_BASE=");
    });

    describe("the scope decision is FAIL-CLOSED", () => {
      const pats = scope.patterns(readFileSync(resolve(ROOT, ".github/workflows/browser.yml"), "utf8"));
      const d = (o: object) => scope.decide(Object.assign({ event: "push", base: "abc1234def", changed: [], pats }, o)).browser;
      it("manual run → measure", () => expect(d({ event: "workflow_dispatch" })).toBe(true));
      it("no successful deployment → measure", () => expect(d({ base: "" })).toBe(true));
      it("diff failed → measure", () => expect(d({ changed: null })).toBe(true));
      it("one rendered file among others → measure", () =>
        expect(d({ changed: ["docs/history.md", "src/views/curator/HomeViewV2.tsx"] })).toBe(true));
      it("the guide is a screen → measure", () => expect(d({ changed: ["public/help.html"] })).toBe(true));
      it("the wiring itself → measure", () => expect(d({ changed: [".github/workflows/deploy.yml"] })).toBe(true));
      it("only internal documentation and tests → skip", () =>
        expect(d({ changed: ["docs/history.md", "CLAUDE.md", "src/__tests__/x.test.ts"] })).toBe(false));
    });
  });

  // ── The two BROWSER checks are finally run somewhere ──────────────────────
  //
  // They see what no other gate sees — a clipped label, a container that
  // slides sideways, an unreadable colour pair — and they were opt-in because
  // they cost ~55 min and ~45 min. So they ran a few times a year, by hand:
  // the state this repo calls « a gate nobody runs is documentation ».
  //
  // What changed is measured: the fan-out (one process per language, one per
  // palette, on a shared preview server) brings them down to ~10 min and
  // ~3 min on a 4 vCPU machine — the shape of `ubuntu-latest`. This block pins
  // the wiring, because THAT is what rots: the campaign can stay perfect
  // while a trigger disappears, and a green dashboard says nothing about what
  // did not run.
  // REVERSAL ON RECORD: this block required the `browser` job IN
  // `checks.yml`, and it is now in `browser.yml`. What it guards has not
  // changed one iota — the full campaign, the build before it, the browser
  // installed, each campaign reporting even if the other failed, both
  // triggers, and the place outside `deploy.yml` — only the READING followed
  // the file. The assertion « the job left checks.yml » is inverted rather
  // than deleted, so that a rollback announces itself.
  describe("the two browser checks run in CI", () => {
    const jobIdx = browser.indexOf("\n  browser:");
    const job = jobIdx < 0 ? "" : browser.slice(jobIdx);

    it("the job exists (non-vacuity — every assertion below reads it)", () => {
      expect(jobIdx, "the `browser` job is gone from browser.yml").toBeGreaterThan(-1);
    });

    it("and it is NO LONGER in checks.yml, which is the fast lane again", () => {
      // Leaving it in both places would double every run and turn the fast
      // lane into a fifteen-minute job.
      expect(checks).not.toContain("\n  browser:");
      // COMMENTS BLANKED FIRST. My first version looked for `npm run build`
      // in the raw file and went red on the HISTORICAL header, which quotes
      // that command to explain what deploy.yml used to do — a guard that
      // reads prose as data produces a confident absurdity, and the fix is
      // then applied to correct code. This is the fifth time this repo notes it.
      const code = checks.replace(/^\s*#[^\n]*$/gm, "");
      expect(code, "the fast lane has started building again").not.toContain("npm run build");
    });

    it("runs the offline launch too — the PR lane must not be the one that misses it", () => {
      expect(job).toContain("npm run offline:check");
    });

    it("runs BOTH campaigns, in full", () => {
      // Narrowing an axis is legitimate while iterating and is exactly what
      // must not become the CI default: a run over `--langs de` reports green
      // having measured one language of six, and reads as full coverage.
      expect(job).toContain("npm run theme:contrast");
      expect(job).toContain("npm run i18n:layout");
      expect(job, "an axis is narrowed — CI would report on a slice")
        .not.toMatch(/--langs|--scales|--widths|THEME_CONTRAST_THEMES|THEME_CONTRAST_MODES/);
    });

    it("builds first — both checks REFUSE a stale dist/", () => {
      const build = job.indexOf("npm run build");
      expect(build, "no build step").toBeGreaterThan(-1);
      expect(build).toBeLessThan(job.indexOf("npm run theme:contrast"));
    });

    it("installs the browser, which is deliberately not a dependency", () => {
      expect(job).toContain("npm i --no-save playwright-core");
      expect(job, "the checks skip the headless shell, so chromium is required")
        .toMatch(/playwright-core install[^\n]*chromium/);
    });

    it("each campaign reports even when the other failed", () => {
      const after = job.slice(job.indexOf("Contrast"));
      expect((after.match(/!cancelled\(\)/g) || []).length,
        "one failing campaign hides the other").toBeGreaterThanOrEqual(2);
    });

    it("NO LONGER fires on push: this file is the pull-request lane", () => {
      // REVERSAL ON RECORD. This case required `push:` — « the convention here
      // is to push directly to main, so a gate limited to pull requests would
      // almost never fire ». True, and solved from the other end: on main the
      // campaigns are in `deploy.yml`. Keeping them here too would make 864
      // renders twice per commit.
      const code = browser.replace(/^\s*#[^\n]*$/gm, "");
      expect(code, "push is back: double run on main")
        .not.toMatch(/^\s*push:\s*$/m);
      expect(browser).toMatch(/^\s*pull_request:\s*$/m);
    });

    it("is IN the deployment path — the unmeasured window is closed", () => {
      // REVERSAL ON RECORD, and it was ANTICIPATED: this case required the
      // campaigns to be absent from `deploy.yml`, under a comment saying « if a
      // layout regression ever reaches users on main, move it and pay the
      // 15 min ». It was not a regression that decided but the user: outside
      // the deploy path, the campaigns left a window of about nine minutes in
      // which the build was on the phone without having been measured. The
      // cost is paid.
      expect(deploy).toContain("npm run theme:contrast");
      expect(deploy).toContain("npm run i18n:layout");
    });

    it("the fast lane still exists and stays fast", () => {
      // The point of the split: the gates that answer in seconds must never
      // wait behind a thirteen-minute campaign.
      expect(checks).toContain("\n  checks:");
      expect(checks).toContain("npm run typecheck");
      expect(checks).toContain("npm run lint");
    });
  });
});
