// The pre-push hook (.githooks/pre-push → scripts/prePush.cjs) refuses a push to
// main while a deploy is running, because deploy.yml's concurrency group
// cancels the run in flight (CLAUDE.md → Git conventions). These cases pin the
// decision; the hook itself was probed by hand against the live API (finished
// deploy → allowed, push to a branch → allowed, unknown main tip → refused,
// no gh/curl → refused). A failed deploy of main is refused too (set by the
// user: fix before stacking more on top), with FIX_FAILED_DEPLOY=1 lifting
// that one refusal so the fix itself can be pushed.
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";

type Run = { id: number; status: string; conclusion: string | null; event: string; head_branch: string; head_sha: string };
const { parsePushLines, repoSlug, deployBlocker } = createRequire(import.meta.url)("../../scripts/prePush.cjs") as {
  parsePushLines: (text: string) => { localRef: string; localSha: string; remoteRef: string; remoteSha: string }[];
  repoSlug: (url: string) => string | null;
  deployBlocker: (runs: Run[], mainTip: string, fixingFailed?: boolean) => string | null;
};

const TIP = "a".repeat(40);
const done = (over: Partial<Run> = {}): Run =>
  ({ id: 1, status: "completed", conclusion: "success", event: "push", head_branch: "main", head_sha: TIP, ...over });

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

  it("refuses while main's own deploy did not succeed", () => {
    for (const conclusion of ["failure", "cancelled", "timed_out", "startup_failure"]) {
      expect(deployBlocker([done({ conclusion })], TIP), conclusion).toMatch(new RegExp("ended " + conclusion));
    }
    expect(deployBlocker([done({ conclusion: "failure" })], TIP), "the message names both ways out")
      .toMatch(/gh run rerun 1 --failed.*FIX_FAILED_DEPLOY=1/);
  });

  it("judges main's deploy by its NEWEST run for that sha", () => {
    expect(deployBlocker([done({ id: 9 }), done({ id: 8, conclusion: "failure" })], TIP)).toBeNull();
    expect(deployBlocker([done({ id: 9, conclusion: "failure" }), done({ id: 8 })], TIP)).toMatch(/run 9/);
  });

  it("an older failure does not block once main's tip deployed", () => {
    expect(deployBlocker([done(), done({ id: 0, head_sha: "b".repeat(40), conclusion: "failure" })], TIP)).toBeNull();
  });

  it("FIX_FAILED_DEPLOY lifts the failed-deploy refusal and nothing else", () => {
    expect(deployBlocker([done({ conclusion: "failure" })], TIP, true)).toBeNull();
    expect(deployBlocker([done({ id: 2, status: "in_progress", conclusion: null }), done({ conclusion: "failure" })], TIP, true),
      "a running deploy still blocks the fix").toMatch(/would cancel it/);
    expect(deployBlocker([done({ head_sha: "b".repeat(40) })], TIP, true), "so does a missing one").toMatch(/no deploy found yet/);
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
