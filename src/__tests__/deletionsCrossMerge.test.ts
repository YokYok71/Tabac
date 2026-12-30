// Deletions cross the merge, and the MORE RECENT decision wins (sync audit,
// findings 2 and 3). Rule set by the user: « suppression seulement si plus
// récente » — a deletion wins only when it is newer than the other copy's
// last modification. Driven through the real hook (stageImport + applyImport
// "merge") with the real migrateData, so the staged filter, the reconciliation
// pass and the final migrateData all run.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";

vi.mock("../utils/imgCache.ts", () => ({
  imgCache: {
    put: () => Promise.resolve(true), get: () => Promise.resolve(null),
    open: () => Promise.resolve(null), clear: () => Promise.resolve(),
  },
  gcOrphans: () => Promise.resolve(0),
  isSafeExternalUrl: () => false,
  safeBgUrl: () => "",
  imgMap: (...sources: any[]) => Object.assign(Object.create(null), ...sources),
}));

import { useImportConfirm, applyStagedDeletions } from "../hooks/useImportConfirm";
import { migrateData } from "../utils.ts";
import { checkAllInvariants } from "../utils/lotInvariants.ts";

// Relative to today, NOT literal dates. The memory of purged rows forgets a
// stamp older than PURGED_KEEP_DAYS (400 days) against the REAL clock, so
// fixed stamps of November 2026 turned three of these cases red by themselves
// in December 2027 (found by running the suite with the clock moved forward).
// Only the ORDER matters here: T0 < T1 < T2, all recent.
const daysAgoIso = (n: number) => new Date(Date.now() - n * 86400000).toISOString();
const T0 = daysAgoIso(59);
const T1 = daysAgoIso(50);
const T2 = daysAgoIso(40);

function cellar(over: any = {}) {
  return {
    tobaccos: [], pipes: [], wishlist: [], accessories: [], sessions: [],
    nxT: 10, nxW: 10, nxP: 10, nxA: 10, nxJ: 10, ...over,
  };
}
const seed = (extra: any = {}) => ({ id: 1, uid: "u-seed", brand: "Halvorsen", name: "Seed", rating: 3, lots: [], ...extra });

function merge(local: any, imported: any) {
  const save = vi.fn();
  let summary: any = null;
  const props = {
    data: migrateData(JSON.parse(JSON.stringify(local))),
    save, migrateData, saveApiKey: vi.fn(), setImgLocal: vi.fn(), setImportModal: vi.fn(), nav: vi.fn(),
  };
  const { result } = renderHook(() => useImportConfirm(props as any));
  // autoApply runs the same merge engine as the picker and hands the summary
  // to onMerged (the picker path turns it into the recap text instead).
  act(() => { result.current.stageImport(JSON.parse(JSON.stringify(imported)), "drive", { autoApply: "merge", onMerged: (s: any) => { summary = s; } } as any); });
  expect(save).toHaveBeenCalled();
  return { out: save.mock.calls[save.mock.calls.length - 1]![0], summary };
}

beforeEach(() => { localStorage.clear(); });

describe("a deletion on the other device", () => {
  it("is applied here when it is newer than our last edit", () => {
    const { out, summary } = merge(
      cellar({ tobaccos: [seed({ updatedAt: T0 })] }),
      cellar({ tobaccos: [seed({ updatedAt: T0, deletedAt: T1 })] }),
    );
    expect(out.tobaccos.find((t: any) => t.uid === "u-seed").deletedAt).toBe(T1);
    expect(summary.deletionsApplied).toBe(1);
  });

  it("is NOT applied when we edited the row after it", () => {
    const { out, summary } = merge(
      cellar({ tobaccos: [seed({ updatedAt: T2 })] }),
      cellar({ tobaccos: [seed({ updatedAt: T0, deletedAt: T1 })] }),
    );
    expect(out.tobaccos.find((t: any) => t.uid === "u-seed").deletedAt).toBeUndefined();
    expect(summary.deletionsApplied || 0).toBe(0);
  });

  it("of a SESSION credits its grams back to the lot, as deleteSession does", () => {
    const lot = { id: 5, uid: "lot-1", status: "jar", weightInitial: "50", weightG: "40", dateOpened: "2026-11-01" };
    const tob = seed({ updatedAt: T0, lots: [lot] });
    const sess = { id: 7, uid: "s-1", tobaccoId: 1, lotId: 5, pipeId: 0, date: "2026-11-02", weightG: "10", updatedAt: T0 };
    const { out, summary } = merge(
      cellar({ tobaccos: [tob], sessions: [sess] }),
      cellar({ tobaccos: [tob], sessions: [{ ...sess, deletedAt: T1 }] }),
    );
    expect(out.sessions.find((s: any) => s.uid === "s-1").deletedAt).toBe(T1);
    expect(String(out.tobaccos[0].lots[0].weightG)).toBe("50");
    expect(summary.deletionsApplied).toBe(1);
    expect(checkAllInvariants(out).filter((v: any) => /balance/.test(v.rule || v.id || ""))).toEqual([]);
  });
});

