// THE PATH THAT ERASES THE CELLAR.
//
// MERGE is the best-covered thing in this repo — a multi-device property
// test, six properties, 120 orderings — because it has been repaired seven
// times. REPLACE gets much less attention, and it is the branch that ERASES:
// it throws away the local cellar, adopts the file's preferences, rewrites
// the API key, and restarts the application.
//
// The asymmetry is easy to explain and wrong to keep: a merge can go wrong in
// a thousand subtle ways, so it attracts tests; a replace can go wrong in
// only one way, but that way is total.
//
// This file pins what distinguishes replace from merge, and nothing else —
// the merge rules have their own suites.

import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useImportConfirm } from "../hooks/useImportConfirm.ts";
import { migrateData } from "../utils.ts";
import { translate } from "../i18n.ts";

const t = (k: string) => translate("fr", k);

function cellar(over: any = {}) {
  return Object.assign({
    tobaccos: [], pipes: [], accessories: [], sessions: [], wishlist: [],
    nxT: 1, nxP: 1, nxA: 1, nxJ: 1, nxW: 1,
  }, over);
}

const TOB = (id: number, name: string) => ({
  id, name, brand: "Halvorsen", category: "Virginia", cut: "Flake",
  lots: [], force: 0, roomNote: 0, taste: 0, rating: 0, rebuy: null,
  tastingNotes: "", description: "", imageUrl: "", agingMax: "",
});

function mk(over: any = {}) {
  const save = vi.fn();
  const props = Object.assign({
    data: cellar({ tobaccos: [TOB(1, "Ma fiche locale")] }),
    save, t, lang: "fr", migrateData, nav: vi.fn(),
    setSaveError: vi.fn(), setSaveWarn: vi.fn(),
    setImportRecap: vi.fn(), setImportModal: vi.fn(),
    imgLocal: {}, setImgLocal: vi.fn(), setPhotoErr: vi.fn(),
    saveApiKey: vi.fn(), markExported: vi.fn(),
  }, over);
  const { result } = renderHook(() => useImportConfirm(props as any));
  return { result, props, save };
}

const BACKUP = (over: any = {}) => Object.assign({
  tobaccos: [TOB(9, "Fiche du fichier")],
  pipes: [], accessories: [], sessions: [], wishlist: [],
}, over);

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  vi.restoreAllMocks();
});

