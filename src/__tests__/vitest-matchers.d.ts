// The one accessibility matcher nothing else types for vitest 5.
//
// `expect.extend(toHaveNoViolations)` (jest-axe) adds a matcher at run time;
// jest-axe ships types for the global `jest.Matchers` only, and vitest 5 no
// longer bridges that namespace into its own `Assertion`. `Matchers<R, T>` is
// the extension point vitest 5 provides for exactly this.
//
// THIS FILE USED TO TYPE THE jest-dom MATCHERS TOO, by hand, and that part is
// gone. It was written on 5 October 2026 against issue #15, which had decided
// to wait for a jest-dom release instead (docs/history.md); its header carried
// the exit: remove it once a jest-dom release after 7.0.1 types vitest 5's
// matchers. jest-dom 8 does — its own `/vitest` entry declares
// `Assertion<R, T>` — so `setup.ts` imports that entry and the package's types
// do the work. Read on 29 Dec 2026 by type-checking without this file: the
// DOM matchers were all typed, and only the seven `toHaveNoViolations` calls
// failed. Those seven are why the file stays.
//
// The exit for what remains: a jest-axe release that types vitest's matchers
// (or a move to another axe matcher that does). Delete this file then, and
// re-run `npm run typecheck` — green without it means it is done.
//
// PROBED, not assumed: removing `toHaveNoViolations` below brings its seven
// errors back, so this is a real type and not an `any` that lets everything
// through.
import "vitest";

declare module "vitest" {
  // The type parameters are copied VERBATIM from vitest's declaration, `T`
  // included: a declaration merge needs them identical, names and all, so the
  // unused `T` can be neither dropped nor renamed `_T`.
  interface Matchers<
    R extends void | Promise<void> = void | Promise<void>,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- see above: required for the merge
    T = unknown,
  > {
    /** jest-axe, registered with `expect.extend(toHaveNoViolations)`. */
    toHaveNoViolations(): R;
  }
}
