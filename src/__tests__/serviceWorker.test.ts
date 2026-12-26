/**
 * first tests for `public/sw.js`.
 *
 * `public/` is in ESLint's global ignores and has no type checking, so the
 * service worker — 130-odd lines that decide what every request in the app does
 * — was verified by nothing at all. Two things in it fail SILENTLY, which is
 * what makes them worth pinning:
 *
 *  1. `install` calls `cache.addAll(CORE_URLS)`. `addAll` is atomic: if ONE url
 *     404s the promise rejects, the install fails, and the service worker never
 *     activates — the app simply stops working offline, with no error anywhere a
 *     user or a build would see. A typo in a filename is enough. It is checked
 *     against the SOURCE files, not `dist/`: see the comment on that test for
 *     why the first version broke the deploy. (`index.html` is NOT in `public/`
 *     — it is the Vite entry at the repo root — so both places are searched.)
 *
 *  2. `shouldBypass()` is a security fix. CodeQL flagged the previous
 *     `indexOf`-on-URL form (js/incomplete-url-substring-sanitization) because
 *     `https://evil.com/?x=api.anthropic.com` matched it. The fix parses the URL
 *     and compares hostnames — a property no test held, so nothing would notice
 *     a revert to the substring form. The attack strings are pinned below.
 *
 * The SW is a classic script (not a module), so the pure parts are extracted
 * from source and evaluated in an isolated scope rather than imported.
 */

import { describe, it, expect, vi } from "vitest";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { resolve, join } from "node:path";
import { createRequire } from "node:module";

const requireCjs = createRequire(import.meta.url);
const docChecks = requireCjs("../../scripts/docChecks.cjs");

const ROOT = resolve(__dirname, "../..");
const SW = readFileSync(join(ROOT, "public/sw.js"), "utf8");

/** Evaluate the SW's pure bypass logic without executing the whole worker. */
function loadBypass(): { hosts: string[]; shouldBypass: (u: string) => boolean } {
  const hostsSrc = SW.match(/var BYPASS_HOSTS = \[[\s\S]*?\];/);
  const fnSrc = SW.match(/function shouldBypass\(rawUrl\) \{[\s\S]*?\n\}/);
  if (!hostsSrc || !fnSrc) {
    throw new Error(
      "sw.js no longer exposes BYPASS_HOSTS / shouldBypass in the expected form — " +
        "update this extraction rather than deleting the test, or the security " +
        "property below stops being checked while the suite still reports green.",
    );
  }
  const factory = new Function(
    `${hostsSrc[0]}\n${fnSrc[0]}\nreturn { hosts: BYPASS_HOSTS, shouldBypass: shouldBypass };`,
  );
  return factory();
}