describe("a REPLACE really replaces, and nothing more", () => {
  it("the local cellar goes away, the file's takes its place", async () => {
    const { result, save } = mk();
    await act(async () => {
      (result.current as any).stageImport(BACKUP(), "file", { autoApply: "replace" });
    });
    const next = save.mock.calls[0]![0];
    expect(next.tobaccos.length, "the replace merged instead of replacing").toBe(1);
    expect(next.tobaccos[0].name).toBe("Fiche du fichier");
  });

  it("the COUNTERS are rebuilt above the file's ids", async () => {
    // Otherwise the next addition reuses a live id — the class that
    // `bumpCounterPastMaxId` exists to close, and replace is the path where
    // the ids come entirely from elsewhere.
    const { result, save } = mk();
    await act(async () => {
      (result.current as any).stageImport(
        BACKUP({ tobaccos: [TOB(9, "a"), TOB(40, "b")] }), "file", { autoApply: "replace" });
    });
    const next = save.mock.calls[0]![0];
    expect(next.nxT, "the counter can re-issue an id already taken").toBeGreaterThan(40);
  });

  it("an EMPTY file over a FULL cellar is refused", async () => {
    // The guard that exists because a forged file with empty arrays erased
    // the cellar without a word. The picker displays the counts, so a human
    // sees « 0 tabacs »; `autoApply` has nobody in the loop.
    const alert = vi.spyOn(window, "alert").mockImplementation(() => {});
    const { result, save } = mk();
    await act(async () => {
      (result.current as any).stageImport(
        { tobaccos: [], pipes: [], accessories: [], sessions: [], wishlist: [] },
        "file", { autoApply: "replace" });
    });
    expect(save, "an empty file wiped a full cellar").not.toHaveBeenCalled();
    expect(alert).toHaveBeenCalled();
  });

  it("the refusal covers a cellar whose ONLY data is a wish", async () => {
    // Counting only tobaccos/pipes/sessions let a user whose whole content is
    // wishes + accessories be erased silently.
    const alert = vi.spyOn(window, "alert").mockImplementation(() => {});
    const { result, save } = mk({
      data: cellar({ wishlist: [{ id: 1, name: "une envie", brand: "H" }] }),
    });
    await act(async () => {
      (result.current as any).stageImport(
        { tobaccos: [], pipes: [], accessories: [], sessions: [], wishlist: [] },
        "file", { autoApply: "replace" });
    });
    expect(save, "a cellar of wishes was wiped by an empty file").not.toHaveBeenCalled();
    expect(alert).toHaveBeenCalled();
  });

  it("an empty file over an EMPTY cellar goes through — there is nothing to lose", async () => {
    const { result, save } = mk({ data: cellar() });
    await act(async () => {
      (result.current as any).stageImport(
        { tobaccos: [], pipes: [], accessories: [], sessions: [], wishlist: [] },
        "file", { autoApply: "replace" });
    });
    expect(save, "the guard has become a blanket refusal").toHaveBeenCalled();
  });

  it("a file that is not a backup is REFUSED, and says so", async () => {
    // `stageImport` returned silently on a false `isPlausibleBackup`: a Drive
    // `{error}` body closed the picker and did nothing — indistinguishable
    // from a successful import.
    const alert = vi.spyOn(window, "alert").mockImplementation(() => {});
    const { result, save } = mk();
    await act(async () => {
      (result.current as any).stageImport({ error: "quota" }, "drive", { autoApply: "replace" });
    });
    expect(save).not.toHaveBeenCalled();
    expect(alert, "an invalid file is refused without a word").toHaveBeenCalled();
  });
});

describe("what a REPLACE adopts, and what a MERGE refuses to adopt", () => {
  const SETTINGS = { "cave-lang": "de", "cave-weight-unit": "oz" };

  it("REPLACE adopts the file's preferences", async () => {
    const { result } = mk();
    await act(async () => {
      (result.current as any).stageImport(
        BACKUP({ _settings: SETTINGS }), "file", { autoApply: "replace" });
    });
    expect(localStorage.getItem("cave-lang"),
      "a replace must make this device match the backup").toBe("de");
    expect(localStorage.getItem("cave-weight-unit")).toBe("oz");
  });

  it("MERGE does NOT adopt them — combining two cellars is no reason " +
     "to inherit the other device's language", async () => {
    const { result } = mk();
    await act(async () => {
      (result.current as any).stageImport(
        BACKUP({ _settings: SETTINGS }), "file", { autoApply: "merge" });
    });
    expect(localStorage.getItem("cave-lang"),
      "a merge changed the device's language").toBeNull();
    expect(localStorage.getItem("cave-weight-unit")).toBeNull();
  });

  it("the preferences block NEVER ends up in the saved cellar", async () => {
    // Otherwise `_settings` would become a ghost field on the data, rewritten
    // on every save and re-exported.
    const { result, save } = mk();
    await act(async () => {
      (result.current as any).stageImport(
        BACKUP({ _settings: SETTINGS, _apiKey: "sk-x", _schemaVersion: "v6" }),
        "file", { autoApply: "replace" });
    });
    const next = save.mock.calls[0]![0];
    for (const k of ["_settings", "_apiKey", "_apiKeyProvider", "_schemaVersion", "_imageData", "_savedAt", "_saveType"]) {
      expect(Object.prototype.hasOwnProperty.call(next, k),
        k + " was saved as a cellar field").toBe(false);
    }
  });

  it("a FORGED preference is rejected by the allowlist", async () => {
    // `sanitizeSettings` validates the key AND the value: `cave-font-scale`
    // goes straight into a CSS variable, so an invented value would make the
    // app unusable.
    const { result } = mk();
    await act(async () => {
      (result.current as any).stageImport(
        BACKUP({ _settings: { "cave-font-scale": "999", "gdrive-tk": "volé", "cave-weight-unit": "kg" } }),
        "file", { autoApply: "replace" });
    });
    expect(localStorage.getItem("cave-font-scale"),
      "an invented font scale was written").not.toBe("999");
    expect(localStorage.getItem("gdrive-tk"),
      "a token travelled in the preferences block").toBeNull();
    expect(localStorage.getItem("cave-weight-unit"),
      "a unit outside the closed set was accepted").not.toBe("kg");
  });
});

