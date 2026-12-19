// THE SILENT REFUSAL: the auto-save stopped working without saying so.
//
// MEASURED by driving the real `useGdriveSync` through four attempts refused
// for lack of space, on BOTH providers:
//
//   provider      refusal                        gdriveStatus  setSaveError  setSaveWarn
//   Drive         403 storageQuotaExceeded       null          0 calls       0 calls
//   Dropbox       507 insufficient_space         null          0 calls       0 calls
//
// The only trace was `cave-autosave-diag`, a line in Réglages → Données
// (Settings → Data) that one has to go looking for. The cellar stopped reaching
// the cloud and the app said nothing, indefinitely, while the user believed
// their automatic backup was running.
//
// The « session Drive expirée » banner cannot take over: it requires an
// EXPIRED token, and a quota refusal keeps the token valid — that is the
// build 53 fix itself. On the Dropbox side it returns `null` unconditionally,
// so there the silence was total whatever the cause.
//
// This file pins both halves of the fix: stay quiet on one miss, speak up on
// a streak. See AUTOSAVE_FAIL_ALERT in useGdriveSync.ts for the full
// reasoning.

import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import {
  useGdriveSync, AUTOSAVE_FAIL_ALERT, readAutosaveFailures,
  autosaveFailKey, bumpAutosaveFailures, clearAutosaveFailures, readAutosaveDiag,
} from "../hooks/useGdriveSync.ts";
import { LANGUAGES } from "../i18n/languages.ts";
import { translate } from "../i18n.ts";

const t = (k: string) => translate("fr", k);
const CELLAR = JSON.stringify({
  tobaccos: [], pipes: [], accessories: [], sessions: [], wishlist: [],
  nxT: 1, nxP: 1, nxA: 1, nxJ: 1, nxW: 1,
});

function props(provider: "gdrive" | "dropbox") {
  return {
    cloudProviderId: provider,
    data: { tobaccos: [], pipes: [], accessories: [], sessions: [], wishlist: [] },
    t, lang: "fr",
    setSaveError: vi.fn(), setSaveWarn: vi.fn(),
    stageImport: vi.fn(), pendingSync: true, setPendingSync: vi.fn(),
    markExported: vi.fn(), imgLocal: {}, setImgLocal: vi.fn(),
    setImportModal: vi.fn(), setSettingsTab: vi.fn(), setPhotoErr: vi.fn(),
  };
}

/** Drive: the listing answers, the upload refuses. */
function driveFetch(uploadBody: any) {
  return vi.fn().mockImplementation((url: any) => {
    if (String(url).indexOf("upload") >= 0) {
      return Promise.resolve({ ok: false, status: 403, json: async () => uploadBody });
    }
    return Promise.resolve({ ok: true, status: 200, json: async () => ({ files: [] }) });
  });
}

/** Dropbox: token refreshed, empty listing, upload refused. */
function dbxFetch(status: number, summary: string) {
  return vi.fn().mockImplementation((url: any) => {
    const u = String(url);
    if (u.indexOf("oauth2/token") >= 0) {
      return Promise.resolve({ ok: true, status: 200,
        json: async () => ({ access_token: "dtok", expires_in: 14400 }),
        text: async () => JSON.stringify({ access_token: "dtok", expires_in: 14400 }) });
    }
    if (u.indexOf("list_folder") >= 0) {
      return Promise.resolve({ ok: true, status: 200,
        text: async () => JSON.stringify({ entries: [] }) });
    }
    return Promise.resolve({ ok: false, status: status,
      text: async () => JSON.stringify({ error_summary: summary }) });
  });
}

async function runQuiet(result: any, times: number) {
  for (let i = 0; i < times; i++) {
    await act(async () => { await (result.current as any).gdriveSaveQuiet(); });
    await new Promise((r) => setTimeout(r, 900));
  }
}

const QUOTA_DRIVE = {
  error: {
    code: 403, errors: [{ reason: "storageQuotaExceeded" }],
    message: "The user's Drive storage quota has been exceeded.",
  },
};

