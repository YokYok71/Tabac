#!/usr/bin/env node
// pre-push: refuse a push to `main` while a deploy is still running
// (CLAUDE.md → Git conventions, set by the user) — the GitHub Pages deploy
// and the Cloudflare build of the contact Worker alike (check 4).
//
// Why: deploy.yml carries `concurrency: { group: pages, cancel-in-progress:
// true }`, so a second push while the first is deploying does not queue — it
// KILLS the first. The build in flight never reaches users, and nothing says
// so afterwards: a grey "cancelled" that reads like a hiccup. The rule was
// broken twice in one session while it lived only in prose.
//
// What it checks, for a push whose target is refs/heads/main:
//   1. the deploy of the commit currently at the tip of remote main EXISTS and
//      has completed — every push to main starts one, so "no run yet" means it
//      is still being created, which is exactly the double-push race;
//   2. no deploy.yml run, on any branch, is still running — the concurrency
//      group is the whole workflow, so a branch dry run is cancelled too;
//   3. main's own deploy SUCCEEDED (set by the user: fix before stacking more
//      on top). A failed, cancelled or timed-out deploy means the site serves
//      an older build than main says, and the next push would bury the cause.
//      The way out depends on why: a flaky run is re-run (Actions → Re-run
//      failed jobs, or `gh run rerun <id> --failed`); a real failure needs a
//      fix pushed to main, which this check would block — so the fix is pushed
//      with FIX_FAILED_DEPLOY=1, which lifts THIS refusal only. It is narrower
//      than --no-verify on purpose: the push still waits for running deploys.
//   4. the same two questions for the OTHER thing a push to main publishes:
//      the contact Worker, built and deployed by Cloudflare Workers Builds
//      (docs/integrations.md), never by deploy.yml, so checks 1-3 cannot see it.
//      Cloudflare builds only a push that touches `workers/contact/**` (its
//      watch path) and reports it on that commit as a GitHub check run, app
//      `cloudflare-workers-and-pages`, name "Workers Builds: <project>". So the
//      hook reads the check runs of the LAST commit on main under that path:
//      still running → wait (whether a new push would cancel a Cloudflare build
//      was not established, so it is treated like a deploy); failed → refused,
//      FIX_FAILED_DEPLOY=1 lifting it like check 3; that commit is main's tip
//      and has no build yet → wait (the same race as check 1). An OLDER Worker
//      commit with no check run at all does not block: that is a copy without
//      Cloudflare connected, and the Worker is optional (README → Forking).
// It FAILS CLOSED: when the state cannot be read, the push is refused, since an
// unchecked push is the thing the rule forbids. `git push --no-verify` is the
// deliberate override.
//
// It reads the runs with `gh api` when gh is installed and signed in, else with
// curl against the public API (the repository is public; 60 requests an hour
// unauthenticated is plenty for a hook).
const { execFileSync } = require("child_process");

const MAIN = "refs/heads/main";
const ZERO = /^0+$/;

// The pushed refs, from the lines git writes on stdin:
// "<local ref> <local sha> <remote ref> <remote sha>".
function parsePushLines(text) {
  return String(text || "").split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
    const [localRef, localSha, remoteRef, remoteSha] = l.split(/\s+/);
    return { localRef, localSha, remoteRef, remoteSha };
  });
}

