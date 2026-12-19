/**
 * THE BLURRED BAND AT THE TOP — why the header moves down, and only on iOS.
 *
 * WHAT WAS MEASURED, because it is the figure this guard protects. Two
 * screenshots of the same iPad (launch / back navigation), 1640 × 2360 px:
 * 177 rows differ, ALL within `y = 0..136`, the rest identical to the pixel —
 * dock included. On the left border of an icon button, 44 px tall, the edge
 * contrast reads top to bottom `0, 5, 9, 52, 56, 28, 28` against
 * `26, 28, 28, 144, 113, 28, 28` at launch: the TOP of the button is erased,
 * the BOTTOM of the SAME button is intact. A blur that varies WITHIN an
 * element is not produced by that element — it is a veil anchored to the top
 * edge of the screen.
 *
 * WHAT MUST GET OUT OF IT, AND WHAT WAS CORRECTED AFTERWARDS: the GLYPHS, not
 * the button's box. The first figure shipped (40) required the whole border
 * to escape the veil — a hairline whose gradient peak is 28 out of 765 — and
 * the user replied « ça fonctionne mais c'est bien trop bas » (it works but
 * it is far too low). The ink sits 14 CSS px BELOW the top of its touch
 * target, through centring in the 44 px row: those 14 px count towards the
 * clearance.
 *
 * WHAT IT DOES NOT GUARD, and it must be said: no test can reproduce the
 * effect, which iOS paints after the page's whole composition. The guard
 * holds the DECISION (the value, and the fact that it is gated), not its
 * visual result. That can only be checked on the device.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";

const SRC = "src/theme-curator.ts";

/** THE ONLY VALID MEASUREMENT of the veil: depth, below the top of the web
 *  view, in CSS px — and it comes from the ONLY pair of screenshots in which
 *  the veil is DEMONSTRABLY active, the build 25/26 pair on iPad.
 *
 *  26 px deep → 36 % sharpness, 32 px → 50 %, 38 px → 100 %. We take the
 *  worst case: 38.
 *
 *  THREE « TIGHTENINGS » OF THIS BOUND WERE REVERTED, and the reason must be
 *  known so as not to redo them. Later screenshots (iPhone 28 then 18, iPad
 *  28) showed the border perfectly sharp and I concluded the veil was
 *  shorter. Yet the build 29 iPad screenshot puts the top of the border 28 px
 *  deep and finds it at 100 %, where the measurement above predicts ~40 %
 *  there: the two do not describe the same band. The explanation lies in the
 *  veil itself — **it only appears after a navigation**, so a screenshot
 *  taken on a freshly opened app contains nothing to measure. A probe that
 *  does not apply proves nothing, green or red.
 *
 *  CONFIRMED SINCE, BY A SECOND VALID PROBE. Build 30 screenshot (clearance
 *  14): the wordmark's ink rises as a RAMP — `94, 140, 136, 160, 172, 174` —
 *  instead of build 29's plateau `170, 175, 173, 175, 174, 175`. So the veil
 *  was active. Depths: 28 → 54 %, 32 → 78 %, 36 → 99 %, 38 → 100 %. Same
 *  value as the 25/26 pair, and 54 % at 28 px where the invalid screenshot
 *  gave 100 %.
 *
 *  38 is therefore no longer a worst case but THE depth, and 24 the EXACT
 *  minimum clearance — one pixel less puts the ink back into the veil. */
const VOILE_PX = 38;

/** THE UPPER BOUND OF THE VEIL ON A PHONE, and it is lower than on a tablet —
 *  but it is established MORE WEAKLY, which must be said since that nuance is
 *  what produced the previous mistake.
 *
 *  Build 31 iPhone screenshot (clearance 24, web view at 60.7 pt): the
 *  buttons' border therefore starts 24 pt deep, and its profile is
 *  `50, 49, 48, 48, 47, 50, 49, 51, 52, 52, 52, 52` — FLAT from the first row,
 *  at the value of its bottom. At the same build and the same spot, the iPad
 *  rises from 33 to 46: a 39 % ramp. So the phone's veil ends before 24 pt.
 *
 *  THE DIFFERENCE IN STRENGTH: on the iPad side, the ramp is its own proof
 *  that the veil was active. On the iPhone side there is nothing to see, and
 *  the probe's applicability rests on the user's statement (« oui j'ai quitté
 *  l'accueil » — yes, I left the home screen). That is what makes 24 an UPPER
 *  BOUND and not a measurement: the real depth may be much smaller. */