describe("the consecutive-refusal counter", () => {
  beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });

  it("is PER PROVIDER — switching destination does not inherit the streak", () => {
    expect(autosaveFailKey(false)).not.toBe(autosaveFailKey(true));
    bumpAutosaveFailures(false); bumpAutosaveFailures(false); bumpAutosaveFailures(false);
    expect(readAutosaveFailures(false)).toBe(3);
    expect(readAutosaveFailures(true),
      "the Drive counter spilled over onto Dropbox — the first failure at the new " +
      "destination would raise an alert it did not earn").toBe(0);
    clearAutosaveFailures(false);
    expect(readAutosaveFailures(false)).toBe(0);
  });

  it("survives an absurd stored value", () => {
    // The key is local storage: it may have been edited by hand.
    for (const junk of ["", "nope", "-4", "NaN", "1e9999", "{}"]) {
      localStorage.setItem(autosaveFailKey(false), junk);
      expect(readAutosaveFailures(false), junk).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(readAutosaveFailures(false)), junk).toBe(true);
    }
  });

  it("is bounded — a device offline for months does not grow an integer without end", () => {
    localStorage.setItem(autosaveFailKey(false), "999");
    expect(bumpAutosaveFailures(false)).toBe(999);
  });
});

describe("an auto-save that keeps failing eventually says so", () => {
  beforeEach(() => {
    localStorage.clear(); sessionStorage.clear();
    localStorage.setItem("cave-autosave", "1");
    localStorage.setItem("pipe-cellar-v6", CELLAR);
  });

  function driveSetup() {
    sessionStorage.setItem("gdrive-tk", JSON.stringify({ t: "tok", x: Date.now() + 3600e3 }));
    localStorage.setItem("gdrive-auto-fid", "F1");
  }
  function dbxSetup() {
    localStorage.setItem("dropbox-rt", "refresh");
    localStorage.setItem("dropbox-auto-fid", "F1");
  }

  it("Drive: ONE single miss says nothing — that is the job of an unwatched safety net", async () => {
    driveSetup();
    (globalThis as any).fetch = driveFetch(QUOTA_DRIVE);
    const p = props("gdrive");
    const { result } = renderHook(() => useGdriveSync(p as any));
    await runQuiet(result, 1);
    expect(p.setSaveWarn.mock.calls.length,
      "crying out at the first refusal would teach the user to ignore the message").toBe(0);
    expect(readAutosaveFailures(false), "the failure was not counted").toBeGreaterThan(0);
    expect(readAutosaveDiag()!.stage).toBe("upload-error");
  }, 30000);

  it("Drive: at the threshold, the screen says it ONCE and not on every attempt", async () => {
    driveSetup();
    (globalThis as any).fetch = driveFetch(QUOTA_DRIVE);
    const p = props("gdrive");
    const { result } = renderHook(() => useGdriveSync(p as any));
    await runQuiet(result, AUTOSAVE_FAIL_ALERT + 2);
    expect(p.setSaveWarn.mock.calls.length,
      "the auto-save stopped working with nothing saying so anywhere but " +
      "in the diagnostic line").toBe(1);
    expect(String(p.setSaveWarn.mock.calls[0]![0])).toBe(t("cloud_autosave_failing"));
    expect(p.setSaveError.mock.calls.length,
      "the oxblood channel is for a cellar that does not save; here the " +
      "data IS on the device").toBe(0);
    expect(sessionStorage.getItem("gdrive-tk"),
      "a valid token was discarded because of a full disk").not.toBeNull();
  }, 40000);

  it("Dropbox: same silence, same threshold, same message", async () => {
    dbxSetup();
    (globalThis as any).fetch = dbxFetch(507, "path/insufficient_space/...");
    const p = props("dropbox");
    const { result } = renderHook(() => useGdriveSync(p as any));
    await runQuiet(result, 1);
    expect(p.setSaveWarn.mock.calls.length).toBe(0);
    await runQuiet(result, AUTOSAVE_FAIL_ALERT + 1);
    expect(p.setSaveWarn.mock.calls.length,
      "on Dropbox the silence was TOTAL — the authentication banner there " +
      "renders null unconditionally").toBe(1);
    expect(String(p.setSaveWarn.mock.calls[0]![0])).toBe(t("cloud_autosave_failing"));
  }, 40000);

  it("a success resets the streak AND re-arms the alert", async () => {
    driveSetup();
    (globalThis as any).fetch = driveFetch(QUOTA_DRIVE);
    const p = props("gdrive");
    const { result } = renderHook(() => useGdriveSync(p as any));
    await runQuiet(result, AUTOSAVE_FAIL_ALERT);
    expect(p.setSaveWarn.mock.calls.length).toBe(1);

    // The cloud starts answering again.
    (globalThis as any).fetch = vi.fn().mockImplementation((url: any) => {
      if (String(url).indexOf("upload") >= 0) {
        return Promise.resolve({ ok: true, status: 200, json: async () => ({ id: "F2", name: "n" }) });
      }
      return Promise.resolve({ ok: true, status: 200, json: async () => ({ files: [] }) });
    });
    await runQuiet(result, 1);
    expect(readAutosaveFailures(false), "the streak was not reset").toBe(0);

    // Then it breaks again: it must be said again.
    (globalThis as any).fetch = driveFetch(QUOTA_DRIVE);
    await runQuiet(result, AUTOSAVE_FAIL_ALERT);
    expect(p.setSaveWarn.mock.calls.length,
      "after a recovery then a new outage, the app went mute again").toBe(2);
  }, 60000);

  it("an AUTHENTICATION refusal is not counted — it already has its banner", async () => {
    // Without this exclusion, an expired token would stack TWO amber banners
    // saying the same thing in two places on screen: the « session Drive
    // expirée » banner at the bottom, this one at the top. That is exactly the
    // class `bannerStack.ts` exists to close.
    driveSetup();
    (globalThis as any).fetch = driveFetch({
      error: { code: 403, errors: [{ reason: "insufficientPermissions" }],
        message: "Insufficient Permission" },
    });
    const p = props("gdrive");
    const { result } = renderHook(() => useGdriveSync(p as any));
    await runQuiet(result, AUTOSAVE_FAIL_ALERT + 2);
    expect(p.setSaveWarn.mock.calls.length,
      "an authentication failure raised the repeated-refusal banner").toBe(0);
    expect(readAutosaveFailures(false),
      "an authentication failure was counted in the streak").toBe(0);
  }, 40000);

  it("a network rejection leaves a trace — before, the three .catch swallowed it", async () => {
    // `fetch` REJECTS on a network cut, a dead DNS or the guard timeout, and
    // the terminal catches only released the lock: not even a diagnostic
    // line.
    driveSetup();
    (globalThis as any).fetch = vi.fn().mockRejectedValue(new Error("Failed to fetch"));
    const p = props("gdrive");
    const { result } = renderHook(() => useGdriveSync(p as any));
    await runQuiet(result, 1);
    const d = readAutosaveDiag();
    expect(d && d.stage, "an auto-save that never reaches the server left NO trace")
      .toBe("network-error");
    expect(readAutosaveFailures(false)).toBe(1);
  }, 30000);

  it("the message exists in all six languages and does not render its key", () => {
    for (const l of LANGUAGES) {
      const v = translate(l.code, "cloud_autosave_failing");
      expect(v, l.code + " lacks cloud_autosave_failing").not.toBe("cloud_autosave_failing");
      expect(String(v).length, l.code + " is empty").toBeGreaterThan(20);
    }
  });

  it("App.tsx WIRES setSaveWarn — the function without its caller speaks to no one", async () => {
    // Source-level: the prop is optional, so a forgotten wiring would break
    // nothing and would just make the hook mute again. That is the half that
    // rots (`chooseAutoSaveTarget` had its suite, and its call covered by
    // nothing).
    const src = (await import("node:fs")).readFileSync("src/App.tsx", "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/[^\n]*/g, "$1 ");
    const call = src.slice(src.indexOf("useGdriveSync({"));
    expect(call.slice(0, call.indexOf("});")),
      "useGdriveSync does not receive setSaveWarn").toMatch(/\bsetSaveWarn\b/);
  });
});
