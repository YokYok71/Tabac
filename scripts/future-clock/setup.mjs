// Setup file of `npm run test:future`: moves the clock forward by
// CLOCK_SHIFT_DAYS for the whole test run.
//
// `Date` is replaced by a subclass whose `now()` and no-argument constructor
// add the offset. A date built from a value (`new Date("2026-01-02")`,
// `new Date(ms)`) is untouched: only « what time is it » moves, which is
// exactly what a fixture with a literal date is compared against.
//
// `performance` is NOT shifted, on purpose: it is what the canary case in
// `futureClock.test.ts` reads to check that this file was really loaded.
const RealDate = Date;
const OFFSET = Number(globalThis.process.env.CLOCK_SHIFT_DAYS || "0") * 86400000;

class ShiftedDate extends RealDate {
  constructor(...args) {
    if (args.length === 0) super(RealDate.now() + OFFSET);
    else super(...args);
  }
  static now() {
    return RealDate.now() + OFFSET;
  }
}

if (OFFSET) globalThis.Date = ShiftedDate;
