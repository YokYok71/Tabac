// A merged file's `updatedAt` / `deletedAt` used to be believed as written
// (security audit, 24 Dec 2026): a stamp in the year 9999 — or the string
// "zzzz", which sorts after every date — won every comparison the merge makes.
// See clampStagedStamps in utils/tombstones.ts.

import { describe, it, expect } from "vitest";
import { clampStagedStamps, clampPurgedStamps, STAMP_SKEW_MS } from "../utils/tombstones";
import { renderHook, act } from "@testing-library/react";
import { vi } from "vitest";
import { entityLwwNewer, restoreNewerFromStaged, applyStagedDeletions, useImportConfirm } from "../hooks/useImportConfirm";
import { migrateData } from "../utils";

const NOW = Date.parse("2026-12-24T10:00:00.000Z");
const NOW_ISO = "2026-12-24T10:00:00.000Z";

function staged(rows: any[], key = "tobaccos"): any {
  return { tobaccos: [], pipes: [], wishlist: [], accessories: [], sessions: [], [key]: rows };
}

describe("clampStagedStamps", () => {
  it("a stamp in the future becomes now", () => {
    const s = staged([{ uid: "u1", updatedAt: "9999-12-31T23:59:59.000Z" }]);
    expect(clampStagedStamps(s, NOW)).toBe(1);
    expect(s.tobaccos[0].updatedAt).toBe(NOW_ISO);
  });

  it("an updatedAt that is not a date is removed", () => {
    for (const bad of ["zzzz", "", 12, {}, [], true]) {
      const s = staged([{ uid: "u1", updatedAt: bad }]);
      clampStagedStamps(s, NOW);
      expect("updatedAt" in s.tobaccos[0]).toBe(false);
    }
  });

  it("a deletedAt that is not a date keeps the row in the trash, dated now", () => {
    for (const bad of ["zzzz", 12, {}, true]) {
      const s = staged([{ uid: "u1", deletedAt: bad }]);
      clampStagedStamps(s, NOW);
      expect(s.tobaccos[0].deletedAt).toBe(NOW_ISO);
    }
  });

  it("a live row stays live: an empty or null deletedAt is not a deletion", () => {
    const s = staged([{ uid: "u1", deletedAt: "" }, { uid: "u2", deletedAt: null }, { uid: "u3" }]);
    expect(clampStagedStamps(s, NOW)).toBe(0);
    expect(s.tobaccos[0].deletedAt).toBe("");
    expect(s.tobaccos[1].deletedAt).toBe(null);
    expect("deletedAt" in s.tobaccos[2]).toBe(false);
  });

  it("a date written another way is rewritten in the form the comparison needs", () => {
    const s = staged([{ uid: "u1", updatedAt: "2026-12-01" }, { uid: "u2", updatedAt: "Dec 1, 2026 10:00:00 UTC" }]);
    clampStagedStamps(s, NOW);
    expect(s.tobaccos[0].updatedAt).toBe("2026-12-01T00:00:00.000Z");
    expect(s.tobaccos[1].updatedAt).toBe("2026-12-01T10:00:00.000Z");
  });

  it("an honest stamp is not touched, a few minutes ahead included", () => {
    const ahead = new Date(NOW + STAMP_SKEW_MS - 1000).toISOString();
    const s = staged([
      { uid: "u1", updatedAt: "2026-12-23T08:15:30.123Z", deletedAt: "2026-12-23T09:00:00.000Z" },
      { uid: "u2", updatedAt: ahead },
    ]);
    const before = JSON.stringify(s);
    expect(clampStagedStamps(s, NOW)).toBe(0);
    expect(JSON.stringify(s)).toBe(before);
  });

  it("every collection and the lots are covered", () => {
    const far = "9999-01-01T00:00:00.000Z";
    const s: any = {
      tobaccos: [{ uid: "t", updatedAt: far, lots: [{ uid: "l", deletedAt: far, updatedAt: far }] }],
      pipes: [{ uid: "p", updatedAt: far }],
      wishlist: [{ uid: "w", deletedAt: far }],
      accessories: [{ uid: "a", updatedAt: far }],
      sessions: [{ uid: "s", updatedAt: far }],
    };
    expect(clampStagedStamps(s, NOW)).toBe(7);
    expect(JSON.stringify(s)).not.toContain("9999");
  });

  it("survives a staged cellar that is not one", () => {
    expect(clampStagedStamps(null, NOW)).toBe(0);
    expect(clampStagedStamps({ tobaccos: "x", sessions: [null, 5] }, NOW)).toBe(0);
  });
});

