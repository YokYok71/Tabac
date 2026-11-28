// Follow-ups of two audits, each case naming the defect it locks.
//  • Sync audit, findings 4–6: backup names in UTC, the provider-switch and
//    « seen » cut-offs on the server's clock, and the edits a merge used to
//    drop (rename by uid, a photo added there, a lot opened there).
//  • Mutation audit: the code that could be broken with every test green.
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";

vi.mock("../utils/imgCache.ts", () => ({
  imgCache: { put: () => Promise.resolve(true), get: () => Promise.resolve(null), open: () => Promise.resolve(null), clear: () => Promise.resolve() },
  gcOrphans: () => Promise.resolve(0),
  isSafeExternalUrl: () => false,
  safeBgUrl: () => "",
  isLocalPhotoRef: (k: any) => typeof k === "string" && k.indexOf("local-photo-") === 0,
  imgMap: (...sources: any[]) => Object.assign(Object.create(null), ...sources),
}));

import { makeBackupName, seenStampFromListing, resolveSwitchCutoff } from "../utils/gdriveApi";
import { useImportConfirm, entityLwwNewer, applyEntityLww } from "../hooks/useImportConfirm";
import { migrateData } from "../utils";
import { processOAuthReturn } from "../utils/oauthReturn";
import { locateLotIdx, applyLotWeightDelta } from "../utils/lotUtils";
import { estimateBowlWeightG } from "../utils/bowlEstimate";
import { checkLotInvariants, checkSessionInvariants } from "../utils/lotInvariants";

afterEach(() => { vi.useRealTimers(); localStorage.clear(); });

describe("backup names are stamped in UTC (finding 4)", () => {
  it("the stamp does not move with the device's time zone", () => {
    const prevTz = process.env.TZ;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-28T18:00:00Z"));
    try {
      process.env.TZ = "America/New_York";
      const ny = makeBackupName({}, "auto", "dev1");
      process.env.TZ = "Europe/Paris";
      const paris = makeBackupName({}, "auto", "dev1");
      expect(ny).toContain("-20261128-180000-");
      expect(paris).toContain("-20261128-180000-");
    } finally { process.env.TZ = prevTz; }
  });
});

describe("the cut-offs are on the server's clock (finding 6)", () => {
  const files = [{ modifiedTime: "2026-11-28T08:00:00Z" }, { modifiedTime: "2026-11-28T09:00:00Z" }];
  const newest = Date.parse("2026-11-28T09:00:00Z");
  it("seen = the newest file listed, counted as already there (+1 ms); 1 when empty", () => {
    expect(seenStampFromListing(files)).toBe(newest + 1);
    expect(seenStampFromListing([])).toBe(1);
  });
  it("a device clock running AHEAD is pulled back to what really existed", () => {
    expect(resolveSwitchCutoff(newest + 2 * 3600e3, files)).toBe(newest + 1);
  });
  it("a device clock running BEHIND keeps its smaller value (an extra offer, never a hidden file)", () => {
    expect(resolveSwitchCutoff(newest - 3600e3, files)).toBe(newest - 3600e3);
  });
});

function merge(local: any, imported: any) {
  const save = vi.fn();
  const props = {
    data: migrateData(JSON.parse(JSON.stringify(local))),
    save, migrateData, saveApiKey: vi.fn(), setImgLocal: vi.fn(), setImportModal: vi.fn(), nav: vi.fn(),
  };
  const { result } = renderHook(() => useImportConfirm(props as any));
  act(() => { result.current.stageImport(JSON.parse(JSON.stringify(imported)), "drive", { autoApply: "merge" } as any); });
  return save.mock.calls[save.mock.calls.length - 1]![0];
}
const cellar = (o: any = {}) => ({ tobaccos: [], pipes: [], wishlist: [], accessories: [], sessions: [], nxT: 9, nxW: 9, nxP: 9, nxA: 9, nxJ: 9, ...o });
const T0 = "2026-11-01T10:00:00.000Z";
const T1 = "2026-11-10T10:00:00.000Z";

