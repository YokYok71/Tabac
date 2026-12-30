#!/usr/bin/env node
// `npm run test:future` — the whole test suite, with the clock moved forward.
//
// WHY. A fixture carrying a literal date is compared against the real clock,
// so a test can turn red by itself on a calendar day, with no commit to blame
// — and `npm test` gates the deploy. On 30 Dec 2026 a first run like this one
// found seven such cases; one was three days from blocking every deploy
// (docs/history.md). No grep finds them: the dates are ordinary data.
//
// WHAT IT DOES. For each horizon it runs Vitest with
// scripts/future-clock/vitest.config.mjs, which adds a setup file shifting
// `Date` by CLOCK_SHIFT_DAYS, then reads the JSON report. Several horizons,
// not one: a failure can be a WINDOW (red for two years, green again after),
// so the far horizon alone would miss it; and the nearest one says how soon.
//
//   npm run test:future            every horizon (about five minutes each)
//   npm run test:future -- 400     one horizon, in days
//   npm run test:future -- 400 src/__tests__/utils.test.ts
//                                  …on some test files only (the canary file
//                                  is always added)
//
// EXIT CODE. 0: nothing breaks. 1: at least one test breaks with the
// calendar. 2: the run itself cannot be trusted (the shift did not apply, or
// Vitest produced no report) — never read that as a clean result.
"use strict";
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const ROOT = path.resolve(__dirname, "..");

// In days from today. 45: breaks before the NEXT run — it is monthly, on the
// first Sunday, so two runs are at most 35 days apart — which is urgent.
// 400 and 800: a year and two years out, far enough for the retention windows
// the app uses (400 days for purged rows) and for a two-year leap-day window.
// 3650: ten years, the longest ageing range a fixture describes.
const HORIZONS = [45, 400, 800, 3650];

// Tests that are MEANT to fail when the calendar advances: they are alarms,
// and the date is their subject. Listed by file and exact title so that
// nothing else in the same file is excused; futureClock.test.ts fails if an
// entry no longer names a real test.
const DELIBERATE_ALARMS = [
  {
    file: "src/__tests__/securityTxt.test.ts",
    title: "has exactly one Expires, in the future and not within 30 days — renew it",
    why: "security.txt must be renewed before it expires; this test is the reminder.",
  },
];

// The case that proves the shift was applied. Without it, a setup file that
// did not load gives a suite running at the real date: all green, and wrong.
const CANARY = {
  file: "src/__tests__/futureClock.test.ts",
  title: "the clock is the real one, or moved forward by exactly CLOCK_SHIFT_DAYS",
};

function rel(file) {
  return path.relative(ROOT, file).split(path.sep).join("/");
}

/** Reads a Vitest JSON report: every failed case, and the canary's status. */
function readReport(report) {
  const failed = [];
  let canary = "missing";
  for (const fileResult of (report && report.testResults) || []) {
    const file = rel(String(fileResult.name || ""));
    const cases = fileResult.assertionResults || [];
    // A file that did not even load has no case to report: it still failed.
    if (cases.length === 0 && fileResult.status === "failed") {
      failed.push({ file, title: "(the file did not load)" });
    }
    for (const c of cases) {
      if (file === CANARY.file && c.title === CANARY.title) canary = c.status;
      if (c.status === "failed") failed.push({ file, title: String(c.title || "") });
    }
  }
  return { failed, canary };
}

function isDeliberate(failure) {
  return DELIBERATE_ALARMS.some((a) => a.file === failure.file && a.title === failure.title);
}

/** Merges the runs: for each failing test, the NEAREST horizon it fails at. */
function summarize(runs) {
  const nearest = new Map();
  for (const run of [...runs].sort((a, b) => a.days - b.days)) {
    for (const f of run.failed) {
      // A failed canary is not a test the calendar breaks: it means the run
      // itself is void, and it is reported as such (`untrusted`).
      if (f.file === CANARY.file && f.title === CANARY.title) continue;
      const key = f.file + " > " + f.title;
      if (!nearest.has(key)) nearest.set(key, { file: f.file, title: f.title, days: run.days, deliberate: isDeliberate(f) });
    }
  }
  const all = [...nearest.values()];
  return {
    defects: all.filter((f) => !f.deliberate),
    alarms: all.filter((f) => f.deliberate),
    untrusted: runs.filter((r) => r.canary !== "passed").map((r) => r.days),
  };
}

