// THE APP HAD ONLY ONE REGION LANDMARK, AND IT WAS NOT THE CONTENT.
//
// Swept across all of `src/`: `BottomDock` carries a `<nav>` and there was
// nothing else — no `<main>`, anywhere. The consequence is small and
// permanent: a screen reader offers no "skip to content" jump, so reaching the
// page means going through the top bar on every navigation, on every view,
// every time.
//
// WHY AT SOURCE LEVEL AND NOT THROUGH A RENDER. `CuratorApp` mounts ALL the
// views and requires the full context; what rots here is not a behaviour but
// the TAG, and an assertion on the tag reads where it is written. Comments are
// blanked first: the one explaining the choice contains the word `<main>`, so
// a naive search would find it and declare the landmark present — the trap
// this repo has hit four times.
//
// WHAT IS NOT REQUIRED: a `<header>` per view. Each `TopBar` is a candidate,
// but there is one per screen and the value of a second landmark is much
// lower than that of the first; imposing it would be the over-strict guard
// that gets twenty-nine views rewritten to satisfy a rule.

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

function blank(p: string): string {
  return readFileSync(p, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, (m) => " ".repeat(m.length))
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, (m) => " ".repeat(m.length))
    .replace(/(^|[^:])\/\/[^\n]*/g, (m, p1) => p1 + " ".repeat(m.length - p1.length));
}

describe("the app declares its landmark regions", () => {
  it("the content column is a <main>, opened and closed", () => {
    const src = blank("src/CuratorApp.tsx");
    expect(src, "no <main> in the shell").toMatch(/<main\s/);
    expect(src, "<main> never closed").toContain("</main>");
    // Only one: two main regions is a parsing error for an assistive
    // technology, not a harmless redundancy.
    expect((src.match(/<main[\s>]/g) || []).length).toBe(1);
    expect((src.match(/<\/main>/g) || []).length).toBe(1);
  });

  it("the navigation bar keeps its own", () => {
    // Non-vacuity in the other direction: the landmark that already existed
    // must not disappear along the way.
    expect(blank("src/components/curator/BottomDock.tsx")).toMatch(/<nav\s/);
  });
});
