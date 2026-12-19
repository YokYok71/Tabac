// EVERY SURFACE THAT APPEARS ON ITS OWN MUST ANNOUNCE ITSELF — and four of the
// nine did not.
//
// Nine components of `Overlays.tsx` show up without the user having opened
// them: the five banners of `TOP_BANNER_ORDER` and the four toasts of
// `BOTTOM_TOAST_ORDER`. For someone looking at the screen, appearing IS
// ENOUGH. For a screen reader, a node inserted without a live region does not
// exist.
//
// MEASURED before the fix: `saveError`, `saveWarn` and `photoErr` carried
// `role="alert"`, `exportReminder` `role="status"` — and `cloudNewer`, alone of
// the five, NOTHING. At the bottom, only `importRecap` had one: not the undo,
// not the update toast, not the language detection.
//
// THE COSTLIEST IS THE UNDO. This app deletes without ever asking for
// confirmation — a deliberate choice, backed by the 8 s toast and the 30-day
// trash. Silent, that toast leaves a screen reader with NO signal that
// something just disappeared, nor that the way back exists and that it
// expires.
//
// WHY A RULE OVER THE WHOLE SET RATHER THAN FOUR ATTRIBUTES. It is exactly
// the shape that `bannerStack.ts` and `bottomToast.ts` have already closed
// twice: a decision applied to some siblings and not to others, with nothing
// looking at the group. The two ORDER lists exist, so the set is nameable; a
// tenth added tomorrow goes red here instead of shipping silent.
//
// WHAT THE RULE DOES NOT JUDGE: the register. `alert` is assertive and
// interrupts, `status` waits for a pause — the right choice depends on what
// the surface says, not on its position in a list. The three failures keep
// `alert`, the six informational ones `status`. The rule requires a live
// region, never which one.

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { TOP_BANNER_ORDER } from "../../utils/bannerStack.ts";
import { BOTTOM_TOAST_ORDER } from "../../utils/bottomToast.ts";

const SRC = "src/views/curator/Overlays.tsx";

/**
 * id from the order list → component that renders it.
 *
 * Null prototype: `tabac-local/no-dynamic-index-plain-map` turned the first
 * version red, and it is right to ask for the remedy rather than an
 * exception — the key does come from a closed union here, but the rule cannot
 * see that, and an `Object.create(null)` costs one line versus an exemption
 * that would teach people to silence the rule.
 */
const COMPONENT: Record<string, string> = Object.assign(Object.create(null), {
  saveError: "CuratorSaveErrorBanner",
  saveWarn: "CuratorSaveWarnBanner",
  photoErr: "CuratorPhotoErrorBanner",
  cloudNewer: "CuratorCloudNewerBanner",
  exportReminder: "CuratorExportReminderBanner",
  undo: "CuratorUndoToast",
  importRecap: "CuratorImportRecapToast",
  justUpdated: "CuratorJustUpdatedToast",
  langDetected: "CuratorLangDetectedToast",
});

/**
 * A component's body, with comments BLANKED.
 *
 * Blanking is not a stylistic precaution: this file's comments QUOTE
 * `role="status"` and `role="alert"` to explain the choice, so a naive search
 * finds the prose and declares the surface covered. It is the trap this repo
 * has already hit four times. Length is preserved so that offsets stay
 * readable.
 */
function body(src: string, name: string): string {
  const blanked = src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => " ".repeat(m.length))
    .replace(/(^|[^:])\/\/[^\n]*/g, (m, p1) => p1 + " ".repeat(m.length - p1.length));
  const start = blanked.indexOf("export function " + name);
  expect(start, name + " not found in " + SRC).toBeGreaterThan(-1);
  const next = blanked.indexOf("\nexport function ", start + 1);
  return blanked.slice(start, next > 0 ? next : blanked.length);
}

describe("every banner and every toast announces itself", () => {
  const src = readFileSync(SRC, "utf8");
  const ids = [...TOP_BANNER_ORDER, ...BOTTOM_TOAST_ORDER];

  it("both order lists are covered, and the reverse too", () => {
    // Without this the table could silently lose an entry and the sweep
    // below would shrink without a word — vacuity, again.
    for (const id of ids) {
      expect(COMPONENT[id], "no component declared for « " + id + " »").toBeTruthy();
    }
    expect(Object.keys(COMPONENT).sort()).toEqual([...ids].sort());
    expect(ids.length).toBe(9);
  });

  for (const id of ids) {
    it(`« ${id} » carries a live region`, () => {
      const b = body(src, COMPONENT[id]!);
      // THE RULE IS ABOUT THE PROPERTY, NOT ABOUT A HOUSE CONVENTION.
      // `role="alert"` and `role="status"` each declare a live region on
      // their own — the specification implicitly gives them `assertive` and
      // `polite` — so ALSO requiring a written `aria-live` would be requiring
      // a redundant attribute. My first version did so and went red on
      // `exportReminder`, which was correct: it is the over-strict guard that
      // gets correct code rewritten to please it, and this repo has already
      // paid for that elsewhere. Five of the six `status` carry the explicit
      // attribute, inherited from `importRecap`; it is harmless and not the rule.
      expect(b, COMPONENT[id] + " has no live region")
        .toMatch(/role="(alert|status)"|aria-live="(polite|assertive)"/);
    });
  }

  it("a failure speaks assertively, information politely", () => {
    // The REGISTER is not judged by the rule above, but it is not arbitrary
    // either: the three surfaces that report a failure interrupt, the six
    // others wait.
    for (const id of ["saveError", "saveWarn", "photoErr"]) {
      expect(body(src, COMPONENT[id]!), id).toMatch(/role="alert"/);
    }
    for (const id of ["cloudNewer", "exportReminder", "undo", "importRecap", "justUpdated", "langDetected"]) {
      expect(body(src, COMPONENT[id]!), id).toMatch(/role="status"/);
    }
  });
});
