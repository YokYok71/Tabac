// « Annuler » undoes THE delete, not everything saved since (sync audit,
// finding 1). The toast used to `save()` a snapshot of the whole cellar taken
// at delete time, so a cloud merge or another tab's edit landing in the 8 s
// window was erased — and the merge's ancestry claim survived, so the other
// device then lost the same rows. On the real App (CuratorApp mocked to a probe
// that captures the context), plus the pure helpers.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, act } from "@testing-library/react";

vi.mock("../utils/imgCache.ts", async () => {
  const real: any = await vi.importActual("../utils/imgCache.ts");
  return {
    ...real,
    imgCache: {
      open: () => Promise.resolve(null), get: () => Promise.resolve(undefined),
      put: () => Promise.resolve(true), clear: () => Promise.resolve(),
    },
    gcOrphans: () => Promise.resolve(0),
  };
});

let CTX: any = null;
vi.mock("../CuratorApp.tsx", async () => {
  const R: any = await vi.importActual("react");
  const { useAppCtx }: any = await vi.importActual("../AppContext");
  function Probe() { CTX = useAppCtx(); return R.createElement("div", null, "probe"); }
  return { CuratorApp: Probe, default: Probe };
});

import App from "../App";
import { SK } from "../constants";
import { undoDeleteOn, stampRestoredRow, restoreLotFrom } from "../utils/undoDelete";
import { recordPurged, isPurgedStale, sanitizePurged, mergePurged } from "../utils/tombstones";

const CELLAR = {
  tobaccos: [
    { id: 1, uid: "u1", name: "Duskfall", brand: "Halvorsen",
      lots: [{ id: 5, uid: "l5", status: "jar", weightInitial: "50", weightG: "40", dateOpened: "2026-11-01", originalStatus: "jar" }] },
  ],
  pipes: [{ id: 1, uid: "p1", brand: "Ostrava", name: "Billiard" }],
  accessories: [], wishlist: [],
  sessions: [{ id: 1, uid: "s1", tobaccoId: 1, lotId: 5, pipeId: 1, date: "2026-11-02", time: "20:00", duration: 30, weightG: "10" }],
  nxT: 2, nxP: 2, nxA: 1, nxJ: 2, nxW: 1,
};

async function settle() { await act(async () => { await new Promise((r) => setTimeout(r, 60)); }); }
async function mount() {
  localStorage.setItem(SK, JSON.stringify(CELLAR));
  localStorage.setItem("cave-terms-accepted", "1");
  localStorage.setItem("cave-curator-welcomed", "1");
  localStorage.setItem("cave-last-export-ts", String(Date.now()));
  await act(async () => { render(<App />); });
  await settle();
}
const stored = () => JSON.parse(localStorage.getItem(SK) || "null");
async function run(fn: () => void) { await act(async () => { fn(); }); await settle(); }

beforeEach(() => { localStorage.clear(); CTX = null; });

describe("undo on the real App", () => {
  it("with nothing saved since: the cellar comes back exactly, the row stamped", async () => {
    await mount();
    await run(() => CTX.deleteTobacco(1));
    expect(stored().tobaccos[0].deletedAt).toBeTruthy();
    await run(() => CTX.undoToast.restoreFn());
    const t = stored().tobaccos[0];
    expect(t.deletedAt).toBeUndefined();
    expect(typeof t.updatedAt).toBe("string");
  });

  it("after a FOREIGN save in the window: the delete is undone and the foreign change survives", async () => {
    await mount();
    await run(() => CTX.deleteTobacco(1));
    // Stands in for a cloud merge / another tab's edit landing in the 8 s.
    const s = stored();
    await run(() => CTX.save({ ...s, pipes: [...s.pipes, { id: 2, uid: "p2", brand: "Alpha", name: "Dublin" }], nxP: 3 }));
    await run(() => CTX.undoToast.restoreFn());
    const out = stored();
    expect(out.tobaccos[0].deletedAt, "the delete is undone").toBeUndefined();
    expect(out.pipes.map((p: any) => p.brand), "the foreign save is NOT rolled back").toContain("Alpha");
  });

  it("a session: grams re-debited exactly once on the targeted path", async () => {
    await mount();
    await run(() => CTX.deleteSession(1));
    expect(String(stored().tobaccos[0].lots[0].weightG)).toBe("50");
    const s = stored();
    await run(() => CTX.save({ ...s, pipes: [...s.pipes, { id: 2, uid: "p2", brand: "Alpha", name: "Dublin" }], nxP: 3 }));
    await run(() => CTX.undoToast.restoreFn());
    const out = stored();
    expect(out.sessions[0].deletedAt).toBeUndefined();
    expect(String(out.tobaccos[0].lots[0].weightG)).toBe("40");
    expect(out.pipes).toHaveLength(2);
  });

  it("emptying the trash records the purged uids, which travel in the cellar", async () => {
    await mount();
    await run(() => CTX.deleteTobacco(1));
    vi.spyOn(window, "confirm").mockReturnValue(true);
    await run(() => CTX.emptyTrash());
    const out = stored();
    expect(out.tobaccos).toHaveLength(0);
    expect(typeof out.purgedUids.u1).toBe("string");
    expect(typeof out.purgedUids.l5, "its ride-along lot too").toBe("string");
  });
});