function dateIn(days, from) {
  return new Date((from == null ? Date.now() : from) + days * 86400000).toISOString().slice(0, 10);
}

function renderSummary(summary, horizons, from) {
  const lines = [];
  const list = horizons.map((d) => "+" + d + " days (" + dateIn(d, from) + ")").join(", ");
  lines.push("Test suite run with the clock moved forward: " + list + ".", "");
  if (summary.untrusted.length) {
    lines.push("**This run cannot be trusted.** At " + summary.untrusted.map((d) => "+" + d + " days").join(", ")
      + " the canary case did not pass: the clock shift was not applied, or the report is incomplete.", "");
  }
  if (summary.defects.length) {
    lines.push("**" + summary.defects.length + " test(s) will turn red with the calendar alone.** "
      + "Each is listed with the nearest horizon it fails at; the date it really breaks is on or before that one.", "");
    for (const f of summary.defects) {
      lines.push("- `" + f.file + "` — " + f.title + " — fails at +" + f.days + " days (by " + dateIn(f.days, from) + ")");
    }
    lines.push("", "Usual cause: a fixture with a literal date. Build it relative to today instead.", "");
  } else if (!summary.untrusted.length) {
    lines.push("No test breaks with the calendar.", "");
  }
  if (summary.alarms.length) {
    lines.push("Deliberate alarms (expected, not defects):", "");
    for (const f of summary.alarms) {
      lines.push("- `" + f.file + "` — " + f.title + " — fires within " + f.days + " days (by " + dateIn(f.days, from) + ")");
    }
    lines.push("");
  }
  return lines.join("\n");
}

function runHorizon(days, files) {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "future-clock-")), "report.json");
  // Vitest's own output is kept back: jsdom alone prints hundreds of « Not
  // implemented » lines, and the JSON report is what gets read. It is shown
  // when there is NO report, which is the one case where it explains why.
  const child = spawnSync(process.execPath, [
    path.join(ROOT, "node_modules", "vitest", "vitest.mjs"), "run",
    "--config", path.join(ROOT, "scripts", "future-clock", "vitest.config.mjs"),
    "--reporter=json", "--outputFile=" + out,
    ...(files.length ? [...new Set([...files, CANARY.file])] : []),
  ], {
    cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, CLOCK_SHIFT_DAYS: String(days) },
  });
  let report = null;
  try { report = JSON.parse(fs.readFileSync(out, "utf8")); } catch (_e) { /* no report: untrusted */ }
  if (!report) console.error(String(child.stderr || child.stdout || child.error || "").split("\n").slice(-30).join("\n"));
  return { days, ...readReport(report) };
}

function main(argv) {
  const asked = argv.filter((a) => /^\d+$/.test(a)).map(Number).filter((n) => n > 0);
  const files = argv.filter((a) => !/^\d+$/.test(a));
  const missing = files.filter((f) => !fs.existsSync(path.join(ROOT, f)));
  if (missing.length) {
    console.error("Usage: npm run test:future [-- <days> ... <test file> ...]\nNot a number of days nor an existing file: " + missing.join(", "));
    return 2;
  }
  const horizons = asked.length ? asked : HORIZONS;
  const runs = [];
  for (const days of horizons) {
    console.log("Running the suite at +" + days + " days (" + dateIn(days) + ")…");
    const run = runHorizon(days, files);
    console.log("  " + run.failed.length + " failing, canary " + run.canary + ".");
    runs.push(run);
  }
  const summary = summarize(runs);
  const text = renderSummary(summary, horizons);
  console.log("\n" + text);
  for (const target of [process.env.FUTURE_CLOCK_SUMMARY, process.env.GITHUB_STEP_SUMMARY]) {
    if (target) { try { fs.appendFileSync(target, text + "\n"); } catch (_e) { /* the console has it */ } }
  }
  if (summary.untrusted.length) return 2;
  return summary.defects.length ? 1 : 0;
}

module.exports = { HORIZONS, DELIBERATE_ALARMS, CANARY, readReport, summarize, renderSummary };

if (require.main === module) process.exit(main(process.argv.slice(2)));
