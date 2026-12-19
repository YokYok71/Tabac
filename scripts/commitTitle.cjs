#!/usr/bin/env node
// A commit that bumps APP_BUILD starts its title with the build:
// "Build 12: <what changed>". A commit that bumps nothing carries no number.
// (CLAUDE.md → Git conventions; set by the user on 19 Dec 2026.)
//
// Why the number goes FIRST: builds 3 to 11 put it at the end (« …; build 11 »)
// and the GitHub mobile app cuts titles at ~40 characters, so the one thing the
// user scans the commit list for was never visible.
//
// Two readers share titleProblem():
//   - .githooks/commit-msg runs this file at commit time, comparing APP_BUILD
//     in HEAD with the one being committed (the index). That is the check that
//     can still change the title. Enable it once per clone:
//       git config core.hooksPath .githooks
//   - commitTitles.test.ts re-checks every commit since the rule was adopted,
//     as a backstop for a clone where the hook is not enabled. It needs the
//     full history, so it skips in shallow CI clones.
const { execFileSync } = require("child_process");
const { readFileSync } = require("fs");
const { readAppBuild } = require("./docChecks.cjs");

const BUILD_TITLE = /^Build (\d+): \S/;

// What is wrong with this title for a commit taking APP_BUILD from `before`
// to `after` — or null when nothing is. Merge commits are exempt: their title
// is git's, and the bump they carry was titled on its own branch.
function titleProblem(subject, before, after) {
  const title = String(subject || "").trim();
  if (/^Merge /.test(title)) return null;
  const m = title.match(BUILD_TITLE);
  if (before !== after && after) {
    if (!m) return "this commit bumps APP_BUILD to " + after + ", so its title must start with \"Build " + after + ": \"";
    if (m[1] !== after) return "the title says Build " + m[1] + " but APP_BUILD becomes " + after;
    return null;
  }
  if (/^Build \d+\b/i.test(title)) {
    return "the title names a build but this commit does not bump APP_BUILD (" + (after || "unknown") + ")";
  }
  return null;
}

// The first line of a commit message file that is not a git comment.
function subjectOf(message) {
  return String(message).split("\n").find((l) => l.trim() && !l.startsWith("#")) || "";
}

function git(args) {
  try {
    return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return null;
  }
}

// Hook mode: `node scripts/commitTitle.cjs <commit message file>`.
if (require.main === module) {
  const msgFile = process.argv[2];
  if (!msgFile) {
    console.error("usage: commitTitle.cjs <commit message file>");
    process.exit(2);
  }
  const before = readAppBuild(git(["show", "HEAD:src/constants.ts"]));
  const after = readAppBuild(git(["show", ":src/constants.ts"]));
  const problem = titleProblem(subjectOf(readFileSync(msgFile, "utf8")), before, after);
  if (problem) {
    console.error("commit-msg: " + problem + ".");
    console.error("  Rule: CLAUDE.md → Git conventions. Example: \"Build 12: Show the lot age on the jar card\".");
    process.exit(1);
  }
}

module.exports = { BUILD_TITLE, titleProblem, subjectOf };
