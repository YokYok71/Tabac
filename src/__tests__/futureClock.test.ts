// `npm run test:future` (scripts/future-clock.cjs) runs this whole suite with
// the clock moved forward, to find the tests a calendar date will break. This
// file holds the case that run relies on, and the checks of its own parts.
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

const fc = createRequire(import.meta.url)("../../scripts/future-clock.cjs");

describe("the clock-shifted run", () => {
  // THE CANARY. `performance` is not shifted, so it gives the real time
  // whatever the setup file did. In an ordinary run the two clocks agree; in
  // a shifted one they differ by exactly the shift. If the setup file was not
  // loaded, this fails — and the runner refuses to call the suite clean. A
  // shift that did not apply reads exactly like a suite with nothing to find.
  it("the clock is the real one, or moved forward by exactly CLOCK_SHIFT_DAYS", () => {
    const real = performance.timeOrigin + performance.now();
    const shift = Number(process.env.CLOCK_SHIFT_DAYS || "0") * 86400000;
    expect(Math.abs(Date.now() - real - shift), "Date.now()").toBeLessThan(60000);
    expect(Math.abs(new Date().getTime() - real - shift), "new Date()").toBeLessThan(60000);
    // A date built from a value never moves.
    expect(new Date("2026-01-02T00:00:00Z").toISOString()).toBe("2026-01-02T00:00:00.000Z");
  });

  it("the runner looks for this canary under its real name", () => {
    const self = readFileSync(fc.CANARY.file, "utf8");
    expect(self).toContain('it("' + fc.CANARY.title + '"');
  });

  it("every deliberate alarm names a test that exists, and says why", () => {
    expect(fc.DELIBERATE_ALARMS.length).toBeGreaterThan(0);
    for (const a of fc.DELIBERATE_ALARMS) {
      expect(readFileSync(a.file, "utf8"), a.file).toContain(a.title);
      expect(String(a.why).length, "a reason for " + a.title).toBeGreaterThan(20);
    }
  });

  const report = (cases: Array<[string, string, string]>) => ({
    testResults: Object.entries(cases.reduce<Record<string, any[]>>((acc, [file, title, status]) => {
      (acc[file] = acc[file] || []).push({ title, status });
      return acc;
    }, {})).map(([file, assertionResults]) => ({ name: process.cwd() + "/" + file, status: "passed", assertionResults })),
  });
  const canaryOk: [string, string, string] = [fc.CANARY.file, fc.CANARY.title, "passed"];
  const alarm = fc.DELIBERATE_ALARMS[0];

  it("a failing test is a defect, listed with the NEAREST horizon it fails at", () => {
    const near = { days: 400, ...fc.readReport(report([canaryOk, ["src/__tests__/a.test.ts", "ages", "passed"]])) };
    const mid = { days: 800, ...fc.readReport(report([canaryOk, ["src/__tests__/a.test.ts", "ages", "failed"]])) };
    const far = { days: 3650, ...fc.readReport(report([canaryOk, ["src/__tests__/a.test.ts", "ages", "failed"]])) };
    const s = fc.summarize([far, near, mid]);
    expect(s.defects).toEqual([{ file: "src/__tests__/a.test.ts", title: "ages", days: 800, deliberate: false }]);
    expect(s.untrusted).toEqual([]);
    expect(fc.renderSummary(s, [400, 800, 3650], Date.parse("2027-01-01T00:00:00Z")))
      .toContain("fails at +800 days (by 2029-03-11)");
  });

  it("a WINDOW — red at one horizon, green at a later one — is still reported", () => {
    const mid = { days: 800, ...fc.readReport(report([canaryOk, ["src/__tests__/a.test.ts", "window", "failed"]])) };
    const far = { days: 3650, ...fc.readReport(report([canaryOk, ["src/__tests__/a.test.ts", "window", "passed"]])) };
    expect(fc.summarize([mid, far]).defects.map((d: any) => d.days)).toEqual([800]);
  });

  it("a deliberate alarm is reported apart and is not a defect", () => {
    const run = { days: 400, ...fc.readReport(report([canaryOk, [alarm.file, alarm.title, "failed"]])) };
    const s = fc.summarize([run]);
    expect(s.defects).toEqual([]);
    expect(s.alarms.map((a: any) => a.title)).toEqual([alarm.title]);
    // ANOTHER test of the same file is not excused by the entry.
    const other = { days: 400, ...fc.readReport(report([canaryOk, [alarm.file, "something else", "failed"]])) };
    expect(fc.summarize([other]).defects).toHaveLength(1);
  });

  it("a run whose canary did not pass is never read as clean", () => {
    const noCanary = { days: 400, ...fc.readReport(report([["src/__tests__/a.test.ts", "ages", "passed"]])) };
    const failedCanary = { days: 800, ...fc.readReport(report([[fc.CANARY.file, fc.CANARY.title, "failed"]])) };
    const noReport = { days: 3650, ...fc.readReport(null) };
    const s = fc.summarize([noCanary, failedCanary, noReport]);
    expect(s.untrusted).toEqual([400, 800, 3650]);
    // …and the failed canary is not listed as a test the calendar breaks.
    expect(s.defects).toEqual([]);
    expect(fc.renderSummary(s, [400, 800, 3650])).toContain("cannot be trusted");
    expect(fc.renderSummary(s, [400, 800, 3650])).not.toContain("No test breaks");
  });

  it("a file that did not load counts as a failure", () => {
    const r = fc.readReport({ testResults: [{ name: process.cwd() + "/src/__tests__/b.test.ts", status: "failed", assertionResults: [] }] });
    expect(r.failed).toEqual([{ file: "src/__tests__/b.test.ts", title: "(the file did not load)" }]);
  });
});