const VOILE_PHONE_PX = 24;

/** How far the INK sits below the top of its touch target — centring in the
 *  44 px row. MEASURED on the build 26 screenshot: the button occupies
 *  `y = 144..228` screen px, the ink `y = 172..200`, i.e. 28 screen px. */
const ENCRE_SOUS_LE_BOUTON_PX = 14;

describe("the header floor clears the iOS blur band", () => {
  it("no GLYPH enters the veil, on EVERY device class", async () => {
    const m = await import("../theme-curator.ts");
    // TWO CLASSES, AND THE SECOND WAS REMOVED THEN PUT BACK. The rule is the
    // same on both sides (`clearance + ink ≥ veil`), only the bound changes.
    // The first version of the « téléphone » (phone) row rested on screenshots
    // with no active veil and was deleted; this one rests on a screenshot
    // whose prior navigation the user vouches for — weaker than the iPad's
    // self-demonstrating ramp, and stated as such above.
    const classes: Array<[string, number, number]> = [
      ["tablet", m.HEADER_BAND_CLEARANCE_PX, VOILE_PX],
      ["phone", m.HEADER_BAND_CLEARANCE_PHONE_PX, VOILE_PHONE_PX],
    ];
    let vus = 0;
    for (const [nom, degagement, voile] of classes) {
      expect(typeof degagement, `${nom}: the clearance is no longer a number`).toBe("number");
      // The criterion is about the ink, NOT the button's box: requiring the
      // whole border to leave the veil cost 12 px of height for a hairline at
      // contrast 28/765, and that is what the user sent back as « bien trop
      // bas » (far too low).
      expect(
        degagement + ENCRE_SOUS_LE_BOUTON_PX,
        `${nom}: the ink would fall back into the veil, which reaches down to ${voile} CSS px in the web view`,
      ).toBeGreaterThanOrEqual(voile);
      // The other edge, won through user feedback: every pixel beyond the veil
      // is height taken for nothing.
      expect(
        degagement,
        `${nom}: beyond ${voile} px the clearance protects nothing more, it only lowers the header`,
      ).toBeLessThanOrEqual(voile);
      vus++;
    }
    expect(vus, "no class examined — the guard is empty").toBe(2);
  });

  it("the phone does not pay for the tablet's geometry", async () => {
    // If the two values meet, either the 14 pt the iPhone screenshot gave back
    // have been lost again, or the iPad has been given a bound that is not its
    // own. Both deserve to go red.
    const m = await import("../theme-curator.ts");
    expect(m.HEADER_BAND_CLEARANCE_PHONE_PX, "the two classes have merged again")
      .toBeLessThan(m.HEADER_BAND_CLEARANCE_PX);
  });

  it("the floor is GATED, and read from the source", () => {
    // A guard on the value alone would stay green if someone flattened the
    // ternary into a constant — and that is precisely the costly regression:
    // Android, the browser and the desktop would pay 34 px of height for an
    // effect they do not have.
    const src = readFileSync(SRC, "utf8");
    // Up to the semicolon, NOT up to the line break: the expression has become
    // a ternary over two axes and spans three lines. A guard that stops at the
    // first `\n` would stop seeing half of what it checks — without saying
    // anything, which is the costliest shape.
    const ligne = (src.match(/export var HEADER_TOP_FLOOR\s*=\s*([^;]+);/) || [])[1];
    expect(ligne, "HEADER_TOP_FLOOR not found — the guard no longer applies").toBeTruthy();
    expect(String(ligne), "the floor is no longer conditioned on iOS standalone")
      .toContain("IS_IOS_STANDALONE");
    expect(String(ligne), "the floor no longer uses the measured clearance constant")
      .toContain("HEADER_BAND_CLEARANCE_PX");
    expect(String(ligne), "the floor no longer tells the phone from the tablet")
      .toContain("IS_IPHONE");
  });

  it("outside iOS standalone, the floor stays compact", async () => {
    // jsdom has no `navigator.standalone`: this is the « everything else » regime.
    const { HEADER_TOP_FLOOR } = await import("../theme-curator.ts");
    expect(HEADER_TOP_FLOOR, "the non-iOS world pays for a margin it has no reason to pay for")
      .toBe("6px");
  });
});

