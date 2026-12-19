// fast-check 5 made `fc.assert` return a Promise. Un-awaited, a FAILING
// property no longer fails its test: measured on 19 Dec 2026, the test reports
// "1 passed" and the failure surfaces only as a detached "Unhandled Rejection"
// — attributed to no test, and easy to read past. The typecheck says nothing
// (an unused Promise is legal), so this test is the guard: every `fc.assert(`
// in the test suite must be directly preceded by `await`.
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(__dirname, "..", "..");

function walk(dir: string, acc: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, acc);
    else if (/\.(ts|tsx)$/.test(name)) acc.push(p);
  }
  return acc;
}

describe("fast-check: every fc.assert is awaited", () => {
  const files = walk(join(ROOT, "src")).filter(f => f !== __filename);
  const users = files.filter(f => readFileSync(f, "utf8").includes("fc.assert("));

  it("finds the property suites (non-vacuity)", () => {
    expect(users.length, "no file calls fc.assert — the scan stopped matching").toBeGreaterThan(5);
  });

  it("no fc.assert( without await in front of it", () => {
    const bad: string[] = [];
    for (const f of users) {
      const lines = readFileSync(f, "utf8").split("\n");
      lines.forEach((l, i) => {
        if (/^\s*\/\//.test(l)) return;
        for (const m of l.matchAll(/fc\.assert\(/g)) {
          if (!/await\s+$/.test(l.slice(0, m.index))) bad.push(`${relative(ROOT, f)}:${i + 1}`);
        }
      });
    }
    expect(bad, "un-awaited fc.assert: a failing property would pass its test").toEqual([]);
  });
});
