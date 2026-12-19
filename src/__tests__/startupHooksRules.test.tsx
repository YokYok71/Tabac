// THE FOUR MACHINES THAT RUN WITHOUT ANYONE WATCHING.
//
// `useOrphanPhotoGC`, `useStorageQuotaWarning`, `useLotIntegrityProbe` and
// `useProgressiveList` share one class of danger: they start on their own at
// launch (or run continuously while a list is being scrolled), and their
// breakage produces NO message. A photo disappears, a storage warning never
// rises again, a diagnostic counter runs away, a list becomes once more the
// thirteen-second freeze it was supposed to prevent — and nothing on screen
// says so.
//
// Each of the four rules below was PROBED: the rule was broken in production
// code, the ENTIRE suite re-run, and it stayed green. No layer absorbed them.
// The cases are written by CONSEQUENCE: what they describe is what the user
// loses.

import { render, renderHook, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

import { useOrphanPhotoGC } from "../hooks/useOrphanPhotoGC.ts";
import { useStorageQuotaWarning } from "../hooks/useStorageQuotaWarning.ts";
import { useLotIntegrityProbe } from "../hooks/useLotIntegrityProbe.ts";
import { useProgressiveList } from "../hooks/useProgressiveList.ts";
import { ProgressiveMore } from "../components/curator/ProgressiveMore.tsx";
import { LOCALSTORAGE_BUDGET_CHARS } from "../constants.ts";

// The two spied modules are EXTENDED from the original (`importOriginal`)
// rather than replaced: `src/utils.ts` imports `isLocalPhotoRef` from the same
// module as `gcOrphans`, and a mock that exported only the observed function
// would break `isWithinDays` — hence the quota hook — in this very file.
const { gcCalls } = vi.hoisted(() => ({ gcCalls: [] as Array<Set<string>> }));
vi.mock("../utils/imgCache.ts", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    // Cloned: each assertion must see the set as it was at call time.
    gcOrphans: (referenced: Set<string>) => {
      gcCalls.push(new Set(referenced));
      return Promise.resolve(0);
    },
  };
});

const { diag } = vi.hoisted(() => ({
  diag: { assert: [] as any[], checkAll: [] as any[], clear: 0, count: 0, violations: [] as any[] },
}));
vi.mock("../utils/lotInvariants.ts", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    assertLotInvariants: (d: any) => { diag.assert.push(d); },
    checkAllInvariants: (d: any) => { diag.checkAll.push(d); return diag.violations; },
  };
});
vi.mock("../utils/diagnostic.ts", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    getDiagnosticSnapshot: () => ({ count: diag.count }),
    clearDiagnostic: () => { diag.clear++; },
  };
});