describe("a row in OUR trash that the other device edited", () => {
  it("comes back when their edit is newer than our deletion", () => {
    const { out, summary } = merge(
      cellar({ tobaccos: [seed({ updatedAt: T0, deletedAt: T1 })] }),
      cellar({ tobaccos: [seed({ updatedAt: T2, rating: 5 })] }),
    );
    const row = out.tobaccos.find((t: any) => t.uid === "u-seed");
    expect(row.deletedAt).toBeUndefined();
    expect(row.rating).toBe(5);
    expect(summary.restoredFromTrash).toBe(1);
    expect(summary.trashedSkipped || 0).toBe(0);
  });

  it("stays in the trash when their copy is older than our deletion", () => {
    const { out, summary } = merge(
      cellar({ tobaccos: [seed({ updatedAt: T0, deletedAt: T2 })] }),
      cellar({ tobaccos: [seed({ updatedAt: T1, rating: 5 })] }),
    );
    expect(out.tobaccos.find((t: any) => t.uid === "u-seed").deletedAt).toBe(T2);
    expect(summary.trashedSkipped).toBe(1);
  });
});

describe("a row PURGED here", () => {
  it("is not re-added from a stale copy (it used to come back as « 1 tabac ajouté »)", () => {
    const { out, summary } = merge(
      cellar({ purgedUids: { "u-seed": T1 } }),
      cellar({ tobaccos: [seed({ updatedAt: T0 })] }),
    );
    expect(out.tobaccos.filter((t: any) => t.uid === "u-seed")).toEqual([]);
    expect(summary.purgedSkipped).toBe(1);
    expect(summary.tobaccosAdded).toBe(0);
    expect(out.purgedUids["u-seed"]).toBe(T1);
  });

  it("IS re-added when the other device edited it after the purge", () => {
    const { out } = merge(
      cellar({ purgedUids: { "u-seed": T1 } }),
      cellar({ tobaccos: [seed({ updatedAt: T2 })] }),
    );
    expect(out.tobaccos.filter((t: any) => t.uid === "u-seed")).toHaveLength(1);
  });

  it("keeps a purged LOT from being appended again", () => {
    const lot = { id: 5, uid: "lot-gone", status: "cellar", weightInitial: "50", weightG: "50", boxNumber: "3" };
    const { out } = merge(
      cellar({ tobaccos: [seed({ updatedAt: T0 })], purgedUids: { "lot-gone": T1 } }),
      cellar({ tobaccos: [seed({ updatedAt: T0, lots: [lot] })] }),
    );
    expect(out.tobaccos[0].lots.filter((l: any) => l.uid === "lot-gone")).toEqual([]);
  });
});

describe("a row PURGED on the other device", () => {
  it("is trashed here when we did not edit it since", () => {
    const { out, summary } = merge(
      cellar({ tobaccos: [seed({ updatedAt: T0 })] }),
      cellar({ purgedUids: { "u-seed": T1 } }),
    );
    expect(out.tobaccos.find((t: any) => t.uid === "u-seed").deletedAt).toBe(T1);
    expect(summary.deletionsApplied).toBe(1);
    expect(out.purgedUids["u-seed"]).toBe(T1);
  });

  it("stays live here when we edited it after their purge", () => {
    const { out } = merge(
      cellar({ tobaccos: [seed({ updatedAt: T2 })] }),
      cellar({ purgedUids: { "u-seed": T1 } }),
    );
    expect(out.tobaccos.find((t: any) => t.uid === "u-seed").deletedAt).toBeUndefined();
  });
});

describe("the recap names each direction", () => {
  it("through the picker path, in the recap text", () => {
    const save = vi.fn();
    const setImportRecap = vi.fn();
    const props = {
      data: migrateData(cellar({ tobaccos: [seed({ updatedAt: T0 })] })),
      save, migrateData, saveApiKey: vi.fn(), setImgLocal: vi.fn(), setImportModal: vi.fn(), nav: vi.fn(),
      setImportRecap, t: (k: string) => k,
    };
    const { result } = renderHook(() => useImportConfirm(props as any));
    act(() => { result.current.stageImport(cellar({ tobaccos: [seed({ updatedAt: T0, deletedAt: T1 })] }), "drive"); });
    act(() => { result.current.applyImport("merge"); });
    expect(String(setImportRecap.mock.calls[0]![0].msg)).toContain("merge_recap_deleted");
  });
});

describe("applyStagedDeletions", () => {
  it("never touches a row without a uid (no identity reliable enough to delete on)", () => {
    const next = cellar({ tobaccos: [{ id: 1, brand: "A", name: "B", updatedAt: T0, lots: [] }] });
    const r = applyStagedDeletions(next, cellar({ tobaccos: [{ id: 9, brand: "A", name: "B", deletedAt: T2 }] }), {}, "g");
    expect(r.deleted).toBe(0);
    expect(r.data.tobaccos[0].deletedAt).toBeUndefined();
  });

  it("leaves the cellar without a purgedUids key when nothing was ever purged", () => {
    const { out } = merge(cellar({ tobaccos: [seed({ updatedAt: T0 })] }), cellar({ tobaccos: [seed({ updatedAt: T0 })] }));
    expect("purgedUids" in out).toBe(false);
  });
});