describe("the API key is written only on a REPLACE", () => {
  // The rule was decided by the user: a MERGE is precisely how you accept
  // SOMEONE ELSE's file, and their key would become yours — calls billed to
  // their account, your key overwritten with no recourse.
  const KEY = "sk-ant-api03-" + "z".repeat(80);

  it("REPLACE: the file's key is adopted", async () => {
    const saveApiKey = vi.fn();
    const { result } = mk({ saveApiKey });
    await act(async () => {
      (result.current as any).stageImport(
        BACKUP({ _apiKey: KEY, _apiKeyProvider: "anthropic" }), "file", { autoApply: "replace" });
    });
    expect(saveApiKey).toHaveBeenCalled();
    expect(String(saveApiKey.mock.calls[0]![0])).toBe(KEY);
  });

  it("MERGE: it is NOT", async () => {
    const saveApiKey = vi.fn();
    const { result } = mk({ saveApiKey });
    await act(async () => {
      (result.current as any).stageImport(
        BACKUP({ _apiKey: KEY, _apiKeyProvider: "anthropic" }), "file", { autoApply: "merge" });
    });
    expect(saveApiKey,
      "accepting someone else's file redirected your AI calls to their account")
      .not.toHaveBeenCalled();
  });
});

describe("the REPLACE survives a hostile file without taking the app down", () => {
  it("a PRIMITIVE element in a collection does not make migrateData throw", async () => {
    // The `autoApply` path has no guard around `migrateData`, so a throw here
    // killed the tap without displaying anything. `pipes` is the collection
    // that actually threw.
    const { result, save } = mk();
    await act(async () => {
      (result.current as any).stageImport(
        BACKUP({ pipes: [5, "x", null, { id: 2, name: "vraie pipe", maintenance: [] }] }),
        "file", { autoApply: "replace" });
    });
    expect(save, "a file with a primitive row silently killed the import").toHaveBeenCalled();
    const next = save.mock.calls[0]![0];
    expect(next.pipes.length, "the primitive rows were not discarded").toBe(1);
    expect(next.pipes[0].name).toBe("vraie pipe");
  });

  it("a forged imageUrl is blanked before it reaches rendering", async () => {
    const { result, save } = mk();
    await act(async () => {
      (result.current as any).stageImport(
        BACKUP({ tobaccos: [Object.assign(TOB(9, "a"), { imageUrl: "__proto__" }),
                            Object.assign(TOB(10, "b"), { imageUrl: "//evil.test/x.png" })] }),
        "file", { autoApply: "replace" });
    });
    const next = save.mock.calls[0]![0];
    for (const tb of next.tobaccos) {
      expect(tb.imageUrl, "a foreign image reference survived the import").toBe("");
    }
  });

  it("non-numeric counters are brought back to an integer ≥ 1", async () => {
    const { result, save } = mk();
    await act(async () => {
      (result.current as any).stageImport(
        BACKUP({ nxT: "abc", nxP: -5, nxJ: null } as any), "file", { autoApply: "replace" });
    });
    const next = save.mock.calls[0]![0];
    for (const k of ["nxT", "nxP", "nxA", "nxJ", "nxW"]) {
      expect(Number.isInteger(next[k]), k + " is not an integer").toBe(true);
      expect(next[k], k).toBeGreaterThanOrEqual(1);
    }
  });
});