// ─────────────────────────────────────────────────────────────────────────────
// 1. THE PHOTO GARBAGE COLLECTOR FORGETS THE ACCESSORIES
// ─────────────────────────────────────────────────────────────────────────────
//
// WHAT THE BREAKAGE COSTS: `gcOrphans` deletes from IndexedDB every
// `local-photo-*` key absent from the « referenced » set. The reference walk
// visits tobaccos, pipes, wishes, ACCESSORIES and session snapshots. If the
// accessories branch disappears, the photo of every lighter, pipe cleaner or
// case becomes an orphan: it is erased at the next cold start, four seconds
// after launch, without a word. The user finds an accessory sheet with no
// image and has no way of knowing when or why — the only way out is to
// restore a cloud backup.
//
// PROBE: `collect(d.accessories);` removed → entire suite GREEN. The other
// three walks are locked (imgGcGating.test.tsx covers tobaccos, pipes,
// wishes, snapshots and trashed rows); this one was not, because all the test
// data there carries `accessories: []`.
describe("useOrphanPhotoGC — the reference walk leaves nobody out", () => {
  beforeEach(() => { gcCalls.length = 0; vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  function GcHarness({ data, loading }: { data: any; loading: boolean }) {
    useOrphanPhotoGC(data, loading);
    return null;
  }

  it("references an ACCESSORY's photo, live or in the trash", () => {
    const data = {
      tobaccos: [{ id: 1, imageUrl: "local-photo-tob" }],
      pipes: [],
      wishlist: [],
      accessories: [
        { id: 1, name: "Briquet", imageUrl: "local-photo-acc-vivant" },
        // A trashed row stays restorable for thirty days: its photo must
        // survive the sweep exactly like that of a live row.
        { id: 2, name: "Cure-pipe", imageUrl: "local-photo-acc-corbeille",
          deletedAt: "2026-08-01T00:00:00Z" },
      ],
      sessions: [],
    };
    render(<GcHarness data={data} loading={false} />);
    vi.advanceTimersByTime(5_000);

    // Bound on the CONDITION: if the sweep did not run at all, nothing
    // below would make sense and this case must fail here.
    expect(gcCalls, "the sweep never ran").toHaveLength(1);
    const seen = gcCalls[0]!;
    expect(seen.has("local-photo-acc-vivant"),
      "a live accessory's photo will be wiped at the next start").toBe(true);
    expect(seen.has("local-photo-acc-corbeille"),
      "a trashed accessory's photo will be wiped before it is restored").toBe(true);
    expect(seen.has("local-photo-tob")).toBe(true);
    // Non-vacuity: a walk that referenced anything and everything would
    // protect the accessories by disarming the whole garbage collector.
    expect(seen.size, "the walk references more than the local-photo-* keys").toBe(3);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. THE STORAGE SNOOZE MUST EXPIRE
// ─────────────────────────────────────────────────────────────────────────────
//
// WHAT THE BREAKAGE COSTS: when either of the two budgets exceeds 80 %, the
// hook raises « consider exporting before the browser refuses to write ».
// Closing the banner writes `cave-quota-warn-dismissed` and snoozes the alert
// for SEVEN DAYS — a duration, not a switch. The branch that clears this flag
// runs only if usage DROPS BACK below the bar; on a cellar that only grows, it
// never runs. If the snooze window gets longer (or stops expiring), the only
// protection against a refused write is disarmed for good, silently, by a
// gesture the user made once. And the failure that follows is not a mere
// refusal: `save()` calls `setData` BEFORE writing, so the change stays in
// memory and HAS VANISHED at the next launch.
//
// PROBE: `isWithinDays(dismissedAt, 7)` raised to 700 → entire suite GREEN.
// The existing cases (useStorageQuotaWarning.test.ts, localStorageBudget.test.ts)
// only set snoozes dated NOW: they check that the snooze works, never that it
// ends.
describe("useStorageQuotaWarning — the 7-day mute comes to an end", () => {
  const DAY = 24 * 3600 * 1000;
  // A real template: with a `t` that returns its key, `{pct}` is not
  // interpolated and an assertion on the percentage would read the same no matter what.
  const T = (k: string) => k === "warn_storage_high"
    ? "Stockage à {pct}% ({used} Mo / {quota} Mo). Pensez à exporter." : k;
  const realStorage = Object.getOwnPropertyDescriptor(navigator, "storage");

  beforeEach(() => { localStorage.clear(); });
  afterEach(() => {
    localStorage.clear();
    if (realStorage) Object.defineProperty(navigator, "storage", realStorage);
    else delete (navigator as any).storage;
  });

  // Without `storage.estimate`, the hook measures the localStorage budget
  // SYNCHRONOUSLY in the effect body: the result is readable as soon as
  // `renderHook` returns, without waiting for any delay.
  function raisedWith(dismissedAgoMs: number | null): any[] {
    delete (navigator as any).storage;
    if (dismissedAgoMs === null) localStorage.removeItem("cave-quota-warn-dismissed");
    else localStorage.setItem("cave-quota-warn-dismissed", String(Date.now() - dismissedAgoMs));
    const setSaveWarn = vi.fn();
    renderHook(() => useStorageQuotaWarning(
      { tobaccos: [] }, "fr", T, setSaveWarn, Math.round(LOCALSTORAGE_BUDGET_CHARS * 0.95),
    ));
    return setSaveWarn.mock.calls.filter((c) => c[0]);
  }

  it("stays quiet for the week, then speaks up again", () => {
    // Positive control: with no snooze, this harness does raise the alert. It
    // is what stops the next two assertions from being satisfied by a hook
    // that would never say anything.
    expect(raisedWith(null), "the harness does not even raise the alert without a mute")
      .toHaveLength(1);

    // One day: still snoozed, the user closed the banner yesterday.
    expect(raisedWith(1 * DAY), "the mute does not last until the next day")
      .toHaveLength(0);

    // Eight days: the snooze has EXPIRED. This is the half of the rule that
    // nobody guarded — without it, a banner closed once disarms the
    // protection forever.
    const late = raisedWith(8 * DAY);
    expect(late, "the mute never ends: the alert is lost for good")
      .toHaveLength(1);
    // And it speaks again with the right figure, not with an empty message.
    expect(String(late[0]![0]),
      "the alert comes back without saying how full the cellar is").toContain("95");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. THE INTEGRITY PROBE DOES NOT RECOUNT WHAT IS ALREADY COUNTED
// ─────────────────────────────────────────────────────────────────────────────
//
// WHAT THE BREAKAGE COSTS: `assertLotInvariants` runs on every `save()` and
// increments a PERSISTED counter (`cave-diagnostic-v1`) plus a trail of the
// last 20 violations. The startup probe exists only for the case where the
// user opens the app on already-corrupted data without ever saving. Hence the
// rule: if the persisted counter is ALREADY non-zero, the probe checks the
// current state and stops there — it records nothing again. Without that
// stop, every launch recounts the same violations: the counter climbs on its
// own, the trail fills with duplicates, and the Settings → Diagnostic screen
// announces a worsening corruption while nothing has moved. A counter that
// rises for no reason is a counter people stop reading.
//
// PROBE: the `return;` that closes this branch removed → entire suite GREEN.
// lotIntegrityProbeGating.test.tsx covers the OTHER direction (not wrongly
// dropping a live diagnostic) and never observes `assertLotInvariants` on
// this path.
describe("useLotIntegrityProbe — an already-filled counter is not refilled", () => {
  const LOADED = {
    tobaccos: [{ id: 1, lots: [] }], pipes: [], wishlist: [], accessories: [], sessions: [],
  };

  beforeEach(() => {
    diag.assert.length = 0; diag.checkAll.length = 0; diag.clear = 0;
    diag.count = 0; diag.violations = [];
    vi.useFakeTimers();
  });
  afterEach(() => { vi.useRealTimers(); });

  function ProbeHarness({ data, loading }: { data: any; loading: boolean }) {
    useLotIntegrityProbe(data, loading);
    return null;
  }

  it("does not re-record violations a save() has already counted", () => {
    diag.count = 2;                                  // a persisted counter
    diag.violations = [{ code: "lot-balance-overflow" }];  // still corrupted
    render(<ProbeHarness data={LOADED} loading={false} />);
    vi.advanceTimersByTime(1_500);

    // Bound on the CONDITION: the probe did run and did take the « non-empty
    // counter » branch. Without this line, the next assertion would be
    // satisfied by a probe that no longer starts at all.
    expect(diag.checkAll, "the probe did not run").toHaveLength(1);
    expect(diag.assert,
      "the same violations are recounted at every launch").toHaveLength(0);
    expect(diag.clear, "a live diagnostic was wiped").toBe(0);
  });

  it("does not recount anything either when it has just cleared the counter", () => {
    // The other exit of the same branch: the data is healthy again, the
    // counter is reset to zero — and above all not re-fed right after by an
    // `assertLotInvariants` that would start again from zero for nothing.
    diag.count = 2;
    diag.violations = [];
    render(<ProbeHarness data={LOADED} loading={false} />);
    vi.advanceTimersByTime(1_500);

    expect(diag.checkAll, "the probe did not run").toHaveLength(1);
    expect(diag.clear, "the stale counter was not cleared").toBe(1);
    expect(diag.assert,
      "the probe goes round again after resetting the counter to zero").toHaveLength(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. THE PREVIOUS WINDOW'S SENTINEL IS DISCONNECTED
// ─────────────────────────────────────────────────────────────────────────────
//
// WHAT THE BREAKAGE COSTS: the effect rebuilds its `IntersectionObserver` on
// every enlargement of the window (an observer only reports a CHANGE, and a
// short step can leave the sentinel motionless within the 600 px margin). The
// `io.disconnect()` cleanup is what stops observers from STACKING on the same
// sentinel node. If it goes, the sentinel's second crossing fires on two
// observers, the third on three: the window doubles at every glance and the
// flat list renders in one block the 20,000 rows this hook exists to bound —
// the thirteen-second freeze, back through the back door, with nothing on
// screen to say so. (Each leaked observer also retains the node it observes.)
//
// PROBE: `return function () { io.disconnect(); };` replaced by `return;` →
// entire suite GREEN. progressiveList.test.tsx has a fake observer whose
// `disconnect` is a no-op and which keeps only one callback: by construction
// it cannot see a stack-up.
describe("useProgressiveList — one sentinel crossing is worth only one step", () => {
  type Fake = { fire: () => void; disconnected: boolean; el: Element | null };
  let ios: Fake[] = [];

  beforeEach(() => {
    ios = [];
    (globalThis as any).IntersectionObserver = class {
      _me: Fake;
      constructor(cb: (entries: any[]) => void) {
        this._me = { fire: () => cb([{ isIntersecting: true }]), disconnected: false, el: null };
        ios.push(this._me);
      }
      observe(el: Element) { this._me.el = el; }
      disconnect() { this._me.disconnected = true; }
    };
  });
  afterEach(() => { delete (globalThis as any).IntersectionObserver; });

  // The ones a real browser would still fire: attached to a node, and not
  // disconnected.
  const live = () => ios.filter((o) => o.el && !o.disconnected);
  const shown = () => document.querySelector("[data-count]")!.textContent;

  function Host({ n }: { n: number }) {
    const { visible, hidden, revealMore, sentinelRef } = useProgressiveList(
      Array.from({ length: n }, (_, i) => ({ id: i })), 10,
    );
    return (
      <div>
        <span data-count>{visible.length}</span>
        <ProgressiveMore hidden={hidden} onMore={revealMore} sentinelRef={sentinelRef}
          t={(k) => k} />
      </div>
    );
  }

  it("disconnects the previous window's observer instead of stacking it", () => {
    render(<Host n={100} />);
    expect(shown()).toBe("10");
    expect(ios, "the sentinel was never observed").toHaveLength(1);

    // First crossing: one step.
    act(() => { live().forEach((o) => o.fire()); });
    expect(shown(), "the first crossing did not grow the window").toBe("20");

    // Non-vacuity: the observer WAS indeed rebuilt for the new window.
    // Without this line, the next assertion would also pass in a world where
    // no observer is ever created any more.
    expect(ios.length, "the observer was not rebuilt after the growth")
      .toBeGreaterThan(1);
    expect(ios[0]!.disconnected,
      "the previous window's observer stayed connected to the sentinel")
      .toBe(true);

    // The consequence, measured: ONE more crossing must be worth only one
    // more step. With stacked observers, it is worth as many as there are —
    // and the bound collapses in a few glances.
    act(() => { live().forEach((o) => o.fire()); });
    expect(shown(), "one crossing revealed several steps at once").toBe("30");
  });
});
