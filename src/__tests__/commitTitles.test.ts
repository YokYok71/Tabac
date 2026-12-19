// A commit that bumps APP_BUILD starts its title with "Build N: " — and only
// such a commit names a build (CLAUDE.md → Git conventions). The hook
// .githooks/commit-msg enforces it at commit time; this test is the backstop
// for a clone where the hook was never enabled, re-checking every commit since
// the rule was adopted. It needs real history, so it skips in a shallow clone
// (CI checks out one commit, where the parent needed to see a bump is absent).
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";

const req = createRequire(import.meta.url);
const { titleProblem, subjectOf } = req("../../scripts/commitTitle.cjs") as {
  titleProblem: (subject: string, before: string | null, after: string | null) => string | null;
  subjectOf: (message: string) => string;
};
const { readAppBuild } = req("../../scripts/docChecks.cjs") as {
  readAppBuild: (src: string | null) => string | null;
};

// The commit that adopted the rule: everything after it must follow it.
const RULE_COMMIT = "9d4a4e591d8125ee6d7967258bf76bacec7ec8c5";

function git(args: string[]): string | null {
  try {
    return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return null;
  }
}
const fullHistory = git(["rev-parse", "--is-shallow-repository"])?.trim() === "false"
  && git(["cat-file", "-e", RULE_COMMIT + "^{commit}"]) !== null;

describe("build commit titles", () => {
  it("a bump needs the matching Build N: prefix", () => {
    expect(titleProblem("Build 12: Show the lot age", "11", "12")).toBeNull();
    expect(titleProblem("Show the lot age; build 12", "11", "12")).toMatch(/must start with "Build 12: "/);
    expect(titleProblem("Build 13: Show the lot age", "11", "12")).toMatch(/says Build 13/);
    expect(titleProblem("Build 12 Show the lot age", "11", "12"), "the colon is part of the rule").not.toBeNull();
  });

  it("a commit that bumps nothing names no build", () => {
    expect(titleProblem("Type the Stats location drill kind", "11", "11")).toBeNull();
    expect(titleProblem("Build 11: tidy the docs", "11", "11")).toMatch(/does not bump/);
    expect(titleProblem("Merge branch 'x'", "11", "12"), "merge commits are git's titles").toBeNull();
  });

  it("reads the subject past git's comment lines", () => {
    expect(subjectOf("# Please enter the commit message\n\nBuild 12: X\n\nbody")).toBe("Build 12: X");
  });

  it.skipIf(!fullHistory)("every commit since the rule was adopted follows it", () => {
    const log = git(["log", "--format=%H%x09%s", RULE_COMMIT + "..HEAD"]) || "";
    const bad: string[] = [];
    for (const line of log.split("\n").filter(Boolean)) {
      const [sha, subject] = line.split("\t") as [string, string];
      const before = readAppBuild(git(["show", sha + "^:src/constants.ts"]));
      const after = readAppBuild(git(["show", sha + ":src/constants.ts"]));
      const problem = titleProblem(subject, before, after);
      if (problem) bad.push(sha.slice(0, 7) + " " + subject + " — " + problem);
    }
    expect(bad, "Commit titles that break the Build N: rule (a pushed title cannot be fixed "
      + "without rewriting main; enable the hook: git config core.hooksPath .githooks):\n" + bad.join("\n")).toEqual([]);
  });
});
