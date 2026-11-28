// Old backups — the findings of the compatibility audit, each on real code.
// A pre-1.0 cellar is the shape `migrateData`'s legacy branches still accept:
// lots with no uid and no weightInitial, maintenance in the old `type` form.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";

vi.mock("../utils/imgCache.ts", () => ({
  imgCache: { put: () => Promise.resolve(true), get: () => Promise.resolve(null), open: () => Promise.resolve(null), clear: () => Promise.resolve() },
  gcOrphans: () => Promise.resolve(0),
  isSafeExternalUrl: () => false,
  safeBgUrl: () => "",
  isLocalPhotoRef: () => false,
  imgMap: (...sources: any[]) => Object.assign(Object.create(null), ...sources),
}));

import { useImportConfirm, normaliseLegacyStaged } from "../hooks/useImportConfirm";
import { useExportImport } from "../hooks/useExportImport";
import { migrateData } from "../utils";
import { checkLotInvariants } from "../utils/lotInvariants";
import { INIT } from "../constants";

beforeEach(() => { localStorage.clear(); vi.restoreAllMocks(); });

/** A pre-1.0 cellar: no uids, no weightInitial, a legacy maintenance type. */
function preOne() {
  return {
    tobaccos: [{ id: 1, brand: "Halvorsen", name: "Duskfall", lots: [
      { id: 10, status: "jar", weightG: "30", datePurchased: "2026-01-10", dateOpened: "2026-02-01", price: "12" },
      { id: 11, status: "cellar", weightG: "50", datePurchased: "2026-01-10", price: "12", boxNumber: "2" },
    ] }],
    pipes: [{ id: 1, brand: "Ostrava", name: "Billiard", maintenance: [{ id: 1, date: "2026-03-01", type: "Alésage", notes: "" }] }],
    wishlist: [], accessories: [],
    sessions: [{ id: 1, tobaccoId: 1, lotId: 10, pipeId: 1, date: "2026-02-02", weightG: "20", duration: 30 }],
    nxT: 2, nxW: 1, nxP: 2, nxA: 1, nxJ: 2,
  };
}

describe("merging a pre-1.0 backup into the same (migrated) cellar", () => {
  it("copies NOTHING — no doubled lots, no doubled maintenance (130 g used to become 160 g)", () => {
    const local = migrateData(JSON.parse(JSON.stringify(preOne())));
    const save = vi.fn();
    const props = { data: local, save, migrateData, saveApiKey: vi.fn(), setImgLocal: vi.fn(), setImportModal: vi.fn(), nav: vi.fn() };
    const { result } = renderHook(() => useImportConfirm(props as any));
    let summary: any = null;
    act(() => { result.current.stageImport(preOne(), "file", { autoApply: "merge", onMerged: (s: any) => { summary = s; } } as any); });
    const out = save.mock.calls[save.mock.calls.length - 1]![0];
    expect(out.tobaccos[0].lots.filter((l: any) => !l.deletedAt)).toHaveLength(2);
    expect(out.pipes[0].maintenance).toHaveLength(1);
    expect(summary ? summary.lotsAppended : 0).toBe(0);
  });

  it("normaliseLegacyStaged fills weightInitial like migrateData and maps the old type", () => {
    const n = normaliseLegacyStaged(preOne());
    expect(n.tobaccos[0].lots[0].weightInitial).toBe("50");   // 30 left + 20 smoked
    expect(n.tobaccos[0].lots[1].weightInitial).toBe("50");
    expect(n.pipes[0].maintenance[0]).toMatchObject({ kind: "full", tasks: ["ream"] });
    expect(n.pipes[0].maintenance[0].type).toBeUndefined();
    expect(n.tobaccos[0].lots[0].uid, "no uid is minted — it would never match").toBeUndefined();
  });
});

