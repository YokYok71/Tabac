import { shouldShowDock, type DockGate } from "./dockVisibility.ts";

// Hiding the chrome on scroll — the decision, PURE.
//
// Same split as `dockVisibility.ts`: the rule lives here so it can be tested
// without mounting a browser; the hook (`useChromeAutoHide`) merely feeds it
// measurements and attaches a listener.
//
// WHAT IS HIDDEN, AND WHERE. The top bar and the dock, on the FOUR root list
// views only. The scope is not caution on principle, it comes from a check:
// on those four, the TopBar's `leading` is a DECORATIVE icon (leaf, pipe,
// book, flame), so hiding it removes no exit. `CatalogView` is excluded
// precisely because its `leading` is a REAL back button (`nav("inv")`) —
// hiding the exit door while browsing a long list is the defect this feature
// must not introduce. Home is excluded too: it does not use `TopBar` and does
// not scroll enough for there to be anything to gain.
//
// THE `data-topbar` MEASUREMENT SURVIVES, and that is what lifted the last
// objection. `InventoryListView` reads the bar's
// `getBoundingClientRect().height` to bring a wish under it. A TRANSLATION
// does not change a height (a `scaleY` would have): the measurement stays
// right, bar visible or not.

/** The SAME gate as the dock — that is the whole point of deriving: an entry
 *  added there applies here without touching anything. */
export type ChromeGate = DockGate;

/** Auto-hide applies EXACTLY WHERE THE CHROME IS SHOWN.
 *
 *  It is `shouldShowDock` — not a second list. The criterion is the user's,
 *  and it is better than mine: « toutes les pages où se trouvent les menus »
 *  (every page where the menus are). If the bars are there, they can fade
 *  out; if they are not, the question does not arise.
 *
 *  WHAT THE DUPLICATION COST, AND WHY IT GOES AWAY. I first kept an
 *  `AUTO_HIDE_VIEWS` by hand, alongside `NO_DOCK_VIEWS`. In three commits it
 *  produced THREE phantom strings — `"catalogue"` (the view is called
 *  `catalog`), then `"detail"`, `"pipeDet"`, `"accDet"` (sub-states, not
 *  views) — the last of which shipped the very defect the scope existed to
 *  prevent. A copied list of identifiers always agrees with itself and never
 *  with the app. By deriving the decision, the whole class disappears: there
 *  is no identifier left to write, hence none left to invent.
 *
 *  MY ORIGINAL OBJECTION WAS WEAKER THAN I MADE IT SOUND. I excluded the
 *  detail records and the catalogue because their bar carries the back
 *  button. But that button is NOT the only exit — `useBackNavigation` wires
 *  the system back (hardware button, edge gesture) and `decideBack` knows how
 *  to close a record — and it is never absent for more than half a second,
 *  since any upward movement AND stopping bring it back.
 *
 *  STAYING OUT, with no effort on our part: the tasting, the eight
 *  full-screen forms, the four documentation pages and the wishlist overlay.
 *  All because the dock is not there — so there is nothing to hide. */
export function canAutoHideChrome(view: string, gate: ChromeGate = {}): boolean {
  return shouldShowDock(view, gate);
}

/** Top zone where the chrome is ALWAYS visible. Without it, a tiny scroll
 *  from the top would make the bar disappear while no room has been gained
 *  yet. */
export var CHROME_REVEAL_TOP_PX = 80;

/** CUMULATIVE downward travel, within a single run, beyond which we hide.
 *  Enough that a trembling finger or the iOS bounce triggers nothing.
 *
 *  "CUMULATIVE" IS THE WORD THAT WAS MISSING, AND ITS ABSENCE WAS A SHIPPED
 *  DEFECT. The comment already said "cumulative"; the code compared the
 *  movement of ONE FRAME. Yet `useChromeAutoHide` only measures once per
 *  frame, so the threshold had silently become a SPEED: 12 px per frame, i.e.
 *  ~720 px/s. A brisk gesture exceeds it, a steady glide — the one you make
 *  while reading — never reaches it. Hence the report « quand je swipe vers
 *  le haut ça ne se masque pas » (when I swipe up it doesn't hide): the
 *  feature worked for those who flung the list and was absent for those who
 *  read it. The threshold is now measured from the start of the current run
 *  (see `nextChromeState`), so four frames at 3 px hide just like one frame
 *  at 13 px. */
