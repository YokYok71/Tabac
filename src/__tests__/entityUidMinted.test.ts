// THE MERGE IDENTITY IS MINTED AT CREATION — and four of the five minting
// sites were held in place by nothing.
//
// `newUid()` is the cross-device merge identity: `resolveMergeMatch` consults
// it FIRST, and the `brand|name` fallback refuses to act as soon as two rows
// share that pair — in which case the imported row is ADDED, which is the
// silent duplication already documented. The contract, written in CLAUDE.md,
// is « minted ONCE at creation and carried in backups ».
//
// MEASURED BY PROBE, over 387 cases: removing the minting from `addPipe`,
// `addWish`, `addAccessory` or `addSession` leaves the suite entirely GREEN.
// Only `addTobacco` goes red (one case, in its own suite). Four sites out of
// five, including the one whose consequence is permanent — see below.
//
// WHAT ABSORBS IT, AND HOW FAR. `migrateData._backfillUid` puts a uid back on
// the FOUR top-level collections at the next load — so for a pipe, a wish or
// an accessory, the loss is not eternal: it lasts one session. That is not
// nothing, though, because the automatic cloud backup fires 1.2 s after the
// save: a backup taken in that window carries a row WITHOUT a uid, and the
// two devices then mint two DIFFERENT uids for the same object — exactly the
// silent-duplication mechanism. It is also why the load path persists the
// backfill immediately (« un export pris avant la première sauvegarde portait
// des uid éphémères » — an export taken before the first save carried
// ephemeral uids).
//
// SESSIONS ARE THE HARD CASE, and the exclusion is deliberate: `_backfillUid`
// does not touch them, because an old session backfilled with two different
// uids on two devices would be SPLIT by the distinct-uid guard. Consequence:
// for a session, the minting at creation is the ONLY source of uid there is.
// Losing it can never be recovered.
//
// THE BURDEN IS INVERTED below: the last case does not restate the list of
// entities, it DERIVES it from `migrateData`'s `_backfillUid(d.…)` calls and
// requires that an entity backfilled there be minted here. A sixth top-level
// entity therefore cannot arrive unguarded.