describe("what the clamp buys the merge", () => {
  // The device's own row, edited a minute AFTER the import moment.
  const localLater = { uid: "u1", updatedAt: new Date(NOW + 60000).toISOString() };

  it("a later real edit beats a row that claimed the future", () => {
    const imported = { uid: "u1", updatedAt: "9999-12-31T23:59:59.000Z" };
    expect(entityLwwNewer(localLater, imported)).toBe(true); // the defect, on the raw file
    const s = staged([imported]);
    clampStagedStamps(s, NOW);
    expect(entityLwwNewer(localLater, s.tobaccos[0])).toBe(false);
  });

  it("an unreadable stamp no longer un-deletes a row", () => {
    const have = staged([{ id: 1, uid: "u1", name: "N", brand: "B", lots: [], deletedAt: new Date(NOW + 60000).toISOString() }]);
    const raw = staged([{ id: 1, uid: "u1", name: "N", brand: "B", lots: [], updatedAt: "zzzz" }]);
    expect(restoreNewerFromStaged(have, raw, "g").restored).toBe(1); // the defect
    clampStagedStamps(raw, NOW);
    expect(restoreNewerFromStaged(have, raw, "g").restored).toBe(0);
  });

  it("a deletion dated in the future no longer beats a later edit", () => {
    const next = staged([{ id: 1, uid: "u1", name: "N", brand: "B", lots: [], updatedAt: new Date(NOW + 60000).toISOString() }]);
    const raw = staged([{ id: 1, uid: "u1", name: "N", brand: "B", lots: [], deletedAt: "9999-01-01T00:00:00.000Z" }]);
    expect(applyStagedDeletions(next, raw, null, "g").deleted).toBe(1); // the defect
    clampStagedStamps(raw, NOW);
    expect(applyStagedDeletions(next, raw, null, "g").deleted).toBe(0);
  });
});

describe("clampPurgedStamps", () => {
  it("a purge dated in the future is dated now; an honest one is kept", () => {
    const out = clampPurgedStamps({ a: "9999-01-01T00:00:00.000Z", b: "2026-12-20T00:00:00.000Z" }, NOW);
    expect(out.a).toBe(NOW_ISO);
    expect(out.b).toBe("2026-12-20T00:00:00.000Z");
    expect(Object.getPrototypeOf(out)).toBe(null);
  });
});

// The wiring: the clamp only helps if the merge runs it.
describe("a merge clamps the file's stamps before it compares anything", () => {
  function mergeWith(stagedRow: any, localRow: any) {
    const save = vi.fn();
    const base = { pipes: [], wishlist: [], accessories: [], sessions: [] };
    const props: any = {
      data: { ...base, tobaccos: [localRow], nxT: 2, nxP: 1, nxJ: 1, nxW: 1, nxA: 1 },
      save, migrateData, saveApiKey: vi.fn(), setImgLocal: vi.fn(), setImportModal: vi.fn(), nav: vi.fn(),
    };
    const { result } = renderHook(() => useImportConfirm(props));
    act(() => { result.current.stageImport({ ...base, tobaccos: [stagedRow] }, "file"); });
    act(() => { result.current.applyImport("merge"); });
    expect(save).toHaveBeenCalled();
    return save.mock.calls[save.mock.calls.length - 1]![0];
  }

  it("no row of the merged cellar is dated in the future", () => {
    const out = mergeWith(
      { id: 1, uid: "u-1", brand: "Halvorsen", name: "Duskfall", notes: "theirs", lots: [], updatedAt: "9999-12-31T23:59:59.000Z" },
      { id: 1, uid: "u-1", brand: "Halvorsen", name: "Duskfall", notes: "mine", lots: [], updatedAt: "2026-12-01T10:00:00.000Z" },
    );
    expect(JSON.stringify(out)).not.toContain("9999");
    const row = out.tobaccos.find((t: any) => t.uid === "u-1");
    expect(Date.parse(row.updatedAt)).toBeLessThanOrEqual(Date.now() + 1000);
  });

  it("a row the user deleted is not brought back by an unreadable stamp", () => {
    const out = mergeWith(
      { id: 1, uid: "u-1", brand: "Halvorsen", name: "Duskfall", lots: [], updatedAt: "zzzz" },
      { id: 1, uid: "u-1", brand: "Halvorsen", name: "Duskfall", lots: [], updatedAt: "2026-12-01T10:00:00.000Z", deletedAt: "2026-12-20T10:00:00.000Z" },
    );
    const row = out.tobaccos.find((t: any) => t.uid === "u-1");
    expect(row.deletedAt).toBe("2026-12-20T10:00:00.000Z");
  });
});
