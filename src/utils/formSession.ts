/**
 * THE IDENTITY OF A FORM *SESSION* — what tells apart two successive openings
 * of the SAME add form.
 *
 * WHY. An AI reply takes up to 60 s, is not cancelled on navigation, and lands
 * on whatever working copy is current when it arrives. The existing guard
 * compares the `id` of the targeted record — which settles the case of records
 * being EDITED and leaves a stated hole: **two successive ADD forms both carry
 * `undefined`**, so opening « nouveau tabac », starting the search, leaving,
 * and reopening « nouveau tabac » made the first reply land in the second
 * form.
 *
 * WHAT WAS TRIED AND REJECTED, so nobody tries it again: falling back on brand +
 * name. The scan-photo → auto-fill chain builds its query from the SCAN RESULT
 * while the form still holds the previous value, so that rule would throw away
 * a reply the user is waiting for.
 *
 * ALSO TRIED AND REJECTED: stamping a token INTO the working copy. The stores
 * build the entity with `Object.assign({}, source, …)`, so the token would be
 * PERSISTED as a ghost field on the cellar — a worse defect than the one it
 * fixes.
 *
 * HENCE A MODULE COUNTER, outside the data. This is NOT form state: `nav()` is
 * absolutely forbidden to reset an `editXxxId` or a working copy — that is this
 * application's hard invariant — and incrementing a navigation counter touches
 * none of that.
 *
 * THE INCREMENT SITE IS `nav()` ITSELF, with no list of views. A list of view
 * names is exactly the shape that rots in this repository; "the user
 * navigated" is enough, and a superfluous increment only discards an in-flight
 * reply, which is the cautious side. The WISH form is the only one `nav` does
 * not see — it is an overlay, not a view — so its two openers increment it
 * themselves.
 */

var _n = 0;

/** Opens a new form session. Returns the value for the tests. */
export function bumpFormSession(): number {
  _n += 1;
  return _n;
}

/** The current session. Read when the call is LAUNCHED and again when it
 *  RESOLVES: if it changed in between, the reply no longer concerns what is on
 *  screen. */
export function currentFormSession(): number {
  return _n;
}

/** Tests only — resets the module counter to zero. */
export function _resetFormSessionForTests(): void {
  _n = 0;
}
