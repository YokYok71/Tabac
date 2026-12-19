/**
 * THE WIRING OF THE AUTO-HIDE — what the pure rule cannot attest.
 *
 * `chromeAutoHide.test.ts` proves the DECISION; this file proves what the hook
 * does with it. The distinction is not one of principle: the two defects this
 * file guards against lived in the hook, not in the rule.
 *
 *  • PER-FRAME MEASUREMENT. The rule can accumulate a travel, provided its own
 *    state is passed back to it from one frame to the next. If the hook
 *    started from a fresh state on every measurement, the total would equal
 *    the step and a slow, steady scroll would still not hide — while the rule
 *    itself would stay green.
 *  • REVEAL ON STOP. `setHidden(false)` alone is NOT enough: the rule's memory
 *    lives in a ref that the timer must reset too, otherwise the next frame
 *    finds its pre-stop anchor again, hides again at once, and the timer
 *    seems to do nothing.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { useChromeAutoHide } from "../hooks/useChromeAutoHide";
import { CHROME_IDLE_REVEAL_MS, CHROME_REVEAL_TOP_PX, CHROME_HIDE_DELTA_PX }
  from "../utils/chromeAutoHide";

const DEEP = CHROME_REVEAL_TOP_PX + 500;

/** A page clearly longer than the screen — otherwise the rule refuses to hide
 *  and every case below would pass for nothing. */
function longPage() {
  Object.defineProperty(window, "innerHeight", { value: 800, configurable: true });
  Object.defineProperty(document.documentElement, "scrollHeight", { value: 4000, configurable: true });
}

/** One frame: move the scroll position, dispatch the event, let the animation
 *  callback run. `advanceTimersByTime` advances both — vitest simulates
 *  `requestAnimationFrame` with timers. */
function frame(y: number) {
  act(() => {
    Object.defineProperty(window, "scrollY", { value: y, configurable: true });
    window.dispatchEvent(new Event("scroll"));
    vi.advanceTimersByTime(20);
  });
}

describe("useChromeAutoHide", () => {
  beforeEach(() => { vi.useFakeTimers(); longPage(); Object.defineProperty(window, "scrollY", { value: 0, configurable: true }); });
  afterEach(() => { vi.useRealTimers(); });

  it("A STEADY SWIPE ends up hiding — the state survives from one frame to the next", () => {
    // The usage report, replayed as closely as possible: five 3 px frames,
    // each INDIVIDUALLY under the threshold. If the hook did not accumulate,
    // we would get the shipped behaviour here — never hidden, however long
    // one keeps scrolling.
    expect(3).toBeLessThan(CHROME_HIDE_DELTA_PX);
    // We MOUNT already down the page: otherwise the first frame would be a
    // 580 px jump from the top, which rightly hides and would make the case hollow.
    Object.defineProperty(window, "scrollY", { value: DEEP, configurable: true });
    const { result } = renderHook(() => useChromeAutoHide(true));
    expect(result.current).toBe(false);
    for (let i = 1; i <= 5; i++) frame(DEEP + i * 3);
    expect(result.current, "five 3 px steps did not hide").toBe(true);
  });

  it("stopping reveals, AND THE TRAVEL STARTS AGAIN FROM ZERO", () => {
    const { result } = renderHook(() => useChromeAutoHide(true));
    frame(DEEP);
    frame(DEEP + 300);
    expect(result.current).toBe(true);

    act(() => { vi.advanceTimersByTime(CHROME_IDLE_REVEAL_MS + 10); });
    expect(result.current, "the idle timer did not reveal").toBe(false);

    // THE HALF THAT MATTERS. One more pixel, far below the threshold: if the
    // rule's memory had kept its pre-stop anchor, the total would still exceed
    // it and the bar would leave again at once. The user would see a flicker,
    // not a reveal.
    frame(DEEP + 301);
    expect(result.current, "the chrome hides again on the first pixel after stopping").toBe(false);
  });

  it("a view outside the scope never auto-hides, whatever the scrolling", () => {
    const { result } = renderHook(() => useChromeAutoHide(false));
    frame(DEEP);
    frame(DEEP + 500);
    expect(result.current).toBe(false);
  });
});

describe("reduced motion — the system preference", () => {
  // WHY THIS CASE LIVES HERE. `usePrefersReducedMotion` (same module as the
  // hook above) covers ONE animation: the chrome's, because it goes through a
  // CSS variable that has to be set from JavaScript. The app's 67 other
  // transitions are inline and out of its reach — a global rule in
  // `index.html` covers them. Both halves aim at the same result; if the
  // second disappeared, the first would stay green and the app would silently
  // stop honouring the preference EVERYWHERE EXCEPT on the bars. Hence this
  // case, next to the half it completes.
  const html = readFileSync("index.html", "utf8");

  it("index.html carries a global reduced-motion rule", () => {
    // THE PROPERTY, NOT THE SPELLING. We pin neither the selector list nor the
    // exact value: we require that a `reduce` media query exists and that it
    // overrides BOTH durations — a rule that neutralised only one would leave
    // half the animations in place.
    const block = /@media[^{]*prefers-reduced-motion:\s*reduce[^{]*\{([\s\S]*?\})\s*\}/.exec(html);
    expect(block, "no prefers-reduced-motion media query in index.html").toBeTruthy();
    const body = block![1]!;
    expect(body, "transition-duration is not neutralised").toMatch(/transition-duration:[^;]*!important/);
    expect(body, "animation-duration is not neutralised").toMatch(/animation-duration:[^;]*!important/);
    // The selector must be universal: targeting a class or an element would
    // leave out the 68 inline styles, which are the whole app.
    expect(/@media[^{]*prefers-reduced-motion:\s*reduce[^{]*\{\s*\*/.test(html),
      "the rule does not target every element").toBe(true);
  });

  it("the duration is not ZERO — a strict zero suppresses the end event", () => {
    // Not cosmetic: some engines do not emit `transitionend` on a zero
    // duration. Nothing listens to that event today, and that is precisely why
    // the constraint must be written down rather than just known.
    const durations = [...html.matchAll(/(?:transition|animation)-duration:\s*([\d.]+)(m?s)/g)]
      .map((m) => parseFloat(m[1]!));
    expect(durations.length, "no duration read — the case would be hollow").toBeGreaterThan(0);
    for (const d of durations) expect(d, "a zero duration").toBeGreaterThan(0);
  });
});
