#!/usr/bin/env node
// Runs as npm's `prepare` script, so every `npm install` / `npm ci` points git
// at the versioned hooks in .githooks/: commit-msg (the "Build N: " title
// rule, scripts/commitTitle.cjs) and pre-push (no push to main while a deploy
// runs, scripts/prePush.cjs). Without it the hooks
// existed only in clones where someone remembered `git config core.hooksPath
// .githooks`, and a fresh cloud session never did.
//
// It must NEVER fail an install: no git on PATH, a tarball install with no
// .git, or a CI checkout all just skip or succeed quietly. It also leaves a
// hooksPath the developer set themselves alone — overwriting someone's own
// hooks to install ours would be the wrong trade.
const { execFileSync } = require("child_process");

function git(args) {
  try {
    return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return null;
  }
}

if (git(["rev-parse", "--is-inside-work-tree"]) !== "true") {
  process.exit(0);
}
const current = git(["config", "--get", "core.hooksPath"]);
if (current && current !== ".githooks") {
  console.log("install-hooks: core.hooksPath is already " + current + "; leaving it (the repo hooks live in .githooks/).");
  process.exit(0);
}
if (current !== ".githooks" && git(["config", "core.hooksPath", ".githooks"]) === null) {
  console.log("install-hooks: could not set core.hooksPath; run `git config core.hooksPath .githooks` by hand.");
}
