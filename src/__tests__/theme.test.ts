/**
 * colour theme + light/dark mode infrastructure.
 * Covers the pure `alpha()` tint helper + the `THEMES` registry +
 * `MODE_LIGHT` + the mode-aware `applyTheme()` <html> CSS-var writer
 * (the swap mechanism behind the Settings "Thème" + "Mode" toggles).
 */
import { describe, it, expect, beforeEach } from "vitest";
import { alpha, THEMES, THEME_VARS, MODE_LIGHT, applyTheme, C } from "../theme-curator.ts";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { execSync } from "node:child_process";
import ts from "typescript";

describe("alpha()", () => {
  it("converts a 2-hex-digit alpha suffix to an equivalent color-mix()", () => {
    // "88" = 136/255 ≈ 53.3%
    expect(alpha("#d4a661", "88")).toBe("color-mix(in srgb, #d4a661 53.3%, transparent)");
    // "22" = 34/255 ≈ 13.3%
    expect(alpha(C.brass, "22")).toBe(`color-mix(in srgb, ${C.brass} 13.3%, transparent)`);
  });
  it("works with a var() colour (the whole point — hex concat would be invalid)", () => {
    expect(alpha("var(--c-brass, #d4a661)", "ff"))
      .toBe("color-mix(in srgb, var(--c-brass, #d4a661) 100%, transparent)");
  });
  it("falls back to the raw colour on an unparseable suffix", () => {
    expect(alpha("#123456", "zz")).toBe("#123456");
  });
});

const HEX = /^#[0-9a-f]{6}$/i;