describe("in iOS standalone, the floor takes the clearance", () => {
  // `navigator.standalone` is read ONCE when the platform module is imported:
  // so it must be set BEFORE, and the modules reloaded.
  let pose = false;

  beforeEach(() => {
    vi.resetModules();
    Object.defineProperty(window.navigator, "standalone", { value: true, configurable: true });
    pose = true;
  });

  afterEach(() => {
    vi.resetModules();
    Reflect.deleteProperty(window.navigator as unknown as Record<string, unknown>, "standalone");
  });

  it("the floor equals the clearance, in pixels", async () => {
    expect(pose, "the flag was not set — the case would prove nothing").toBe(true);
    const { IS_IOS_STANDALONE } = await import("../utils/platform.ts");
    // Non-vacuity: without this check, an ignored `standalone` would make the
    // case pass for the WRONG reason (the default regime).
    expect(IS_IOS_STANDALONE, "the platform flag did not see `navigator.standalone`").toBe(true);

    const { HEADER_TOP_FLOOR, HEADER_BAND_CLEARANCE_PX } = await import("../theme-curator.ts");
    expect(HEADER_TOP_FLOOR).toBe(`${HEADER_BAND_CLEARANCE_PX}px`);
    expect(HEADER_TOP_FLOOR).not.toBe("6px");
  });

  it("the three headers receive the gated value through the SAME constant", async () => {
    // They all go through `headerTop()` — inventoried by docChecks — so it is
    // enough that the produced expression carries the value.
    const { headerTop, HEADER_TOP_FLOOR } = await import("../theme-curator.ts");
    expect(headerTop(), "the expression no longer carries the floor").toContain(HEADER_TOP_FLOOR);
  });

  /**
   * THE INSET DOUBLE-COUNTS THE STATUS BAND, AND THAT IS WHAT THIS GUARD HOLDS.
   *
   * Since build 16, `apple-mobile-web-app-status-bar-style: default` makes iOS
   * RESERVE the band — and `env(safe-area-inset-top)` keeps measuring it from
   * the top of the screen. MEASURED on the user's iPhone (build 27
   * screenshot, 1184 × 2576 at 3×): system glyphs down to 39 pt, icon button
   * at 101 pt, ink at 115 pt — against ~74 pt on the iPad, whose inset is ~0.
   * The gap, 47 pt, is exactly `59 − 12`: a margin added for space already
   * received.
   *
   * So the guard requires that in standalone mode NO `env()` remain in the
   * value — it is the only thing that distinguishes « the floor governs »
   * from « the floor is a minimum ».
   */
  it("in standalone, the header does NOT add the already-reserved inset", async () => {
    const src = readFileSync(SRC, "utf8");
    const corps = (src.match(/export function headerTop\(\)[^}]*\}/) || [])[0];
    expect(corps, "headerTop not found — the guard no longer applies").toBeTruthy();
    expect(String(corps), "headerTop no longer distinguishes iOS standalone")
      .toContain("IS_IOS_STANDALONE");
    expect(String(corps), "the standalone branch must return the BARE floor, without safeTop")
      .toMatch(/\?\s*HEADER_TOP_FLOOR\s*:/);
  });
});
