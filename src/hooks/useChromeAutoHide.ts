import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  nextChromeState, initialChromeScrollState, CHROME_IDLE_REVEAL_MS,
  type ChromeScrollState,
} from "../utils/chromeAutoHide.ts";

// The WIRING of the auto-hide: the rule lives in `utils/chromeAutoHide.ts`,
// this hook only feeds it measurements and installs a listener.
//
// THREE CHOICES THAT ARE NOT DETAILS.
//
// (1) THE RESET HAPPENS DURING RENDER, NOT IN AN EFFECT. Leaving a list must
//     forget the auto-hide, otherwise a round trip would bring the view back
//     with its navigation already invisible. The first version called
//     `setHidden(false)` in the effect body; `react-hooks/set-state-in-effect`
//     refused it, and rightly so — it is a cascading render. The correct
//     pattern is adjusting state when an input changes: compare with the
//     previous value DURING render and correct in place. React handles that
//     without an extra render, where the effect forced one.
//
// (2) PASSIVE LISTENER + ONE MEASUREMENT PER FRAME. `passive: true` because
//     we will never prevent scrolling and promising it costs smoothness on
//     mobile; `requestAnimationFrame` because a scroll emits far more events
//     than there are frames, and `useProgressiveList` already loads rows on
//     that same stream. The effect's `setHidden` calls are all ASYNCHRONOUS
//     (frame callback, timer): that is what distinguishes them from the one in
//     point (1) and makes them legitimate.
//
// (3) RETURNING AT REST IS A TIMER, NOT A MEASUREMENT. There is no « scrolling
//     has stopped » event: it is inferred from the absence of events. The
//     timer is restarted on every tick and fires only if nothing moves any
//     more. It is also the accessibility safety net — a hidden navigation
//     comes back on its own in under a second, with no need to guess the
//     gesture that brings it back.
export function useChromeAutoHide(active: boolean): boolean {
  const [hidden, setHidden] = useState(false);
  const [prevActive, setPrevActive] = useState(active);
  // The rule's memory lives in a ref, not in state: it changes on every
  // frame whereas only `hidden` needs a render.
  const scroll = useRef<ChromeScrollState>(initialChromeScrollState(0));
  const rafId = useRef(0);
  const idleId = useRef(0);

  // Adjustment during render (see point 1).
  if (prevActive !== active) {
    setPrevActive(active);
    setHidden(false);
  }

  useEffect(() => {
    if (!active) return;
    scroll.current = initialChromeScrollState(window.scrollY);
    let queued = false;

    const measure = () => {
      queued = false;
      const next = nextChromeState(scroll.current, {
        scrollY: window.scrollY,
        viewportH: window.innerHeight,
        docH: document.documentElement.scrollHeight,
      });
      scroll.current = next;
      setHidden(next.hidden);
    };

    // Revealing RESETS THE RULE, otherwise the next frame would find its
    // anchor from before the stop and hide again immediately: the timer
    // would appear to do nothing.
    const reveal = () => { scroll.current = initialChromeScrollState(window.scrollY); setHidden(false); };

    const onScroll = () => {
      if (!queued) { queued = true; rafId.current = requestAnimationFrame(measure); }
      window.clearTimeout(idleId.current);
      idleId.current = window.setTimeout(reveal, CHROME_IDLE_REVEAL_MS);
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(rafId.current);
      window.clearTimeout(idleId.current);
    };
  }, [active]);

  // The conjunction rather than the state alone: between the change of
  // `active` and the adjustment, an intermediate render would still return
  // `true` and make the chrome of a view that does not auto-hide flicker.
  return active && hidden;
}

// ── prefers-reduced-motion ────────────────────────────────────────────────
//
// THE PREFERENCE IS HONOURED IN TWO PLACES, AND BOTH ARE NEEDED.
// `index.html` carries a global media query that neutralises every
// transition and animation duration; this hook does the same thing here, in
// JavaScript, because the auto-hide duration goes through a CSS VARIABLE
// (`--chrome-ms`) that has to be set from React — a stylesheet cannot compute
// it for us. Both aim at the same result by two paths, and neither makes the
// other unnecessary.
//
// THIS PARAGRAPH SAID THE OPPOSITE FOR A LONG TIME, AND IT IS WORTH KNOWING
// WHY. It claimed the application honoured the preference « nowhere else —
// seven transitions in the primitives », and presented this exception as a
// deliberate distinction. The figure was wrong: it counted a single file. The
// real count is 68 transitions, 33 of which involve motion. An exception
// defensible for seven was much less so for thirty-three, and it is that
// recount that produced the global rule. When a comment justifies an
// exception by a quantity, the quantity is the first thing to check.
//
// THE FUNCTION IS KEPT, ONLY THE ANIMATION GOES. « Less motion » does not mean
// « fewer features »: the chrome hides and comes back the same way, it just
// does so at once instead of sliding.
//
// `useSyncExternalStore` RATHER THAN AN EFFECT: a media query IS an external
// store, and that is the hook designed to subscribe to one. It avoids the
// synchronous `setState` the first version made inside an effect — refused by
// `react-hooks/set-state-in-effect`, rightly.
//
// THE RESIDUAL THAT WAS STATED HERE IS CLOSED: the generalisation exists, in
// the form of a global CSS rule in `index.html` rather than a hook carried
// into thirty-three components. The form matters as much as the fact — a rule
// also covers transitions that do not exist yet, whereas thirty-three call
// sites are thirty-three chances to forget the thirty-fourth.
// Guarded by `useChromeAutoHide.test.ts`, which requires the PROPERTY (a
// `reduce` media query, a universal selector, both durations neutralised,
// neither at zero) and not the spelling of the rule.
const RM_QUERY = "(prefers-reduced-motion: reduce)";

function rmMatchMedia(): MediaQueryList | null {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return null;
  return window.matchMedia(RM_QUERY);
}

function subscribeReducedMotion(onChange: () => void): () => void {
  const mq = rmMatchMedia();
  if (!mq) return () => {};
  // `addEventListener` on a MediaQueryList is missing on old Safari versions,
  // which only have `addListener` — and that is a target platform.
  if (typeof mq.addEventListener === "function") {
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }
  return () => {};
}

/** Snapshot. A boolean is a primitive, so `useSyncExternalStore` can compare
 *  it from one render to the next with no identity trap. The absence of
 *  `matchMedia` yields « no preference », never an exception. */
function getReducedMotion(): boolean {
  const mq = rmMatchMedia();
  return mq ? mq.matches : false;
}

export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReducedMotion, getReducedMotion, () => false);
}
