// THE FAN-OUT OF THE TWO BROWSER CHECKERS.
//
// These two campaigns are OPT-IN because they cost ~55 min and ~45 min, and
// opt-in is precisely what left `prune` red for nine releases: a gate nobody
// runs is documentation. The cost also distorted the work around them —
// validating a WIDENED checker required a whole campaign, so the honest move
// (measuring) competed with an hour of waiting.
//
// Measured afterwards: the full layout matrix (864 renders) goes from ~55 min
// to ~10, the contrast run from ~45 min to ~2. This file pins the three
// properties without which that gain would be a lie.

import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const req = createRequire(import.meta.url);
const PAR = req("../../scripts/parallelRun.cjs");

/** A script's source, with comments blanked (length preserved). */
function strip(p: string): string {
  return readFileSync(p, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, (m) => " ".repeat(m.length))
    .replace(/(^|[^:])\/\/[^\n]*/g, (m, p1) => p1 + " ".repeat(m.length - p1.length));
}

const OPTS = {
  label: "x", script: "i18n-layout.cjs", envVar: "X_AXIS",
  shards: ["a", "b", "c"], portVar: "X_PORT", port: 9999, url: "http://localhost:9999/",
};

describe("a shard never re-splits", () => {
  afterEach(() => { delete process.env[PAR.SHARD_ENV]; });

  it("returns false when the shard marker is set", async () => {
    // THE LOAD-BEARING GUARD. Without it every child re-splits, and six
    // children spawn thirty-six: a fork bomb that presents itself as a
    // slightly slow campaign. It must be tested first because wiring it INTO
    // the test process is the only way to check it without running the path
    // that calls process.exit.
    process.env[PAR.SHARD_ENV] = "1";
    expect(await PAR.maybeFanOut(OPTS),
      "a shard re-split — every child spawns N more").toBe(false);
  });

  it("returns false for an axis already reduced to one value", async () => {
    // `-- --langs de` reduces `shards` to one entry; splitting into a single
    // child would add a process and an output redirect for nothing.
    expect(await PAR.maybeFanOut(Object.assign({}, OPTS, { shards: ["de"] }))).toBe(false);
    expect(await PAR.maybeFanOut(Object.assign({}, OPTS, { shards: [] }))).toBe(false);
  });
});

describe("the preview server is SHARED, not duplicated", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => { globalThis.fetch = realFetch; });

  it("adopts a server already listening instead of launching a second one", async () => {
    // This is what makes N shards possible: each script launched its own
    // `vite preview --strictPort`, so six shards would have meant five failures
    // on a taken port. The parent launches ONE and each shard finds it up.
    globalThis.fetch = vi.fn().mockResolvedValue({ ok: true }) as any;
    const r = await PAR.startPreview(9999, "http://localhost:9999/");
    expect(r.adopted, "a second server was launched on a port already in use").toBe(true);
    expect(r.failed).toBeFalsy();
    expect((globalThis.fetch as any).mock.calls.length,
      "the probe was not made").toBeGreaterThan(0);
  });

  it("the launched server REALLY dies, and stopping waits for its death", () => {
    // vite 8.4 added a per-project lock: a second `vite preview` refuses to
    // start while a first one is ALIVE. Two launcher defects, harmless until
    // then, turned red the browser job of the Dependabot PR that brought it:
    // (1) launched via `npx`, `kill()` killed npx and left vite orphaned;
    // (2) even once killed, stopping returned before the process died, and
    // `i18n:layout` started while `theme:contrast`'s old PID was still alive.
    // MEASURED: each one alone is enough to turn the contrast → layout
    // sequence red.
    const src = strip("scripts/parallelRun.cjs");
    expect(src, "vite is still launched via npx — kill() will only reach npx")
      .not.toMatch(/spawn\(\s*["']npx["']/);
    expect(src, "vite is not launched directly by node")
      .toMatch(/spawn\(process\.execPath,\s*\[path\.join\(ROOT,\s*"node_modules",\s*"vite",\s*"bin",\s*"vite\.js"\)/);
    expect(src, "stop() returns without waiting for the process to exit")
      .toMatch(/const stop = async \(\) => \{\s*kill\(\);\s*await exited;\s*\}/);
    expect(src, "the parent does not wait for the server to stop").toMatch(/await pre\.stop\(\)/);
    for (const f of ["scripts/i18n-layout.cjs", "scripts/theme-contrast.cjs"])
      expect(strip(f), f + " does not wait for the server to stop").toMatch(/await stop\(\)/);
  });

  it("the parent's port is passed to the shards", () => {
    // Without `portVar`, each child would fall back to the default port and
    // relaunch a server — the adoption above would be useless.
    const src = strip("scripts/parallelRun.cjs");
    expect(src, "the port is not passed to the child").toMatch(/\[o\.portVar\]:\s*String\(o\.port\)/);
    expect(src, "the shard marker is not set on the child")
      .toMatch(/\[SHARD_ENV\]:/);
  });
});

describe("both checkers are wired to the same mechanism", () => {
  // Missing-on-the-sibling is the most repeated defect of this pair of
  // scripts: three times an axis was added on one side and never read on the
  // other. A shared mechanism is only worth anything if it is plugged in on
  // both sides.
  const FILES = ["scripts/i18n-layout.cjs", "scripts/theme-contrast.cjs"];

  it("each one splits and each one adopts the server", () => {
    for (const f of FILES) {
      const src = strip(f);
      expect(src, f + " does not split").toMatch(/PAR\.maybeFanOut\(/);
      expect(src, f + " launches its own server instead of adopting the parent's")
        .toMatch(/PAR\.startPreview\(/);
      expect(src, f + " still launches a `vite preview` directly")
        .not.toMatch(/spawn\([^)]*vite/);
    }
  });

  it("each one splits on ITS axis, and the axis exists", () => {
    // A shard must name a thing — « de », « steel/dark » — so that a failure
    // is readable; an index says nothing, and a round-robin over the flattened
    // matrix can get a combination wrong without it showing.
    expect(strip("scripts/i18n-layout.cjs")).toMatch(/shards:\s*LANGS/);
    expect(strip("scripts/theme-contrast.cjs")).toMatch(/THEMES\.flatMap/);
  });

  it("a shard's palette TAKES PRECEDENCE over the two axis variables", () => {
    // Two sources for the same axis always end up contradicting each other —
    // the reason argv is not passed to the children either.
    const src = strip("scripts/theme-contrast.cjs");
    expect(src, "THEMES does not honour the shard's palette")
      .toMatch(/PALETTE\[0\]\s*\?\s*\[PALETTE\[0\]\]/);
    expect(src, "MODES does not honour the shard's palette")
      .toMatch(/PALETTE\[1\]\s*\?\s*\[PALETTE\[1\]\]/);
  });

  it("a red shard stays red", () => {
    // The only property that matters for a GATE: aggregating six outputs must
    // not drown a failure. Without this `exit(1)` the parallel campaign would
    // report green whatever happened, which is worse than no campaign at all.
    const src = strip("scripts/parallelRun.cjs");
    expect(src).toMatch(/bad\.length[\s\S]{0,400}process\.exit\(1\)/);
  });
});