import { describe, it, expect, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { useTobaccoStore } from "../hooks/useTobaccoStore";
import { usePipeStore } from "../hooks/usePipeStore";
import { useAccessoryStore } from "../hooks/useAccessoryStore";
import { useWishStore } from "../hooks/useWishStore";
import { useSessionStore } from "../hooks/useSessionStore";

/** A usable uid: a non-empty string. */
function expectUid(v: unknown, what: string) {
  expect(typeof v, what + ": the uid is not a string").toBe("string");
  expect(String(v).length, what + ": the uid is empty").toBeGreaterThan(0);
}

describe("the merge identity is minted at creation", () => {
  it("addTobacco mints a uid", () => {
    const save = vi.fn();
    const { result } = renderHook(() =>
      useTobaccoStore({
        data: { tobaccos: [], nxT: 1 }, save, nav: vi.fn(),
        setView: vi.fn(), setSearch: vi.fn(), fromWishRef: { current: null },
      } as any),
    );
    act(() => { result.current.setForm((f: any) => ({ ...f, name: "Duskfall", brand: "Brackwater" })); });
    act(() => { result.current.addTobacco(); });
    expectUid(save.mock.calls[0]![0].tobaccos[0].uid, "tobacco");
  });

  it("addPipe mints a uid", () => {
    const save = vi.fn();
    const { result } = renderHook(() =>
      usePipeStore({ data: { pipes: [], nxP: 1 }, save, nav: vi.fn() } as any),
    );
    act(() => { result.current.setPipeForm((f: any) => ({ ...f, name: "Foxtrot", brand: "Halvorsen" })); });
    act(() => { result.current.addPipe(); });
    expectUid(save.mock.calls[0]![0].pipes[0].uid, "pipe");
  });

  it("addAccessory mints a uid", () => {
    const save = vi.fn();
    const { result } = renderHook(() =>
      useAccessoryStore({ data: { accessories: [], nxA: 1 }, save, nav: vi.fn() } as any),
    );
    act(() => { result.current.setAccForm((f: any) => ({ ...f, name: "Bourre-pipe", brand: "Vondel" })); });
    act(() => { result.current.addAccessory(); });
    expectUid(save.mock.calls[0]![0].accessories[0].uid, "accessory");
  });

  it("addWish mints a uid", () => {
    const save = vi.fn();
    const { result } = renderHook(() =>
      useWishStore({
        data: { wishlist: [], nxW: 1 }, save, nav: vi.fn(), setForm: vi.fn(),
        fromWishRef: { current: null }, scrollSaveRef: { current: {} },
      } as any),
    );
    act(() => { result.current.setWishForm((f: any) => ({ ...f, name: "Corvane", brand: "Aldwych" })); });
    act(() => { result.current.addWish(); });
    expectUid(save.mock.calls[0]![0].wishlist[0].uid, "wish");
  });

  it("addSession mints a uid — and it is the ONLY source a session will have", () => {
    // `_backfillUid` deliberately excludes sessions (see the header), so here
    // the loss is permanent rather than lasting one session.
    const save = vi.fn();
    const { result } = renderHook(() =>
      useSessionStore({
        data: { tobaccos: [], sessions: [], nxJ: 1 }, save, nav: vi.fn(), weightUnit: "g",
      } as any),
    );
    act(() => { result.current.setSessForm((f: any) => ({ ...f, date: "2026-05-02", weightG: "0" })); });
    act(() => { result.current.addSession(); });
    expectUid(save.mock.calls[0]![0].sessions[0].uid, "session");
  });

  it("two successive creations do not share the same uid", () => {
    // Without it, a constant would satisfy « a non-empty string » while
    // making the identity useless — two pipes would merge into one.
    const save = vi.fn();
    const { result, rerender } = renderHook(
      (props: { data: any }) => usePipeStore({ data: props.data, save, nav: vi.fn() } as any),
      { initialProps: { data: { pipes: [] as any[], nxP: 1 } } },
    );
    act(() => { result.current.setPipeForm((f: any) => ({ ...f, name: "Foxtrot", brand: "Halvorsen" })); });
    act(() => { result.current.addPipe(); });
    const first = save.mock.calls[0]![0].pipes[0];
    rerender({ data: { pipes: [first], nxP: 2 } });
    act(() => { result.current.setPipeForm((f: any) => ({ ...f, name: "Ridgeline", brand: "Halvorsen" })); });
    act(() => { result.current.addPipe(); });
    const second = save.mock.calls[1]![0].pipes[1];
    expectUid(second.uid, "second pipe");
    expect(second.uid).not.toBe(first.uid);
  });

  it("every collection backfilled by migrateData is minted here", () => {
    // The list comes from `migrateData`, the only place that already
    // enumerates the entities carrying a uid; restating it here would be the
    // second source of truth this repository keeps paying for.
    const utils = readFileSync("src/utils.ts", "utf8");
    const collections = [...utils.matchAll(/_backfillUid\(d\.(\w+)\)/g)].map((m) => m[1]!);
    expect(collections.length, "the `_backfillUid(d.…)` calls have disappeared from migrateData")
      .toBeGreaterThanOrEqual(4);

    const self = readFileSync("src/__tests__/entityUidMinted.test.ts", "utf8");
    // The store's name derives from the collection's singular: `tobaccos`
    // -> `addTobacco`. An explicit table rather than guessed de-pluralisation —
    // an unknown entity must FAIL, not slip through an approximate rule.
    const ADDER: Record<string, string> = Object.assign(Object.create(null), {
      tobaccos: "addTobacco", pipes: "addPipe",
      accessories: "addAccessory", wishlist: "addWish",
    });
    const missing = collections.filter((c) => {
      const adder = Object.prototype.hasOwnProperty.call(ADDER, c) ? ADDER[c] : null;
      return !adder || !self.includes(adder + "()");
    });
    expect(missing,
      "these collections get a backfill uid without minting at " +
      "creation being guarded here — add the case, or the entry in ADDER")
      .toEqual([]);
  });
});