describe("migrateData back-fills weightInitial per TOBACCO + lot", () => {
  it("two tobaccos both holding lot 5 no longer pool their sessions", () => {
    const d = migrateData({
      tobaccos: [
        { id: 1, brand: "A", name: "A", lots: [{ id: 5, status: "jar", weightG: "30", dateOpened: "2026-01-01" }] },
        { id: 2, brand: "B", name: "B", lots: [{ id: 5, status: "jar", weightG: "40", dateOpened: "2026-01-01" }] },
      ],
      sessions: [
        { id: 1, tobaccoId: 1, lotId: 5, weightG: "20" },
        { id: 2, tobaccoId: 2, lotId: 5, weightG: "10" },
      ],
      pipes: [], wishlist: [], accessories: [],
    });
    const wi = (tid: number) => d.tobaccos.find((t: any) => t.id === tid).lots[0].weightInitial;
    expect(wi(1)).toBe("50");
    expect(wi(2)).toBe("50");
  });

  it("an EMPTY legacy tin with no session gets no invented weightInitial, and no diagnostic", () => {
    const d = migrateData({ tobaccos: [{ id: 1, brand: "A", name: "A", lots: [
      { id: 5, status: "finished", weightG: "0", dateFinished: "2026-01-01" },
    ] }], sessions: [], pipes: [], wishlist: [], accessories: [] });
    expect(d.tobaccos[0].lots[0].weightInitial).toBe("");
    expect(checkLotInvariants(d).map((v) => v.rule)).not.toContain("weightInitial-positive");
  });

  it("a legacy jar with no opening date (started as a jar) is not a diagnostic", () => {
    const d = migrateData({ tobaccos: [{ id: 1, brand: "A", name: "A", lots: [
      { id: 5, status: "jar", weightG: "20" },
    ] }], sessions: [], pipes: [], wishlist: [], accessories: [] });
    expect(d.tobaccos[0].lots[0].originalStatus).toBe("jar");
    expect(checkLotInvariants(d).map((v) => v.rule)).not.toContain("jar-has-dateOpened");
  });

  it("…but a jar OPENED from the cellar without its date still is", () => {
    const v = checkLotInvariants({ tobaccos: [{ id: 1, lots: [
      { id: 5, status: "jar", originalStatus: "cellar", weightG: "20", weightInitial: "20" },
    ] }] });
    expect(v.map((x) => x.rule)).toContain("jar-has-dateOpened");
  });

  it("a decimal COMMA in a stored number is read as a decimal", () => {
    const d = migrateData({ tobaccos: [{ id: 1, brand: "A", name: "A", lots: [
      { id: 5, status: "cellar", weightG: "45,5", weightInitial: "50,0", price: "12,5" },
    ] }], sessions: [], pipes: [], wishlist: [], accessories: [] });
    const l = d.tobaccos[0].lots[0];
    expect([l.weightG, l.weightInitial, l.price]).toEqual(["45.5", "50.0", "12.5"]);
  });
});

describe("an ENCRYPTED backup chosen in the file importer", () => {
  it("is named as encrypted, not « JSON invalide »", () => {
    const alertSpy = vi.spyOn(globalThis, "alert" as any).mockImplementation(() => {});
    const stageImport = vi.fn();
    const props = { data: { ...INIT }, save: vi.fn(), withPhotos: vi.fn(), nav: vi.fn(), t: (k: string) => k,
      excludeApiKey: false, apiKey: "", weightUnit: "g", lengthUnit: "mm", ageLabel: () => "", stageImport };
    const { result } = renderHook(() => useExportImport(props as any));
    const env = JSON.stringify({ _encrypted: "v1", _kdf: "PBKDF2-SHA256-600000", _cipher: "AES-GCM-256", salt: "a", iv: "b", ciphertext: "c" });
    const fakeInput: any = { click: vi.fn(), files: [new Blob([env])] };
    vi.spyOn(document, "createElement").mockReturnValue(fakeInput as any);
    (globalThis as any).FileReader = class { onload: any = null; result: any = null; readAsText() { this.result = env; if (this.onload) this.onload({ target: this }); } };
    act(() => { result.current.doImportFile(); });
    act(() => { fakeInput.onchange({ target: fakeInput }); });
    expect(stageImport).not.toHaveBeenCalled();
    expect(alertSpy).toHaveBeenCalledWith("alert_encrypted_file");
  });
});
