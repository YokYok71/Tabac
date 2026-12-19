// The pre-push hook (.githooks/pre-push → scripts/prePush.cjs) refuses a push to
// main while a deploy is running, because deploy.yml's concurrency group
// cancels the run in flight (CLAUDE.md → Git conventions). These cases pin the
// decision; the hook itself was probed by hand against the live API (finished
// deploy → allowed, push to a branch → allowed, unknown main tip → refused,
// no gh/curl → refused).
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";

type Run = { id: number; status: string; event: string; head_branch: string; head_sha: string };
const { parsePushLines, repoSlug, deployBlocker } = createRequire(import.meta.url)("../../scripts/prePush.cjs") as {
  parsePushLines: (text: string) => { localRef: string; localSha: string; remoteRef: string; remoteSha: string }[];
  repoSlug: (url: string) => string | null;
  deployBlocker: (runs: Run[], mainTip: string) => string | null;
};

const TIP = "a".repeat(40);
const done = (over: Partial<Run> = {}): Run =>
  ({ id: 1, status: "completed", event: "push", head_branch: "main", head_sha: TIP, ...over });

describe("pre-push deploy guard", () => {
  it("lets the push through once main's own deploy has completed", () => {
    expect(deployBlocker([done(), done({ id: 0, head_sha: "b".repeat(40) })], TIP)).toBeNull();
  });

  it("refuses while any deploy run is still going, on any branch", () => {
    for (const status of ["queued", "in_progress", "waiting", "pending", "requested"]) {
      expect(deployBlocker([done({ id: 2, status }), done()], TIP), status).toMatch(/would cancel it/);
    }
    const dryRun = done({ id: 3, status: "in_progress", event: "workflow_dispatch", head_branch: "claude/x" });
    expect(deployBlocker([dryRun, done()], TIP), "a branch dry run shares the concurrency group").toMatch(/claude\/x/);
  });

  it("refuses when main's tip has no deploy yet — the double-push race", () => {
    expect(deployBlocker([done({ head_sha: "b".repeat(40) })], TIP)).toMatch(/no deploy found yet/);
    const dispatchOnly = done({ event: "workflow_dispatch" });
    expect(deployBlocker([dispatchOnly], TIP), "a dry run of the same sha is not main's deploy").toMatch(/no deploy found yet/);
  });

  it("allows the very first push, when main does not exist yet", () => {
    expect(deployBlocker([], "0".repeat(40))).toBeNull();
  });

  it("parses git's pre-push lines and the remote URL", () => {
    expect(parsePushLines("refs/heads/x 111 refs/heads/main 222\n\n")).toEqual([
      { localRef: "refs/heads/x", localSha: "111", remoteRef: "refs/heads/main", remoteSha: "222" },
    ]);
    expect(repoSlug("https://github.com/YokYok71/Tabac")).toBe("YokYok71/Tabac");
    expect(repoSlug("https://github.com/YokYok71/Tabac.git")).toBe("YokYok71/Tabac");
    expect(repoSlug("git@github.com:YokYok71/Tabac.git")).toBe("YokYok71/Tabac");
    expect(repoSlug("https://example.com/a/b")).toBeNull();
  });
});
