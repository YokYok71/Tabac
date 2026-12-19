// THE BANNERS AND TOASTS HAD NEVER BEEN SEEN BY ANY CHECKER.
//
// `i18n:layout` and `theme:contrast` share a list of SCREENS, and none of the
// five top banners nor of the four bottom toasts is on it: they are driven by
// React state that a storage seed cannot reach. A build had just added the
// longest sentence in the app to one of them, so the question deserved to be
// asked.
//
// MEASURED BEFORE BUILDING ANYTHING, and the measurement turns the question
// around: the FIVE top banners carry no `nowrap`, no ellipsis, no
// `overflow: hidden`. They are full-width bars in normal flow — they WRAP, so
// they structurally cannot truncate, however long the translation. None of
// the four failure modes of `i18n:layout` applies to them.
//
// Hence this file rather than three more screens in the harness: what makes
// these surfaces safe is a DECLARED PROPERTY, not a render. A jsdom test holds
// it on every commit, whereas an optional check that needs a browser can go
// months without running — which is exactly what happened to `prune`. And it
// covers all five at once, including those no seed could make appear.
//
// THE OTHER HALF MATTERS JUST AS MUCH: three of the four bottom toasts
// truncate DELIBERATELY, and each is BOUNDED. Pinning them here is what stops
// a future sweep from "fixing" a decision — the trap this repo records as
// "an over-strict guard gets correct code rewritten".

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const SRC = "src/views/curator/Overlays.tsx";

/** A component's body, comments blanked (length preserved). */
function bodyOf(name: string): string {
  const raw = readFileSync(SRC, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, (m) => " ".repeat(m.length))
    .replace(/(^|[^:])\/\/[^\n]*/g, (m, p1) => p1 + " ".repeat(m.length - p1.length));
  const i = raw.indexOf("function " + name);
  expect(i, name + " cannot be found — has it been renamed?").toBeGreaterThan(-1);
  const j = raw.indexOf("\nfunction ", i + 10);
  const k = raw.indexOf("\nexport function ", i + 10);
  const ends = [j, k].filter((x) => x > 0);
  return raw.slice(i, ends.length ? Math.min(...ends) : raw.length);
}

// The five occupants of the same `top: 0` rectangle — see `bannerStack.ts`.
const TOP_BANNERS = [
  "CuratorSaveErrorBanner",
  "CuratorSaveWarnBanner",
  "CuratorPhotoErrorBanner",
  "CuratorCloudNewerBanner",
  "CuratorExportReminderBanner",
];

describe("a top banner wraps, so it cannot truncate", () => {
  it("none of the five declares nowrap, ellipsis or hidden overflow", () => {
    for (const name of TOP_BANNERS) {
      const b = bodyOf(name);
      expect(b, name + " has acquired a nowrap: its sentence can now be cut")
        .not.toMatch(/whiteSpace:\s*["']nowrap["']/);
      expect(b, name + " has acquired an ellipsis").not.toMatch(/textOverflow/);
      expect(b, name + " has acquired a hidden overflow: the text can be clipped")
        .not.toMatch(/overflow(X)?:\s*["'](hidden|clip)["']/);
    }
  });

  it("the case cannot pass vacuously — the five are indeed found and non-empty", () => {
    // Without this, a rename would empty the loop and the file would stay
    // green while checking nothing.
    expect(TOP_BANNERS.length).toBe(5);
    for (const name of TOP_BANNERS) {
      expect(bodyOf(name).length, name + " has an empty body").toBeGreaterThan(200);
    }
  });

  it("the five are exactly those `bannerStack` orders", () => {
    // A sixth banner added to TOP_BANNER_ORDER without being added here would
    // amount to not covering it — the half that rots.
    const stack = readFileSync("src/utils/bannerStack.ts", "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/[^\n]*/g, "$1 ");
    const m = stack.match(/TOP_BANNER_ORDER[^=]*=\s*\[([^\]]*)\]/);
    expect(m, "TOP_BANNER_ORDER cannot be found").toBeTruthy();
    const ids = (m![1]!.match(/"([a-zA-Z]+)"/g) || []).map((x) => x.replace(/"/g, ""));
    expect(ids.length, "the banner order was not read").toBe(5);
    // The decider's identifiers ("saveWarn") and the component names
    // ("CuratorSaveWarnBanner") are two vocabularies: we compare the COUNT,
    // which is what must stay in step.
    expect(TOP_BANNERS.length,
      "a banner was added to TOP_BANNER_ORDER without being covered here")
      .toBe(ids.length);
  });
});

describe("a bottom toast that truncates is BOUNDED, and that is a decision", () => {
  it("the undo label is a SUBJECT: deliberate ellipsis, bounded width", () => {
    // This ellipsis is deliberate and documented: the name of a deleted item
    // can be any length, so the slot is `maxWidth: 240` + nowrap. A build put
    // a whole SENTENCE in it and the user read « 29 fiche(s) mises à jour
    // depui… »; it is the label that was fixed, not the slot. Pinning it here
    // stops a sweep from "repairing" the slot and reopening the real defect.
    const b = bodyOf("CuratorUndoToast");
    expect(b, "the label's ellipsis has disappeared").toMatch(/textOverflow/);
    expect(b, "the slot is no longer bounded — a long name would push the toast off screen")
      .toMatch(/maxWidth:\s*240/);
  });

  it("the « à jour » toast carries only a version identifier", () => {
    // `nowrap` without `maxWidth` would be a risk if the content were a
    // translated sentence. It is not: « Build NN », bounded by construction.
    const b = bodyOf("CuratorJustUpdatedToast");
    expect(b).toMatch(/whiteSpace:\s*["']nowrap["']/);
    expect(b, "the « à jour » toast now contains something other than a build number — " +
      "with nowrap and no maxWidth, a translated sentence would overflow")
      .not.toMatch(/\bt\(["'][a-z_]+["']\)/);
  });

  it("the import summary wraps and stays on screen", () => {
    const b = bodyOf("CuratorImportRecapToast");
    expect(b, "the summary no longer preserves its line breaks")
      .toMatch(/whiteSpace:\s*["']pre-line["']/);
    expect(b, "the summary is no longer bounded to the screen width")
      .toMatch(/maxWidth:\s*["']calc\(100vw/);
    expect(b, "the summary has acquired a nowrap")
      .not.toMatch(/whiteSpace:\s*["']nowrap["']/);
  });

  it("the detected-language toast wraps like the top banners", () => {
    const b = bodyOf("CuratorLangDetectedToast");
    expect(b).not.toMatch(/whiteSpace:\s*["']nowrap["']/);
    expect(b).not.toMatch(/textOverflow/);
  });
});