describe("THEMES registry", () => {
  it("ships brass, steel and english with theme_<id> labels", () => {
    expect(Object.keys(THEMES).sort()).toEqual(["brass", "english", "steel"]);
    for (const id of Object.keys(THEMES)) expect(THEMES[id]!.label).toBe("theme_" + id);
  });
  it("brass has no dark overrides (fallback vault); steel/english override real hex vars", () => {
    expect(THEMES.brass!.vars).toEqual({});
    for (const id of ["steel", "english"]) {
      const keys = Object.keys(THEMES[id]!.vars);
      expect(keys.length).toBeGreaterThan(0);
      keys.forEach((k) => expect(THEME_VARS).toContain(k));
      Object.values(THEMES[id]!.vars).forEach((v) => expect(v).toMatch(HEX));
    }
  });
  it("every theme carries a lightAccent (brass trio + title + top glow), all known vars", () => {
    for (const id of Object.keys(THEMES)) {
      expect(Object.keys(THEMES[id]!.lightAccent).sort())
        .toEqual(["--c-brass", "--c-brass-dim", "--c-brass-hi", "--c-title", "--c-wash-top"]);
      Object.keys(THEMES[id]!.lightAccent).forEach((k) => expect(THEME_VARS).toContain(k));
      // accents are hex; the top-glow is an rgba().
      Object.values(THEMES[id]!.lightAccent).forEach((v) =>
        expect(v).toMatch(/^(#[0-9a-f]{6}|rgba?\([\d.,\s]+\))$/i));
    }
  });
  it("MODE_LIGHT only sets known theme vars, all real colours (hex or rgba)", () => {
    Object.keys(MODE_LIGHT).forEach((k) => expect(THEME_VARS).toContain(k));
    // Every theme var used to be a bare colour. `--c-dock-shadow`
    // is the first that is not — it carries a whole box-shadow list, because the
    // dock's elevation has to differ by mode (a white inset bevel is meaningless
    // on a near-white pill, and a 0.5-alpha shadow is far too heavy on cream).
    // Keep the colour rule for everything else rather than loosening it to
    // "anything": an unchecked value is how a junk var would slip in.
    const NON_COLOUR = new Set(["--c-dock-shadow"]);
    Object.entries(MODE_LIGHT).forEach(([k, v]) => {
      if (NON_COLOUR.has(k)) return;
      // Surfaces/text/semantics are hex; the decorative wash is an rgba() glow.
      expect(v, `${k} should be a colour`).toMatch(/^(#[0-9a-f]{6}|rgba?\([\d.,\s]+\))$/i);
    });
    // The shadow still has to BE a shadow: a length offset plus a colour.
    const shadow = MODE_LIGHT["--c-dock-shadow"]!;
    expect(shadow).toMatch(/\d+px/);
    expect(shadow).toMatch(/rgba?\([\d.,\s]+\)|#[0-9a-f]{3,8}/i);
  });

  it("the dock pill is equally translucent in both modes", () => {
    // An earlier release flipped the pill's tint for light mode AND raised its alpha
    // 0.24 → 0.72, while its comment said "same translucency, opposite tint".
    // Nothing checked that claim, so light mode shipped three times more opaque
    // than dark — a near-solid slab where dark had frosted glass. Reported from
    // the app. Only the TINT was ever needed to fix the 2.27:1 label contrast.
    const alphaOf = (s: string) => {
      const m = s.match(/rgba\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*,\s*([\d.]+)\s*\)/);
      expect(m, `no rgba alpha found in "${s}"`).toBeTruthy();
      return parseFloat(m![1]!);
    };
    // C.dockPill is `var(--c-dock-pill, <dark value>)` — the fallback IS dark mode.
    expect(alphaOf(C.dockPill)).toBe(alphaOf(MODE_LIGHT["--c-dock-pill"]!));
  });

  it("the dock's DARK elevation is byte-identical to the pre-tokenisation value", () => {
    // The dock is the one component whose look can only be trusted on an
    // INSTALLED iOS PWA, so tokenising its shadow was only safe because the dark
    // fallback did not move. Pinning the exact string is what makes that
    // claim checkable rather than asserted.
    expect(C.dockShadow).toBe(
      "var(--c-dock-shadow, 0 14px 40px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.04))",
    );
    // Light mode drops the white bevel entirely — an inset highlight exists to
    // catch light on a DARK surface; on cream it is invisible noise.
    expect(MODE_LIGHT["--c-dock-shadow"]).not.toContain("inset");
    expect(MODE_LIGHT["--c-dock-shadow"]).not.toContain("255,255,255");
    // ...and the dock must actually USE it. Asserting only the token strings
    // left the whole fix revertible with nothing red: putting the old
    // literal back in BottomDock passed every test and every lint rule, because
    // the tinted-rgba ban exempts pure-neutral values — which is precisely why
    // the shadow stayed mode-blind for so long. The pill's `background` is
    // caught by no-restricted-syntax; the elevation was guarded by nothing.
    const dock = readFileSync(resolve(__dirname, "../components/curator/BottomDock.tsx"), "utf8");
    expect(dock, "BottomDock must consume C.dockShadow").toContain("boxShadow: C.dockShadow");
    // Target the DEFECT, not every literal. A first version banned any quoted
    // boxShadow and immediately flagged the brass indicator's glow — a correct
    // `\`0 0 10px ${alpha(accent, "aa")}\`` — i.e. it repeated, in a test, the
    // over-strict mistake just fixed in the lint rule: a guard that forces
    // correct code to be rewritten to please it.
    const code = dock.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(code, "the mode-blind shadow must not come back inline")
      .not.toMatch(/rgba\(0,\s*0,\s*0,\s*0\.5\)|inset 0 1px 0 rgba\(255,\s*255,\s*255/);
  });
});

describe("applyTheme()", () => {
  beforeEach(() => {
    THEME_VARS.forEach((v) => document.documentElement.style.removeProperty(v));
  });
  const get = (v: string) => document.documentElement.style.getPropertyValue(v);

  it("dark mode sets the steel accent + surface overrides", () => {
    applyTheme("steel", "dark");
    expect(get("--c-brass")).toBe("#7fb0d8");
    expect(get("--c-bg")).toBe("#0c1017");
    // dark mode leaves text/semantic on their fallback (no override)
    expect(get("--c-tx")).toBe("");
  });
  it("light mode applies the parchment base + the theme's dark accent", () => {
    applyTheme("steel", "light");
    // parchment surfaces + dark text from MODE_LIGHT
    expect(get("--c-bg")).toBe("#e7ddc6");
    expect(get("--c-tx")).toBe("#2e2a1e");
    expect(get("--c-ink")).toBe("#f4eede");
    // steel's DARK accent (not the pale dark-mode blue)
    expect(get("--c-brass")).toBe("#2f6088");
    expect(get("--c-title")).toBe("#284f70");
  });
  it("brass light mode still gets the parchment base + a dark gold accent", () => {
    applyTheme("brass", "light");
    expect(get("--c-bg")).toBe("#e7ddc6");
    // The exact value is owned by `npm run theme:contrast` (it must clear AA on
    // the parchment ground, so a triage pass may retune it — one pass moved it
    // from #7d5f18). What this pin proves is the BRANCH: light mode applied the
    // lightAccent map, not the dark vars (whose fallback is a pale #d4a661).
    expect(get("--c-brass")).toBe("#7a5c17");
  });
  it("switching back to dark brass clears every override (fallback dark)", () => {
    applyTheme("steel", "light");
    applyTheme("brass", "dark");
    THEME_VARS.forEach((v) => expect(get(v)).toBe(""));
  });
  it("treats an unknown theme id as the default", () => {
    applyTheme("steel", "dark");
    applyTheme("does-not-exist", "dark");
    THEME_VARS.forEach((v) => expect(get(v)).toBe(""));
  });
});


/**
 * THE TASTING CTA, locked BY COMPUTATION and not by the hex values.
 *
 * This button carried `#a8453f → #df6a40` under a comment saying that « a
 * filled focal has its own contrast, not the text rule » — even though it
 * CARRIES a title and a sub-line. `theme:contrast` SKIPPED every element on
 * a gradient, so this CTA had never been measured: once the bracketing was
 * written, the cream gave 4.83:1 on one stop and **2.76:1** on the other, the
 * sub-line 2.39:1. No ink could save it (a pure white topped out at
 * 3.35:1) — it was the BACKGROUND.
 *
 * The guard recomputes the WCAG ratio instead of pinning the hex values: it
 * lets the hue evolve and accepts only what stays readable. Pinning
 * `"#7e342f"` would have frozen one colour while letting the defect back in at
 * the first retouch.
 */
describe("the tasting CTA stays readable along the whole gradient", () => {
  const lum = (hex: string) => {
    const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
    if (!m) throw new Error(`not a 6-digit hex: ${hex}`);
    const h = m[1]!;
    const ch = [0, 2, 4].map((i) => {
      const v = parseInt(h.slice(i, i + 2), 16) / 255;
      return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
  };
  const ratio = (a: string, b: string) => {
    const x = lum(a), y = lum(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  };
  // The tokens are FIXED hex values (not switched by the mode) — that is what
  // makes this computation possible outside a browser. Non-vacuity: if one
  // became a `var(...)`, `lum` would throw rather than return a silent green.
  const src = readFileSync(resolve("src/theme-curator.ts"), "utf8");
  const tok = (name: string) => {
    const m = new RegExp(`\\b${name}:\\s*"(#[0-9a-fA-F]{6})"`).exec(src);
    if (!m) throw new Error(`token ${name} not found or not hex`);
    return m[1]!;
  };

  it("the ink reaches 4.5:1 on BOTH stops, not just the darker one", () => {
    const ink = tok("ctaInk");
    for (const stop of ["ctaFrom", "ctaTo"] as const) {
      const r = ratio(ink, tok(stop));
      expect(r, `${stop} (${tok(stop)}) against ctaInk (${ink}): ${r.toFixed(2)}:1`)
        .toBeGreaterThanOrEqual(4.5);
    }
  });

  it("and the two stops differ (otherwise the guard would check only one colour)", () => {
    expect(tok("ctaFrom")).not.toBe(tok("ctaTo"));
  });
});

// « Do NOT shrink tx3 below 13px » stood in `theme-curator.ts` and in
// docs/ui.md, in prose only, while 83 places did exactly that — some at 9px.
// An audit of the code against the documentation listed them and the user
// ruled the code wrong (29 Dec 2026). The tertiary grey clears AA by a narrow
// margin (4.29:1 at worst), which is why the rule exists: it has no room left
// to lose at a small size. Every such site now uses `C.tx2`.
//
// WHAT THIS READS, and what it cannot. A colour and a size written TOGETHER:
// a style object carrying both `color: C.tx3` and a `fontSize`, a `<Lbl>`
// given `color={C.tx3}` (its default size is 12.5), and a CSS rule in an
// injected stylesheet carrying both. A grey that INHERITS its size from a
// parent is invisible here — three of the 83 were that shape, found by
// walking every screen in a browser and reading computed styles.
describe("the tertiary grey is never used under 13px", () => {
  const MIN = 13;
  const LBL_DEFAULT_SIZE = 12.5;
  const files = execSync("git ls-files src", { encoding: "utf8" }).split("\n")
    .filter((f) => /\.(tsx?|jsx)$/.test(f) && !f.includes("__tests__"));

  // fs(N) | N | a ? x : y → the smallest size it can take; null when it is not
  // a literal (a prop, a variable) and nothing can be said.
  function sizeOf(node: ts.Node | undefined): number | null {
    if (!node) return null;
    if (ts.isParenthesizedExpression(node)) return sizeOf(node.expression);
    if (ts.isCallExpression(node) && node.expression.getText() === "fs") return sizeOf(node.arguments[0]);
    if (ts.isNumericLiteral(node)) return parseFloat(node.text);
    if (ts.isConditionalExpression(node)) {
      const a = sizeOf(node.whenTrue), b = sizeOf(node.whenFalse);
      return a == null ? b : b == null ? a : Math.min(a, b);
    }
    return null;
  }

  function scan(file: string, src: string): { hits: string[]; pairs: number } {
    const hits: string[] = [];
    let pairs = 0;
    const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true,
      file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const at = (n: ts.Node) => file + ":" + (sf.getLineAndCharacterOfPosition(n.getStart()).line + 1);
    const walk = (n: ts.Node): void => {
      if (ts.isObjectLiteralExpression(n)) {
        let grey: ts.Node | null = null, size: number | null = null, sized = false;
        for (const p of n.properties) {
          if (!ts.isPropertyAssignment(p)) continue;
          const k = p.name.getText();
          if (k === "color" && /\bC\.tx3\b/.test(p.initializer.getText())) grey = p;
          if (k === "fontSize") { sized = true; size = sizeOf(p.initializer); }
        }
        if (grey && sized) {
          pairs++;
          if (size != null && size < MIN) hits.push(at(grey) + " fontSize " + size);
        }
      }
      if ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && n.tagName.getText() === "Lbl") {
        let grey: ts.Node | null = null, size: number | null = LBL_DEFAULT_SIZE;
        for (const a of n.attributes.properties) {
          if (!ts.isJsxAttribute(a) || !a.initializer || !ts.isJsxExpression(a.initializer)) continue;
          const k = a.name.getText();
          if (k === "color" && /\bC\.tx3\b/.test(a.initializer.getText())) grey = a;
          if (k === "size") size = sizeOf(a.initializer.expression);
        }
        if (grey) {
          pairs++;
          if (size != null && size < MIN) hits.push(at(grey) + " <Lbl> size " + size);
        }
      }
      ts.forEachChild(n, walk);
    };
    walk(sf);
    // Injected stylesheets: `.x { font-size: ${fs(12.5)}; color: ${C.tx3}; }`.
    src.split("\n").forEach((line, i) => {
      const m = line.match(/font-size:\s*\$\{fs\(([\d.]+)\)\}/);
      if (!m || !/color:\s*\$\{C\.tx3\}/.test(line)) return;
      pairs++;
      if (parseFloat(m[1]!) < MIN) hits.push(file + ":" + (i + 1) + " css font-size " + m[1]);
    });
    return { hits, pairs };
  }

  it("no style, <Lbl> or injected rule pairs C.tx3 with a size under 13", () => {
    const hits: string[] = [];
    let pairs = 0;
    for (const f of files) {
      const r = scan(f, readFileSync(f, "utf8"));
      hits.push(...r.hits);
      pairs += r.pairs;
    }
    // Non-vacuity: the grey IS still paired with a size in many places (13px
    // and above). Zero pairs would mean the scan reads nothing.
    expect(pairs, "the scan found no C.tx3 + size pair at all — it reads nothing").toBeGreaterThan(20);
    expect(hits, "use C.tx2 for text under 13px:\n" + hits.join("\n")).toEqual([]);
  });

  it("the scan sees each of the three shapes", () => {
    const sample = [
      "const a = <div style={{ color: C.tx3, fontSize: fs(11) }} />;",
      "const b = <Lbl color={C.tx3}>x</Lbl>;",
      "const c = <Lbl size={10} color={C.tx3}>x</Lbl>;",
      "const d = `.x { font-size: ${fs(12.5)}; color: ${C.tx3}; }`;",
      "const ok1 = <div style={{ color: C.tx3, fontSize: fs(13) }} />;",
      "const ok2 = <Lbl size={13} color={C.tx3}>x</Lbl>;",
      "const ok3 = <div style={{ color: C.tx2, fontSize: fs(9) }} />;",
      "const e = <div style={{ color: on ? C.brass : C.tx3, fontSize: big ? fs(14) : fs(12) }} />;",
    ].join("\n");
    const r = scan("sample.tsx", sample);
    expect(r.hits.map((h) => h.replace(/^sample\.tsx:/, ""))).toEqual([
      "1 fontSize 11", "2 <Lbl> size 12.5", "3 <Lbl> size 10", "8 fontSize 12", "4 css font-size 12.5",
    ]);
  });
});
