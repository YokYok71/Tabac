// THREE CHECKERS MEASURED `dist/`, AND ONLY ONE CHECKED THAT IT IS UP TO DATE.
// (A fourth, `scripts/offline-launch.cjs`, came later and is pinned below too.)
//
// `size:check`, `i18n:layout` and `theme:contrast` all judge the BUILT
// application. Only the first had learned — the hard way — that the existence
// of `dist/index.html` is not enough: running the check after editing a source
// returns a confident verdict on the PREVIOUS bundle.
//
// This is not hypothetical, and the demonstration was made on me: two full
// `theme:contrast` campaigns measured an hour-old bundle, green end to end.
// That is what took a stable count of 2566 elements to 2565 after a rebuild,
// without the slightest source change between the two. **A check that bears
// on the wrong artefact looks exactly like a check that bears on the right
// one.**

import { describe, it, expect } from "vitest";
import { readFileSync, mkdtempSync, writeFileSync, mkdirSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";

const req = createRequire(import.meta.url);
const FRESH = req("../../scripts/distFreshness.cjs");

function strip(p: string): string {
  return readFileSync(p, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, (m) => " ".repeat(m.length))
    .replace(/(^|[^:])\/\/[^\n]*/g, (m, p1) => p1 + " ".repeat(m.length - p1.length));
}

/** A fake repository: an index built at `builtAt`, sources dated at will. */
function fixture(files: Record<string, number>, builtAt: number) {
  const root = mkdtempSync(join(tmpdir(), "fresh-"));
  const src = join(root, "src");
  mkdirSync(join(src, "__tests__"), { recursive: true });
  const index = join(root, "index.html");
  writeFileSync(index, "x");
  utimesSync(index, builtAt / 1000, builtAt / 1000);
  for (const [rel, when] of Object.entries(files)) {
    const full = join(src, rel);
    mkdirSync(join(full, ".."), { recursive: true });
    writeFileSync(full, "y");
    utimesSync(full, when / 1000, when / 1000);
  }
  return { root, src, index };
}

const T0 = 1_700_000_000_000;

describe("a dist older than the sources is refused", () => {
  it("a source newer than the build is reported", () => {
    const f = fixture({ "App.tsx": T0 + 60_000 }, T0);
    expect(FRESH.staleSources(f.src, f.index).length).toBe(1);
  });

  it("a build newer than everything is accepted", () => {
    const f = fixture({ "App.tsx": T0 - 60_000, "utils.ts": T0 - 10 }, T0);
    expect(FRESH.staleSources(f.src, f.index)).toEqual([]);
  });

  it("TESTS never make the bundle stale", () => {
    // They do not go into the bundle, so counting them would fail the gate on
    // every test-only commit — a guard one would learn to work around, which
    // this repository has already paid for elsewhere.
    const f = fixture({ "__tests__/a.test.ts": T0 + 60_000 }, T0);
    expect(FRESH.staleSources(f.src, f.index)).toEqual([]);
  });

  it("a filesystem failure is tolerated, a broken guard is not", () => {
    // The distinction is the original lesson: a catch-all `catch` has already
    // made a stale bundle report OK, because a guard that silently does
    // nothing reads as « verified ».
    expect(FRESH.staleSources("/does/not/exist", "/does/not/exist/index.html")).toEqual([]);
    expect(() => FRESH.staleSources(null as any, null as any)).toThrow();
  });

  it("the message says what to do and carries NO checker name", () => {
    // Two of the three callers go through a `die()` that already prefixes,
    // hence the « theme:contrast — theme:contrast: … » observed before the fix.
    const m = FRESH.staleMessage(["/r/src/App.tsx"], "/r");
    expect(m).toContain("npm run build");
    expect(m).toContain("src/App.tsx");
    expect(m).not.toMatch(/theme:contrast|i18n:layout|check-bundle-size/);
  });
});

describe("every checker that measures dist/ applies the rule", () => {
  // What rots here is not the rule but the number of consumers: it lived for a
  // year in only one of the first three. Every checker that measures `dist/`
  // must go through the same module; `offline-launch.cjs` is the fourth.
  const FILES = [
    "scripts/check-bundle-size.cjs",
    "scripts/i18n-layout.cjs",
    "scripts/theme-contrast.cjs",
    "scripts/offline-launch.cjs",
  ];

  it("each consults staleSources and stops", () => {
    for (const f of FILES) {
      const src = strip(f);
      expect(src, f + " does not check that dist/ is fresh")
        .toMatch(/FRESH\.staleSources\(/);
      expect(src, f + " detects a stale dist and carries on anyway")
        .toMatch(/staleSrc\.length|stale\.length/);
    }
  });

  it("none has kept a local copy of the rule", () => {
    // A second implementation is the drift this repository keeps paying for:
    // it starts out right, then one of the two is fixed and not the other.
    for (const f of FILES) {
      expect(strip(f), f + " re-implements the walk instead of importing it")
        .not.toMatch(/mtimeMs\s*>\s*builtAt/);
    }
  });
});
