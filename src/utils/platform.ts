// Single source of truth for the two platform-detection flags,
// previously DUPLICATED in App.tsx and useGdriveAuth.ts (which each declared
// their own IS_IOS_STANDALONE). Pure module-level constants, evaluated once
// at import. The `typeof window` / `typeof navigator` guards are SSR-safe
// (harmless in the browser, needed for any non-DOM import path).
// `window.navigator.standalone` is declared in src/globals.d.ts.
//
// Intentional asymmetry (see CLAUDE.md "iOS / Android parity"):
// IS_IOS_STANDALONE gates the iOS-standalone OAuth redirect flow — do NOT
// widen it to Android PWA display-mode, that would break Android Drive auth.
export var IS_IOS_STANDALONE =
  typeof window !== "undefined" && window.navigator.standalone === true;
export var IS_IOS =
  typeof navigator !== "undefined" &&
  (/iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

// `IS_IPHONE` WAS REMOVED THEN PUT BACK, AND BOTH TIMES COUNT.
//
// It gives the phone a shorter header clearance than the tablet, because the
// iOS 26/27 veil is shallower there. A FIRST version was based on iPhone
// screenshots in which the veil was NOT active — it only appears after a
// navigation, and nothing in an image says so — so it was measuring the
// veil's absence. It was deleted.
//
// THE SECOND RESTS ON A SCREENSHOT WHOSE APPLICABILITY IS ESTABLISHED: the
// build 31 one, which the user confirms was taken after leaving the home
// screen. See `HEADER_BAND_CLEARANCE_PHONE_PX` in `theme-curator.ts` for the
// measurement and for exactly what it establishes — which is less than on
// the iPad, and stated as such.
//
// The shape is deliberately the inverse of `IS_IOS`: we test ONLY for the
// phone, because the iPad has declared itself « MacIntel » since iPadOS 13
// and a list enumerating it goes wrong at the next model. Anything that is
// not an iPhone falls back to the tablet value, which is the cautious one.
export var IS_IPHONE =
  typeof navigator !== "undefined" && /iPhone|iPod/.test(navigator.userAgent);