describe("undoDeleteOn (pure)", () => {
  const now = "2026-11-28T12:00:00.000Z";
  it("returns null when the row is gone or no longer trashed", () => {
    expect(undoDeleteOn({ tobaccos: [] }, {}, "tobacco", [1], "g", now)).toBeNull();
    expect(undoDeleteOn({ tobaccos: [{ id: 1 }] }, {}, "tobacco", [1], "g", now)).toBeNull();
  });
  it("puts a hard-deleted maintenance entry back at its place, from the snapshot", () => {
    const before = { pipes: [{ id: 1, maintenance: [{ id: "a" }, { id: "b" }, { id: "c" }] }] };
    const cur = { pipes: [{ id: 1, maintenance: [{ id: "a" }, { id: "c" }] }] };
    const out = undoDeleteOn(cur, before, "maintenance", [1, "b"], "g", now);
    expect(out.pipes[0].maintenance.map((m: any) => m.id)).toEqual(["a", "b", "c"]);
  });
  it("clears a lot's deletedAt in its own tobacco only", () => {
    const cur = { tobaccos: [{ id: 1, lots: [{ id: 5, deletedAt: now }] }, { id: 2, lots: [{ id: 5, deletedAt: now }] }] };
    const out = undoDeleteOn(cur, {}, "lot", [2, 5], "g", now);
    expect(out.tobaccos[0].lots[0].deletedAt).toBe(now);
    expect(out.tobaccos[1].lots[0].deletedAt).toBeUndefined();
  });
  it("stampRestoredRow / restoreLotFrom", () => {
    expect(stampRestoredRow({ pipes: [{ id: 3 }] }, "pipe", [3], now).pipes[0].updatedAt).toBe(now);
    const before = { tobaccos: [{ id: 1, lots: [{ id: 5, status: "jar" }] }] };
    const cur = { tobaccos: [{ id: 1, lots: [{ id: 5, status: "finished", disposed: true }] }], pipes: [{ id: 9 }] };
    const out = restoreLotFrom(cur, before, 1, 5);
    expect(out.tobaccos[0].lots[0]).toEqual({ id: 5, status: "jar" });
    expect(out.pipes).toEqual([{ id: 9 }]);
  });
});

describe("tombstones (pure)", () => {
  const daysAgoIso = (n: number) => new Date(Date.now() - n * 86400000).toISOString();
  it("recordPurged remembers a TRASHED row that disappeared, not a live one", () => {
    // A stamp relative to today: `recordPurged` merges against the REAL clock
    // and forgets anything older than 400 days, so a literal date here went
    // red by itself in December 2027.
    const trashedAt = daysAgoIso(8);
    const prev = { tobaccos: [{ id: 1, uid: "a", deletedAt: trashedAt, lots: [] }, { id: 2, uid: "b", lots: [] }] };
    const out = recordPurged(prev, { tobaccos: [] }, Date.now());
    expect(out.purgedUids.a).toBe(trashedAt);
    expect(out.purgedUids.b).toBeUndefined();
  });
  it("recordPurged returns the SAME object when nothing was purged", () => {
    const next = { tobaccos: [{ id: 1, uid: "a", lots: [] }] };
    expect(recordPurged({ tobaccos: [{ id: 1, uid: "a", deletedAt: "x", lots: [] }] }, next)).toBe(next);
  });
  it("isPurgedStale: newer edit wins", () => {
    const p = { a: "2026-11-10T00:00:00.000Z" };
    expect(isPurgedStale({ uid: "a", updatedAt: "2026-11-01T00:00:00.000Z" }, p)).toBe(true);
    expect(isPurgedStale({ uid: "a" }, p)).toBe(true);
    expect(isPurgedStale({ uid: "a", updatedAt: "2026-11-20T00:00:00.000Z" }, p)).toBe(false);
  });
  it("sanitize drops junk and old entries; merge keeps the later stamp", () => {
    const now = Date.parse("2026-11-28T00:00:00.000Z");
    const s = sanitizePurged({ a: "2026-11-01T00:00:00.000Z", b: 5, c: "nope", d: "2020-01-01T00:00:00.000Z" }, now);
    expect(Object.keys(s)).toEqual(["a"]);
    // `mergePurged` takes no clock: it reads the real one, hence relative stamps.
    const older = daysAgoIso(30), later = daysAgoIso(26);
    expect(mergePurged({ a: older }, { a: later }).a).toBe(later);
  });
});