export var CHROME_HIDE_DELTA_PX = 12;

/** At least this multiple of the screen height must be LEFT TO SCROLL for
 *  hiding to make sense. On a three-row list, hiding the navigation gains
 *  nothing and only makes it flicker. */
export var CHROME_MIN_OVERFLOW_RATIO = 0.75;

/** Idle delay after which the chrome comes back on its own.
 *
 *  It is the "or when stopped" half of the rule, and it is also the
 *  accessibility safety net: whatever happens, hidden navigation reappears by
 *  itself in under a second, without having to guess the gesture. */
export var CHROME_IDLE_REVEAL_MS = 500;

/** What a frame MEASURES. No previous position here: the past lives in the
 *  state, not in the measurement. */
export interface ScrollMetrics {
  scrollY: number;
  viewportH: number;
  docH: number;
}

/** What the rule REMEMBERS from one frame to the next.
 *
 *  TWO REFERENCE POINTS, AND TWO ARE REALLY NEEDED — that is where the defect
 *  was. With only the previous position, you can only read a SPEED; with only
 *  the anchor point, you can no longer read a REVERSAL (down 100 px then up
 *  5, the cumulative stays +95 and the bar would not come back, whereas the
 *  immediate reveal on scrolling up is the half of the rule the user relies
 *  on). Hence:
 *
 *   - `lastY`   : the last measured position. Used to read the DIRECTION.
 *   - `anchorY` : where the current run started. Used to read the AMOUNT
 *                 travelled since, in that direction. It is reset to `lastY`
 *                 at every reversal — which yields exactly a cumulative total
 *                 "since the last change of direction". */
export interface ChromeScrollState {
  hidden: boolean;
  anchorY: number;
  lastY: number;
}

/** Starting state, and also the RESET state: revealing means starting over
 *  from here. The idle timer uses it so that the next run is measured from
 *  the current position and not from a stale anchor. */
export function initialChromeScrollState(scrollY: number): ChromeScrollState {
  return { hidden: false, anchorY: scrollY, lastY: scrollY };
}

/** THE RULE. Returned by `nextChromeState(previousState, metrics)`.
 *
 *  The order of the clauses IS the rule, and each one wins over the next:
 *
 *   1. page too short    → visible (nothing to gain)
 *   2. near the top      → visible (nothing gained yet)
 *   3. upward run, however short → visible, IMMEDIATELY
 *   4. downward run beyond the threshold → hidden
 *   5. otherwise         → keep the state, so as not to oscillate on noise
 *
 *  Clause 3 before clause 4 is what makes scrolling up reliable: it is the
 *  gesture by which the user asks for search and filters again, and it must
 *  succeed before they get there.
 *
 *  Clauses 1 and 2 START FROM ZERO rather than simply returning `false`: a
 *  run begun in a zone where nothing is hidden must not count towards the
 *  next one, otherwise going back to the top then scrolling down 2 px would
 *  hide all at once. */
export function nextChromeState(s: ChromeScrollState, m: ScrollMetrics): ChromeScrollState {
  if (!(m.docH - m.viewportH > m.viewportH * CHROME_MIN_OVERFLOW_RATIO)) {
    return initialChromeScrollState(m.scrollY);
  }
  if (m.scrollY <= CHROME_REVEAL_TOP_PX) return initialChromeScrollState(m.scrollY);

  var step = m.scrollY - s.lastY;
  var anchorY = s.anchorY;
  // Reversal: the previous run is closed, the new one starts here.
  if (step > 0 && s.anchorY > s.lastY) anchorY = s.lastY;
  if (step < 0 && s.anchorY < s.lastY) anchorY = s.lastY;

  var run = m.scrollY - anchorY;
  var hidden = s.hidden;
  if (run < 0) hidden = false;
  else if (run > CHROME_HIDE_DELTA_PX) hidden = true;

  return { hidden: hidden, anchorY: anchorY, lastY: m.scrollY };
}