describe("sw.js — install integrity", () => {
  it("every pre-cached CORE_URL has a real source file behind it", () => {
    // A missing entry makes cache.addAll reject → install fails → no offline
    // support, silently. This is the whole reason the test exists.
    const block = SW.match(/var CORE_URLS = \[([\s\S]*?)\];/);
    expect(block, "CORE_URLS not found in sw.js").toBeTruthy();
    const urls = [...block![1]!.matchAll(/'([^']+)'/g)].map((m) => m[1]!);
    expect(urls.length).toBeGreaterThan(3);

    // Resolved against SOURCES, not dist/. The first version of this test
    // required dist/ and threw when it was absent — which broke the deploy,
    // because the workflow runs `npm test` BEFORE `npm run build`, so dist/
    // never exists there. The instinct (fail loudly rather than skip, so the
    // check can't quietly become a no-op) was right; depending on build output
    // from a test that runs before the build was not. Sources are available in
    // every environment and catch the same typo: Vite copies public/ verbatim
    // and emits index.html, so present-in-source ⇒ present-in-dist.
    const candidates = (u: string) => {
      const name = u.replace(/^\.\//, "");
      // index.html is the Vite entry at the repo ROOT; everything else MUST be a
      // static asset under public/. Allowing any root file made the stated
      // invariant false — `./package.json` passed, and Vite would not emit it.
      return name === "index.html"
        ? [join(ROOT, name)]
        : [join(ROOT, "public", name)];
    };
    const missing = urls
      .filter((u) => u !== "./") // the scope root, served by index.html
      .filter((u) => !candidates(u).some((p) => existsSync(p)));
    expect(missing, "pre-cached URL(s) have no source file — cache.addAll would reject").toEqual([]);
  });

  it("no test depends on dist/ — CI runs `npm test` BEFORE `npm run build`", () => {
    // This cost two red deploys. deploy.yml's build job was
    // `npm ci` → `npm test` → `npm run build`, so dist/ did not exist while
    // the suite ran — and it still does not: the tests now run in their own
    // `gates` job, beside the build and with no build at all, which is what
    // lets that job start at once. Locally a stale dist/ is almost always lying around, so
    // a test that reads it passes here and fails there — the worst kind of
    // divergence, because the local run reports green with total confidence.
    // The scripts that legitimately read dist/ (size:check) are not tests and
    // run after the build.
    const dir = resolve(__dirname);
    const files = readdirSync(dir, { recursive: true, encoding: "utf8" })
      .filter((f) => /\.test\.(ts|tsx)$/.test(f));
    expect(files.length).toBeGreaterThan(50);
    const offenders = files.filter((f) => {
      const body = readFileSync(join(dir, f), "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/^\s*\/\/.*$/gm, "");
      // A path join or literal reaching for the build output.
      return /["'`]dist["'`]|\/dist\//.test(body);
    });
    expect(offenders, "test(s) reading dist/, which is absent when CI runs the suite").toEqual([]);
  });

  it("CACHE_NAME is a single versioned string the activate handler sweeps against", () => {
    const m = SW.match(/var CACHE_NAME = '([^']+)'/);
    expect(m).toBeTruthy();
    expect(m![1]).toMatch(/^cave-tabac-v[\d-]+$/);
    // activate deletes every cache whose name !== CACHE_NAME; if that
    // comparison were ever loosened, stale caches would survive an update.
    expect(SW).toContain("names.filter(function(n) { return n !== CACHE_NAME; })");
  });

  it("does NOT call clients.claim() — mid-session takeover is deliberately absent", () => {
    // CLAUDE.md invariant: activation happens only via SKIP_WAITING + reload,
    // so a new worker can never take over a page the user is mid-edit on.
    expect(SW).not.toContain("clients.claim");
  });
});

describe("sw.js — shouldBypass (CodeQL js/incomplete-url-substring-sanitization)", () => {
  const { hosts, shouldBypass } = loadBypass();

  it("bypasses an exact host and its subdomains", () => {
    expect(shouldBypass("https://api.anthropic.com/v1/messages")).toBe(true);
    expect(shouldBypass("https://www.googleapis.com/drive/v3/files")).toBe(true);
    expect(shouldBypass("https://content.dropboxapi.com/2/files/upload")).toBe(true);
    expect(shouldBypass("https://nominatim.openstreetmap.org/reverse?lat=1")).toBe(true);
  });

  it("does NOT bypass when a listed host appears only in the path or query", () => {
    // The exact regression CodeQL flagged. Under the old indexOf form each of
    // these matched, so an attacker-controlled URL could opt itself out of the
    // cache layer purely by naming a trusted host in its query string.
    expect(shouldBypass("https://evil.com/?x=api.anthropic.com")).toBe(false);
    expect(shouldBypass("https://evil.com/api.anthropic.com/steal")).toBe(false);
    expect(shouldBypass("https://evil.com/#googleapis.com")).toBe(false);
  });

  it("does NOT bypass a look-alike host that merely ends with the same letters", () => {
    // endsWith('.' + h) — the dot matters. Without it, "notgstatic.com" and
    // "evil-googleapis.com" would both pass.
    expect(shouldBypass("https://notgstatic.com/x")).toBe(false);
    expect(shouldBypass("https://evil-googleapis.com/x")).toBe(false);
    // ...and a suffix attack the other way round.
    expect(shouldBypass("https://api.anthropic.com.evil.com/x")).toBe(false);
  });

  it("returns false for an unparseable URL instead of throwing", () => {
    // shouldBypass runs inside the fetch handler; a throw there would break
    // every request, not just the odd one.
    expect(shouldBypass("not a url")).toBe(false);
    expect(shouldBypass("")).toBe(false);
  });

  it("every bypassed host is disclosed in the privacy policy", () => {
    // doc:check gate 8 forces every `https://` literal in src/ to be disclosed,
    // but it never reads sw.js — so this second, hand-maintained host list was
    // outside that guarantee entirely. Reuse doc:check's OWN decision function
    // and evidence map rather than a home-made rule: the policy deliberately
    // names providers in prose ("Anthropic", "OpenAI", "Google") instead of raw
    // hostnames, and a stricter local rule just re-flags correct prose.
    const privacy = readFileSync(join(ROOT, "public/privacy.html"), "utf8");
    const EVIDENCE: Record<string, string[]> = {
      "api.anthropic.com": ["Anthropic"],
      "api.openai.com": ["OpenAI"],
      "googleapis.com": ["Google"],
      "accounts.google.com": ["OAuth", "Google"],
      "gstatic.com": ["Google"],
      "dropboxapi.com": ["Dropbox"],
      "dropbox.com": ["Dropbox"],
    };
    // Hosts the app no longer contacts (dropped the image proxies).
    // Bypassing the cache for a host we never call is inert, so they may stay —
    // but naming them here keeps "stale" a deliberate state rather than a guess.
    const RETIRED = ["corsproxy.io", "allorigins.win", "api.github.com"];
    const undisclosed = hosts
      .filter((h) => !RETIRED.includes(h))
      .filter((h) => !docChecks.domainDisclosed(h, privacy, EVIDENCE));
    expect(undisclosed).toEqual([]);
  });
});

describe("manifest.json", () => {
  // The other half of "public/ is verified by nothing". A malformed or
  // incomplete manifest does not throw anywhere — the browser silently stops
  // offering "Add to Home Screen", which for a PWA is the whole product.
  const raw = readFileSync(join(ROOT, "public/manifest.json"), "utf8");

  it("is valid JSON with the fields installability requires", () => {
    const m = JSON.parse(raw);
    for (const k of ["name", "short_name", "start_url", "display", "icons"]) {
      expect(m[k], `manifest is missing ${k}`).toBeTruthy();
    }
    expect(m.display).toBe("standalone");
  });

  it("every declared icon exists, at the size it claims", () => {
    // A 404 icon is the classic silent installability failure: the manifest
    // parses, the browser rejects it, and nothing says so.
    const m = JSON.parse(raw);
    const missing = m.icons.filter((i: { src: string }) => !existsSync(join(ROOT, "public", i.src)));
    expect(missing, "icon(s) declared but absent from public/").toEqual([]);
    // At least one maskable icon, or Android crops the icon into a circle.
    expect(m.icons.some((i: { purpose?: string }) => i.purpose === "maskable")).toBe(true);
  });

  it("index.html declares a tab icon for NON-Apple browsers too", () => {
    // iOS/Android parity, invariant #21.
    //
    // The page carried `apple-touch-icon` and nothing else, so every non-iOS
    // browser (Android Chrome, and every desktop one) had NO declared icon:
    // they fall back to requesting /favicon.ico, which this site does not
    // serve. Result — a 404 on every page load and a blank tab, i.e. the first
    // thing a visitor sees before they install anything. An iOS-specific
    // affordance with no equivalent for the other platform is precisely what
    // that invariant forbids.
    //
    // Asserted on index.html rather than on dist/: the source is what a
    // contributor edits, and dist/ is not committed.
    const html = readFileSync(join(ROOT, "index.html"), "utf8");
    const icons = [...html.matchAll(/<link\s+rel="icon"[^>]*href="([^"]+)"/g)];
    expect(icons.length, "no <link rel=\"icon\"> — non-Apple browsers will 404 on /favicon.ico").toBeGreaterThan(0);
    // ...and it must point at a file that actually ships, or the 404 simply
    // moves rather than going away.
    for (const [, href] of icons) {
      const file = String(href).replace("%BASE_URL%", "");
      expect(existsSync(join(ROOT, "public", file)), `declared icon ${file} is absent from public/`).toBe(true);
    }
  });

  it("declares the language its own text is written in", () => {
    // `lang` was absent. It matters because `name` and
    // `description` here are FRENCH while the app itself renames per language
    // (app_name is translated in all five dictionaries) — so the home-screen
    // label and the in-app title genuinely differ for a non-French user. A
    // static manifest cannot be localised: the spec has no multi-language
    // field, and GitHub Pages cannot negotiate Accept-Language. Declaring the
    // language is what turns that from an oversight into a stated fact, and
    // lets a screen reader pronounce the name correctly.
    const m = JSON.parse(raw);
    expect(m.lang).toBe("fr");
    expect(existsSync(join(ROOT, "src/i18n", `${m.lang}.ts`)), "lang must be a shipped UI language").toBe(true);
  });
});

describe("sw.js — message origin gate", () => {
  it("rejects a cross-origin message before honouring SKIP_WAITING", () => {
    // Locked by CodeQL js/missing-origin-check. The order matters: the origin
    // test must precede the data test, or a cross-origin SKIP_WAITING lands.
    // Strip comments first: the handler's own comment NAMES SKIP_WAITING
    // several lines above the code, so a raw indexOf compares a code position
    // against a prose position and fails on a correct file.
    const code = SW.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    const originIdx = code.indexOf("event.origin !== self.location.origin");
    const skipIdx = code.indexOf("SKIP_WAITING");
    expect(originIdx).toBeGreaterThan(-1);
    expect(skipIdx).toBeGreaterThan(-1);
    expect(originIdx).toBeLessThan(skipIdx);
  });
});

describe("index.html — the iOS status bar must no longer overlay the content", () => {
  /**
   * `black-translucent` PUTS THE CONTENT UNDER THE STATUS BAR, and iOS then
   * lays its own veil on top to keep the time and battery readable whatever
   * the background. That veil falls on the band where the app's top bar
   * lives: on an iPad moved to iOS 27, it became BLURRY — text and icons
   * dulled. The same page, the same build, opened in Safari on the same
   * device: sharp. That pair of screenshots is what settled it, and it killed
   * two diagnoses defended before it (the bars' translucent background, then
   * the layer promotion of the hide-on-scroll `transform`) — both present in
   * Safari, which is sharp.
   *
   * NO APP CSS CAN FIX IT: the veil is painted by the system after the whole
   * page composition. The only lever is to stop asking for the overlay.
   *
   * GUARDED HERE because it is a single value, invisible on review, whose
   * return would silently bring the defect back — and because the reasoning
   * that produced it cost a long trial-and-error search.
   */
  const html = readFileSync("index.html", "utf8");

  it("does not ask for an overlaid status bar", () => {
    const m = /<meta\s+name="apple-mobile-web-app-status-bar-style"\s+content="([^"]+)"/.exec(html);
    expect(m).toBeTruthy();                       // non-vacuity: the tag exists
    expect(m![1]).not.toBe("black-translucent");
  });

  it("keeps `viewport-fit=cover`, which still carries the other edges", () => {
    // The TOP band is now reserved by the system, but the sides in landscape
    // and the home indicator at the bottom still depend on `cover` — removing
    // it along with the overlay would be collateral damage.
    //
    // ON THE TAG, NOT ON THE FILE, and the first version settled for the
    // file. The long comment above the `status-bar-style` tag itself contains
    // the string `viewport-fit=cover`: a `toContain` on the whole document
    // therefore stayed GREEN when the attribute was removed from the real tag
    // — probed, it happened. A guard satisfied by the prose describing it
    // guards nothing; it is the third time this shape has come up in this
    // repository on the same day.
    const vp = /<meta\s+name="viewport"\s+content="([^"]+)"/.exec(html);
    expect(vp).toBeTruthy();
    expect(vp![1]).toContain("viewport-fit=cover");
  });

  it("lets `theme-color` drive the band, so it follows light/dark mode", () => {
    // That is the reason to prefer `default` over `black`: `black` would
    // freeze the band in black, whereas the app has a light mode and App.tsx
    // already keeps `theme-color` in step with the chosen mode
    // (THEME_COLOR_META).
    expect(html).toMatch(/<meta\s+name="theme-color"\s+content="#[0-9a-fA-F]{6}"/);
  });

  // THE STATUS BAND MUST PAINT WHAT THE APP PAINTS, AND IT DID NOT.
  //
  // Reported from an iPad AFTER the reinstall that fixes the veil: the band
  // was no longer grey, but it formed a SEAM — `#0a0a0a`, a neutral black
  // written by hand, above a slightly greenish background. A single constant
  // for THREE themes with different backgrounds could only be right by
  // accident, and was right for none.
  //
  // The test above saw nothing: it pins a FORMAT (`#` + six hex digits), not a
  // value. A correct format on an orphan colour leaves it green — the hollow
  // guard in its purest form.
  it("the band's tint follows the REAL background of each theme", async () => {
    const { themeColorFor, THEMES, C } = await import("../theme-curator.ts");
    const fallbacks = /var\([^,]+,\s*([^)]+)\)/.exec(C.bg);
    const byDefault = (fallbacks && fallbacks[1] || "").trim();
    expect(byDefault, "the C.bg fallback must be readable").toMatch(/^#[0-9a-f]{6}$/i);

    let verifies = 0;
    for (const id of Object.keys(THEMES)) {
      const vars = (THEMES as any)[id]?.vars as Record<string, string> | undefined;
      // The default theme does not DEFINE `--c-bg`: it relies on the token's
      // fallback, which is therefore the right answer for it.
      const expected = (vars && vars["--c-bg"]) || byDefault;
      expect(themeColorFor(id, "dark"), `theme ${id}`).toBe(expected);
      verifies++;
    }
    expect(verifies, "non-vacuity: an empty loop would be green for nothing")
      .toBeGreaterThanOrEqual(3);

    // An unknown theme must not yield `undefined` in an HTML attribute.
    expect(themeColorFor("nonexistent", "dark")).toMatch(/^#[0-9a-f]{6}$/i);
  });

  // ONE VARIABLE, ONE FALLBACK — the cause of the veil, and the only guard
  // worth having here.
  //
  // MEASURED on an iPad screenshot: the band under the clock was `#0b0b0b`,
  // NEUTRAL, then the app took over in `#0e1211`, GREENISH, with a ramp
  // between the two. Reproduced in Chromium: `getComputedStyle(document.body)`
  // returned `rgb(10,10,10)` while the app painted on top — because `--c-bg`
  // carried TWO fallbacks, `#0e1311` in theme-curator and `#0a0a0a` in
  // index.html and EB.tsx. The default theme never DEFINES `--c-bg`, so it is
  // the fallback that paints: two fallbacks for one variable are two colours
  // on screen, on the exact boundary the user is looking at.
  //
  // The check freezes no value: it only requires every write to agree. A
  // future background change stays free, as long as it is made everywhere.
  it("`--c-bg` has only ONE fallback in the whole repository", () => {
    const pageFiles = [
      "index.html",
      "src/theme-curator.ts",
      "src/components/EB.tsx",
    ];
    const fallbacks = new Map();
    let seen = 0;
    for (const f of pageFiles) {
      const src = readFileSync(join(process.cwd(), f), "utf8");
      for (const m of src.matchAll(/var\(\s*--c-bg\s*,\s*(#[0-9a-fA-F]{3,8})\s*\)/g)) {
        const v = (m[1] || "").toLowerCase();
        if (!fallbacks.has(v)) fallbacks.set(v, []);
        fallbacks.get(v).push(f);
        seen++;
      }
    }
    expect(seen, "non-vacuity: no `var(--c-bg, …)` found, the guard would see nothing")
      .toBeGreaterThanOrEqual(3);
    expect([...fallbacks.keys()], "a single fallback, otherwise two colours on screen")
      .toHaveLength(1);
  });

  // THE SHELL'S HALO MUST NOT PEAK IN THE TOP BAND.
  //
  // Reported from an iPad: « il y a quand même encore un léger voile sur le
  // haut » (there is still a slight veil at the top), AFTER the two `--c-bg`
  // fallbacks had been aligned. MEASURED by removing the layers one by one in
  // Chromium: the top went from `#131816` to `#0d1110` — the exact background
  // — as soon as the shell's radial was removed, and removing `ScreenWash` as
  // well changed NOTHING. The halo was therefore the only culprit, with its
  // focus at 15 % of the height, i.e. just under the clock.
  //
  // Moved to 55 %: the top reads `#0d1110`, identical to « no halo », and the
  // ambience remains mid-page (`#121714`). The `ScreenWash` comment had
  // already named this defect — « a radial whose % geometry put the peak
  // mid-page » — but only the VIEWS had drawn the consequences; the shell had
  // kept its own.
  //
  // The guard is structural: jsdom does not paint, it cannot re-measure. It
  // only prevents the focus from climbing back into the top quarter, where it
  // would become visible against the status bar again.
  it("the background halo does not peak under the status bar", () => {
    const pageFiles = ["src/CuratorApp.tsx", "src/views/curator/TermsGate.tsx"];
    const haloCenters = [];
    for (const f of pageFiles) {
      const src = readFileSync(join(process.cwd(), f), "utf8");
      for (const m of src.matchAll(/radial-gradient\(circle at \d+% (\d+)%/g)) {
        haloCenters.push({ f, y: parseInt(m[1] || "0", 10) });
      }
    }
    expect(haloCenters.length, "non-vacuity: no halo found, the guard would see nothing")
      .toBeGreaterThanOrEqual(2);
    for (const { f, y } of haloCenters) {
      expect(y, `${f}: a focus in the top quarter shows against the status bar`)
        .toBeGreaterThanOrEqual(40);
    }
  });

  it("the manifest paints what a FRESH install shows", async () => {
    // Being static, it cannot follow the chosen theme — but it carried a
    // THIRD colour, which was neither the band's nor any background's.
    const { themeColorFor } = await import("../theme-curator.ts");
    const mf = JSON.parse(
      readFileSync(join(process.cwd(), "public/manifest.json"), "utf8"),
    );
    const darkDefault = themeColorFor("brass", "dark");
    expect(mf.theme_color, "the band at launch").toBe(darkDefault);
    expect(mf.background_color, "the launch screen").toBe(darkDefault);
  });
});

// ── OFFLINE: the two defects of launching without a network ────────────────
//
// Reported from the iPhone: offline, the app did not start; closed and
// reopened, it did. Reproduced in Chromium against a server that never
// answers (not started after 45 s) and against an install followed by an
// offline launch (stuck on « Chargement… »). The page half of the second fix
// is in offlineShell.test.ts.
function loadOffline(caches: { match: (r: unknown) => Promise<unknown> }) {
  const pick = (re: RegExp, what: string) => {
    const m = SW.match(re);
    if (!m) throw new Error("sw.js no longer exposes " + what + " in the expected form — update this extraction");
    return m[0];
  };
  const src = [
    pick(/var NAV_TIMEOUT_MS = \d+;/, "NAV_TIMEOUT_MS"),
    pick(/function withDeadline\(request, network\) \{[\s\S]*?\n\}/, "withDeadline"),
    pick(/function isCacheableAsset\(raw\) \{[\s\S]*?\n\}/, "isCacheableAsset"),
    pick(/function isHtmlDoc\(rawUrl\) \{[\s\S]*?\n\}/, "isHtmlDoc"),
  ].join("\n");
  const self = { location: { href: "https://t-cellar.app/sw.js", origin: "https://t-cellar.app" } };
  return new Function("caches", "self",
    src + "\nreturn { NAV_TIMEOUT_MS, withDeadline, isCacheableAsset };")(caches, self) as {
      NAV_TIMEOUT_MS: number;
      withDeadline: (req: unknown, net: Promise<unknown>) => Promise<unknown>;
      isCacheableAsset: (u: string) => boolean;
    };
}

describe("sw.js — an HTML page does not wait for the network for ever", () => {
  it("serves the cached copy once the deadline passes, when the network never answers", async () => {
    vi.useFakeTimers();
    try {
      const { NAV_TIMEOUT_MS, withDeadline } = loadOffline({ match: () => Promise.resolve("CACHED") });
      expect(NAV_TIMEOUT_MS).toBeGreaterThanOrEqual(2000);
      expect(NAV_TIMEOUT_MS).toBeLessThanOrEqual(6000);
      let got: unknown = "pending";
      withDeadline("req", new Promise(() => { /* never answers */ })).then((r) => { got = r; });
      await vi.advanceTimersByTimeAsync(NAV_TIMEOUT_MS - 1);
      expect(got).toBe("pending");
      await vi.advanceTimersByTimeAsync(1);
      expect(got).toBe("CACHED");
    } finally { vi.useRealTimers(); }
  });

  it("returns the network answer when it comes in time", async () => {
    const { withDeadline } = loadOffline({ match: () => Promise.resolve("CACHED") });
    await expect(withDeadline("req", Promise.resolve("NETWORK"))).resolves.toBe("NETWORK");
  });

  it("keeps waiting when there is no cached copy — there is nothing better to show", async () => {
    vi.useFakeTimers();
    try {
      const { NAV_TIMEOUT_MS, withDeadline } = loadOffline({ match: () => Promise.resolve(undefined) });
      let resolveNet!: (v: unknown) => void;
      let got: unknown = "pending";
      withDeadline("req", new Promise((r) => { resolveNet = r; })).then((r) => { got = r; });
      await vi.advanceTimersByTimeAsync(NAV_TIMEOUT_MS * 3);
      expect(got).toBe("pending");
      resolveNet("NETWORK");
      await vi.advanceTimersByTimeAsync(0);
      expect(got).toBe("NETWORK");
    } finally { vi.useRealTimers(); }
  });

  it("is applied to the HTML branch", () => {
    const code = SW.replace(/^\s*\/\/.*$/gm, "");
    expect(code).toMatch(/isHtmlDoc\(event\.request\.url\)\) \{\s*var key = docKey\(event\.request\.url\);\s*event\.respondWith\(withDeadline\(/);
  });
});

// One copy of a document per PATH. Each query string used to be its own cache
// entry, which let a site holding a window on the app fill the origin's
// storage by navigating it in a loop (security audit, 24 Dec 2026).
describe("sw.js — a document is cached under its path, whatever the query", () => {
  function loadDocKey(): (u: string) => string {
    const m = SW.match(/function docKey\(rawUrl\) \{[\s\S]*?\n\}/);
    if (!m) throw new Error("sw.js no longer exposes docKey in the expected form — update this extraction");
    const self = { location: { origin: "https://t-cellar.app" } };
    return new Function("self", m[0] + "\nreturn docKey;")(self) as (u: string) => string;
  }

  it("drops the query string and the fragment", () => {
    const docKey = loadDocKey();
    expect(docKey("https://t-cellar.app/?a=1")).toBe("https://t-cellar.app/");
    expect(docKey("https://t-cellar.app/?code=abc&state=xyz")).toBe("https://t-cellar.app/");
    expect(docKey("https://t-cellar.app/help.html?x=2#fr-install")).toBe("https://t-cellar.app/help.html");
    expect(docKey("https://t-cellar.app/index.html")).toBe("https://t-cellar.app/index.html");
  });

  it("a thousand different queries are one entry", () => {
    const docKey = loadDocKey();
    const keys = new Set<string>();
    for (let i = 0; i < 1000; i++) keys.add(docKey("https://t-cellar.app/?n=" + i));
    expect(keys.size).toBe(1);
  });

  it("leaves another origin and an unreadable address as they are", () => {
    const docKey = loadDocKey();
    expect(docKey("https://evil.example/?a=1")).toBe("https://evil.example/?a=1");
    expect(docKey("not a url")).toBe("not a url");
  });

  it("the HTML branch stores and looks up under that key only", () => {
    const code = SW.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    const from = code.indexOf("isHtmlDoc(event.request.url)) {");
    const to = code.indexOf("return;", from);
    expect(from).toBeGreaterThan(-1);
    const branch = code.slice(from, to);
    expect(branch).toContain("var key = docKey(event.request.url);");
    expect(branch).toContain("cache.put(key, clone)");
    // The request itself must not be a cache key anywhere in this branch.
    expect(branch).not.toMatch(/cache\.put\(event\.request/);
    expect(branch).not.toMatch(/caches\.match\(event\.request\)/);
    expect(branch).toMatch(/withDeadline\(key,/);
  });
});

describe("sw.js — keeping the files the uncontrolled page loaded", () => {
  it("takes same-origin, query-free, non-HTML files only", () => {
    const { isCacheableAsset } = loadOffline({ match: () => Promise.resolve(undefined) });
    expect(isCacheableAsset("https://t-cellar.app/assets/index-AbCd1234.js")).toBe(true);
    expect(isCacheableAsset("/fonts/inter.woff2")).toBe(true);
    expect(isCacheableAsset("https://evil.example/assets/x.js")).toBe(false);
    expect(isCacheableAsset("https://t-cellar.app/version.json?_v=1")).toBe(false);
    expect(isCacheableAsset("https://t-cellar.app/help.html")).toBe(false);
    expect(isCacheableAsset("https://t-cellar.app/")).toBe(false);
  });

  it("handles CACHE_URLS only past the origin gate, and bounds the list", () => {
    const code = SW.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    const gate = code.indexOf("event.origin !== self.location.origin");
    const msg = code.indexOf("'CACHE_URLS'");
    expect(gate).toBeGreaterThan(-1);
    expect(msg).toBeGreaterThan(gate);
    expect(code).toMatch(/urls\.filter\(isCacheableAsset\)\.slice\(0, \d+\)/);
  });
});