// "owner/repo" from a GitHub remote URL (https or ssh), or null.
function repoSlug(url) {
  const m = String(url || "").match(/github\.com[:/]+([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i);
  return m ? m[1] + "/" + m[2] : null;
}

// Why this push must wait, or null when it may go. `runs` are deploy.yml runs
// as the API returns them (newest first); `mainTip` is remote main's sha
// before the push (all zeros when main does not exist yet); `fixingFailed`
// lifts check 3 only (FIX_FAILED_DEPLOY=1).
function deployBlocker(runs, mainTip, fixingFailed = false) {
  const list = Array.isArray(runs) ? runs : [];
  const running = list.find((r) => r && r.status !== "completed");
  if (running) {
    return "deploy run " + running.id + " (" + running.head_branch + " @ " + String(running.head_sha).slice(0, 7)
      + ") is " + running.status + " — pushing to main now would cancel it";
  }
  if (mainTip && !ZERO.test(mainTip)) {
    const own = list.find((r) => r && r.head_sha === mainTip && r.event === "push");
    if (!own) {
      return "no deploy found yet for main's tip " + mainTip.slice(0, 7)
        + " — it may still be starting; wait for it to appear and finish";
    }
    // The newest run for that sha: a re-run updates the same run, and if two
    // were ever created for one sha, the latest is the one that counts.
    if (own.conclusion !== "success" && !fixingFailed) {
      return "main's last deploy (run " + own.id + ", " + mainTip.slice(0, 7) + ") ended " + own.conclusion
        + " — the site is not serving main. If it was flaky, re-run it (gh run rerun " + own.id
        + " --failed); if main is broken, push the fix with FIX_FAILED_DEPLOY=1 git push …";
    }
  }
  return null;
}

// The Cloudflare Workers Builds check runs, out of a commit's check runs.
function isWorkerBuild(c) {
  return !!c && !!c.app && /^cloudflare-workers/.test(String(c.app.slug))
    && /^Workers Builds/.test(String(c.name));
}

// Conclusions a check run can end with that mean the Worker is NOT live as
// committed. `success`, `neutral` and `skipped` pass.
const CHECK_FAILED = ["failure", "cancelled", "timed_out", "action_required", "startup_failure", "stale"];

// Why this push must wait for the Worker, or null. `workerSha` is the last
// commit on main touching the Worker (null when none), `checkRuns` that
// commit's check runs as the API returns them.
function workerBlocker(workerSha, checkRuns, mainTip, fixingFailed = false) {
  if (!workerSha) return null;
  const builds = (Array.isArray(checkRuns) ? checkRuns : []).filter(isWorkerBuild);
  const short = String(workerSha).slice(0, 7);
  if (builds.length === 0) {
    return workerSha === mainTip
      ? "main's tip " + short + " changes the contact Worker and Cloudflare has not reported its build yet — wait for it to appear and finish"
      : null;
  }
  // The newest: a rebuild reports a new check run on the same commit.
  const last = builds.reduce((a, b) => (Number(b.id) > Number(a.id) ? b : a));
  if (last.status !== "completed") {
    return "the Cloudflare build of the contact Worker (" + short + ") is " + last.status + " — wait for it to finish";
  }
  if (CHECK_FAILED.includes(last.conclusion) && !fixingFailed) {
    return "the Cloudflare build of the contact Worker (" + short + ") ended " + last.conclusion
      + " — the live Worker is not main's. See why in the Cloudflare dashboard (Workers & Pages → the Worker → Deployments);"
      + " push the fix with FIX_FAILED_DEPLOY=1 git push …";
  }
  return null;
}

function run(cmd, args) {
  try {
    return execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 20000 });
  } catch {
    return null;
  }
}

// A GitHub API GET, parsed, or null when neither gh nor curl could read it.
function fetchJson(path) {
  const raw = run("gh", ["api", path]) || run("curl", ["-sSf", "-m", "15", "https://api.github.com/" + path]);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

// The latest deploy.yml runs, or null.
function fetchRuns(slug) {
  const body = fetchJson("repos/" + slug + "/actions/workflows/deploy.yml/runs?per_page=30");
  return body && Array.isArray(body.workflow_runs) ? body.workflow_runs : null;
}

const WORKER_PATH = "workers/contact";

// { sha, checkRuns } for the last commit on `mainTip` touching the Worker
// ({ sha: null } when there is none), or null when it could not be read.
function fetchWorkerBuild(slug, mainTip) {
  const commits = fetchJson("repos/" + slug + "/commits?path=" + WORKER_PATH + "&sha=" + mainTip + "&per_page=1");
  if (!Array.isArray(commits)) return null;
  if (commits.length === 0 || !commits[0] || !commits[0].sha) return { sha: null, checkRuns: [] };
  const sha = commits[0].sha;
  const body = fetchJson("repos/" + slug + "/commits/" + sha + "/check-runs?per_page=100");
  return body && Array.isArray(body.check_runs) ? { sha, checkRuns: body.check_runs } : null;
}

function readStdin() {
  try {
    return require("fs").readFileSync(0, "utf8");
  } catch {
    return "";
  }
}

if (require.main === module) {
  const remoteUrl = process.argv[3] || "";
  const toMain = parsePushLines(readStdin()).filter((p) => p.remoteRef === MAIN && !ZERO.test(p.localSha || ""));
  if (toMain.length === 0) process.exit(0);

  const refuse = (why) => {
    console.error("pre-push: refusing to push to main — " + why + ".");
    console.error("  Rule: CLAUDE.md → Git conventions (wait for the previous deploy). Override on purpose: git push --no-verify");
    process.exit(1);
  };
  const slug = repoSlug(remoteUrl);
  if (!slug) refuse("cannot tell which GitHub repository " + JSON.stringify(remoteUrl) + " is");
  const runs = fetchRuns(slug);
  if (!runs) refuse("could not read the deploy runs of " + slug + " (no gh, no curl, or no network)");
  const tip = toMain[0].remoteSha;
  const fixing = process.env.FIX_FAILED_DEPLOY === "1";
  const blocker = deployBlocker(runs, tip, fixing);
  if (blocker) refuse(blocker);
  if (!ZERO.test(tip || "")) {
    const worker = fetchWorkerBuild(slug, tip);
    if (!worker) refuse("could not read the contact Worker's Cloudflare build on " + slug + " (no gh, no curl, or no network)");
    const wb = workerBlocker(worker.sha, worker.checkRuns, tip, fixing);
    if (wb) refuse(wb);
  }
}

module.exports = { parsePushLines, repoSlug, deployBlocker, workerBlocker, fetchWorkerBuild };
