/**
 * IS THE WORKING BASE UP TO DATE? — a gate against a measured mistake.
 *
 * WHAT HAPPENED, ON 21 SEPTEMBER 2026. To try out three Dependabot PRs, I ran
 * `git checkout -B test-deps main`, installed the bumps, and ran the seven
 * gates. **All green.** But LOCAL `main` was seven builds behind: this repo
 * pushes with `git push origin HEAD:main`, which updates
 * `refs/remotes/origin/main` and **never** the local `main` branch. The gates
 * therefore certified a tree seven builds old, without a single one
 * flinching — because they were all green ON THAT TREE.
 *
 * WHAT REVEALED IT WAS NOT AN ERROR BUT A COUNT: 310 files / 5967 tests
 * instead of 311 / 6036. A test file written since was missing. Without that
 * figure in vitest's output, the probe that did not apply passed for a
 * success — and that is exactly the class of defect this repo has paid for
 * several times: *a probe that does not apply proves nothing, green or
 * red.*
 *
 * WHAT THIS GUARD DOES. It requires `HEAD` to DESCEND from `origin/main`. A
 * `HEAD` that does not descend from it means the work is built on a stale
 * base — or on a divergence — and that everything the gates say is about
 * something other than what is online.
 *
 * WHAT IT DOES NOT DO, AND WHY. It does NOT require the local `main` branch
 * to be up to date. In this repo it is stale by construction, after every
 * push; making that an error would produce a permanent red that teaches
 * nothing. The remedy is not to refresh `main`, it is to **never start from
 * `main` — start from `origin/main`**, which is what the failure message says.
 *
 * NON-APPLICABILITY IS ITSELF AN ERROR, OUTSIDE CI. In CI the repo is cloned
 * at `fetch-depth: 1` on a detached HEAD: `origin/main` does not exist there,
 * the guard cannot apply, and that is LEGITIMATE — there, `HEAD` IS the
 * pushed commit, no stale base is possible. Locally, on the other hand, being
 * unable to resolve the reference is an environment defect that is better
 * seen red than ignored: without this clause, the guard would silently turn
 * into `it("checks nothing")` the day git became unavailable.
 */

import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";

/** Runs `git` and returns its output, or `null` if the command fails. The
 *  `null` is ALWAYS handled by the caller — never swallowed. */
function git(...args: string[]): string | null {
  try {
    return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return null;
  }
}

/** GitHub Actions sets `CI=true`; it is also the convention of every other
 *  provider. We do NOT test `GITHUB_ACTIONS` specifically, so that the guard
 *  stays correct if the CI moves house. */
const IN_CI = process.env.CI === "true" || process.env.CI === "1";

describe("the working base is not stale", () => {
  it("HEAD descends from origin/main — or we are in CI, where the question does not arise", () => {
    const head = git("rev-parse", "HEAD");
    const originMain = git("rev-parse", "refs/remotes/origin/main");

    if (originMain === null || head === null) {
      // Here the guard CANNOT apply. In CI that is normal (shallow clone,
      // detached HEAD, no remote reference). Locally, it is not: it is a
      // broken environment, and keeping quiet about it would amount to
      // shipping a hollow guard.
      expect(
        IN_CI,
        "cannot resolve HEAD or origin/main outside CI — the guard cannot apply. "
          + "Run `git fetch origin main` to give it back its subject.",
      ).toBe(true);
      return;
    }

    if (head === originMain) return; // exactly on the published tip

    const descend = git("merge-base", "--is-ancestor", originMain, head) !== null;
    expect(
      descend,
      `the working base is stale: HEAD (${head.slice(0, 7)}) does not descend from `
        + `origin/main (${originMain.slice(0, 7)}). The gates are about to certify a tree that is `
        + `not the one online — that is how seven builds were measured against nothing on `
        + `21 September 2026. Remedy: restart from the REMOTE reference, not from the local `
        + `branch of the same name, which is stale by construction here:\n`
        + `    git checkout -B <branch> origin/main\n`
        + `or, if the work in progress must be kept:\n`
        + `    git fetch origin main && git rebase origin/main`,
    ).toBe(true);
  });
});