describe("edits a merge used to drop (finding 5)", () => {
  it("a RENAME on the other device propagates when the row matched by uid", () => {
    const out = merge(
      cellar({ tobaccos: [{ id: 1, uid: "u1", brand: "Halvorsen", name: "Duskfall", updatedAt: T0, lots: [] }] }),
      cellar({ tobaccos: [{ id: 1, uid: "u1", brand: "Halvorsen", name: "Duskfall Reserve", updatedAt: T1, lots: [] }] }),
    );
    expect(out.tobaccos.find((t: any) => t.uid === "u1").name).toBe("Duskfall Reserve");
  });

  it("…but NOT through the brand|name fallback, where the name IS the identity", () => {
    const local = { id: 1, brand: "Halvorsen", name: "Duskfall", updatedAt: T0 };
    const imp = { id: 7, brand: "halvorsen ", name: "DUSKFALL", updatedAt: T1 };
    const res = applyEntityLww(local, imp, ["id", "uid", "brand", "name", "deletedAt", "lots"]);
    expect(res.row.brand).toBe("Halvorsen");
    expect(res.row.name).toBe("Duskfall");
  });

  it("a photo added there arrives here when this row has none — and never replaces one", () => {
    const out = merge(
      cellar({ pipes: [{ id: 1, uid: "p1", brand: "A", name: "B", updatedAt: T0 }, { id: 2, uid: "p2", brand: "C", name: "D", imageUrl: "local-photo-mine", updatedAt: T0 }] }),
      cellar({ pipes: [{ id: 1, uid: "p1", brand: "A", name: "B", imageUrl: "local-photo-theirs", updatedAt: T1 }, { id: 2, uid: "p2", brand: "C", name: "D", imageUrl: "local-photo-other", updatedAt: T1 }] }),
    );
    expect(out.pipes.find((p: any) => p.uid === "p1").imageUrl).toBe("local-photo-theirs");
    expect(out.pipes.find((p: any) => p.uid === "p2").imageUrl).toBe("local-photo-mine");
  });

  it("a lot OPENED there is opened here, its weights untouched", () => {
    const base = { id: 5, uid: "lot1", status: "cellar", originalStatus: "cellar", weightInitial: "50", weightG: "50", boxNumber: "1", updatedAt: T0 };
    const out = merge(
      cellar({ tobaccos: [{ id: 1, uid: "u1", brand: "A", name: "B", updatedAt: T0, lots: [base] }] }),
      cellar({ tobaccos: [{ id: 1, uid: "u1", brand: "A", name: "B", updatedAt: T0, lots: [{ ...base, status: "jar", dateOpened: "2026-11-09", boxNumber: "7", weightG: "31", updatedAt: T1 }] }] }),
    );
    const lot = out.tobaccos[0].lots.find((l: any) => l.uid === "lot1");
    expect(lot.status).toBe("jar");
    expect(lot.dateOpened).toBe("2026-11-09");
    expect(lot.boxNumber).toBe("7");
    expect(String(lot.weightG), "weights are the session balance's, never merged").toBe("50");
    expect(out.tobaccos[0].lots.filter((l: any) => l.uid === "lot1")).toHaveLength(1);
  });

  it("an OLDER copy of the lot changes nothing", () => {
    const base = { id: 5, uid: "lot1", status: "jar", originalStatus: "cellar", weightInitial: "50", weightG: "40", dateOpened: "2026-11-02", boxNumber: "3", updatedAt: T1 };
    const out = merge(
      cellar({ tobaccos: [{ id: 1, uid: "u1", brand: "A", name: "B", updatedAt: T0, lots: [base] }] }),
      cellar({ tobaccos: [{ id: 1, uid: "u1", brand: "A", name: "B", updatedAt: T0, lots: [{ ...base, boxNumber: "9", updatedAt: T0 }] }] }),
    );
    expect(out.tobaccos[0].lots[0].boxNumber).toBe("3");
  });
});

describe("mutation-audit survivors, now locked", () => {
  it("LWW: EQUAL stamps are not « newer » (a re-import must not count as an update)", () => {
    const a = { id: 1, rating: 2, updatedAt: T0 };
    const b = { id: 1, rating: 5, updatedAt: T0 };
    expect(entityLwwNewer(a, b)).toBe(false);
    const res = applyEntityLww(a, b, ["id"]);
    expect(res.changed).toBe(false);
    expect(res.row).toBe(a);
  });

  it("OAuth PKCE branch: a MISSING stored state fails closed (the token branch already did)", () => {
    localStorage.setItem("gdrive-pending", "save");
    localStorage.setItem("gdrive-pkce-verifier", "V");
    const w: any = { location: { hash: "", search: "?code=CODE&state=STATE_Q", pathname: "/" }, localStorage, history: { replaceState: vi.fn() } };
    processOAuthReturn(w);
    expect(w.__PENDING_GDRIVE_CODE__).toBeUndefined();
    expect(w.__PENDING_GDRIVE_ACTION__).toBeUndefined();
  });

  it("OAuth PKCE branch: a MISSING returned state fails closed too", () => {
    localStorage.setItem("gdrive-pending", "save");
    localStorage.setItem("gdrive-state", "STATE_Q");
    localStorage.setItem("gdrive-pkce-verifier", "V");
    const w: any = { location: { hash: "", search: "?code=CODE", pathname: "/" }, localStorage, history: { replaceState: vi.fn() } };
    processOAuthReturn(w);
    expect(w.__PENDING_GDRIVE_CODE__).toBeUndefined();
  });

  it("a weight credit with no matching lot never reactivates a TRASHED finished lot", () => {
    const tob = { id: 1, lots: [{ id: 5, status: "finished", weightG: "0", weightInitial: "50", deletedAt: T0 }] };
    expect(locateLotIdx(tob, "", 5, "g")).toBe(-1);
    const data = { tobaccos: [tob], sessions: [] };
    const out = applyLotWeightDelta(data, 1, "", 5, "g");
    expect(out.tobaccos[0].lots[0].status).toBe("finished");
  });

  it("a forged cut naming an Object.prototype member gives a finite estimate", () => {
    const forged = estimateBowlWeightG(20, 40, "constructor");
    const plain = estimateBowlWeightG(20, 40, "Autre");
    expect(Number.isFinite(forged as number)).toBe(true);
    expect(forged).toBe(plain);
  });

  it("the diagnostic flags its three boundaries", () => {
    const lots = (l: any) => checkLotInvariants({ tobaccos: [{ id: 1, lots: [{ id: 1, status: "cellar", originalStatus: "cellar", ...l }] }] }).map((v) => v.rule);
    expect(lots({ weightInitial: "50", weightG: "50.2" })).toContain("weightG-le-initial");
    expect(lots({ weightInitial: "0", weightG: "0" })).toContain("weightInitial-positive");
    const s = checkSessionInvariants({ tobaccos: [], sessions: [{ id: 1, weightG: "-0.5" }] }).map((v) => v.rule);
    expect(s).toContain("session-weight-nonneg");
  });
});
