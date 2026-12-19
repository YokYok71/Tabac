// THE SMALL LATE FIXES DID NOT MAKE IT ALL THE WAY TO DROPBOX.
//
// An audit of the Dropbox path found that the HEAVY mechanisms had indeed been
// ported — per-device convergence, sweep, catalogue stream, refresh-token
// lifecycle, write serialisation: all measured correct. What did not follow
// were three fixes written with Drive in mind, whose correct version is
// literally one file away.
//
// It is the most frequent shape in this repository: the rule is written twice,
// and the second copy does not receive the fix.

import { describe, it, expect, vi, beforeEach } from "vitest";
import { dropboxProvider, gdriveProvider } from "../utils/cloudProvider.ts";
import { parseBackupCounts, backupDeviceName, autoFileDeviceId } from "../utils/gdriveApi.ts";
import {
  consumeListResume, BACKUP_DELETE_PENDING_KEY, CLOUD_CHECK_PENDING_KEY,
} from "../hooks/useGdriveSync.ts";

// ── D1: `retries` was in the CONTRACT and Dropbox ignored it ─────────────────
//
// `CloudProvider.list`'s `opts.retries` is documented « Number of network
// retries (fetchRetry); 0 = single attempt ». Four callers pass
// `retries: 2` — the manual backup, the restore list, and both directions of
// the catalogue stream. On Drive they get `fetchRetry`; on Dropbox `dbxRpc`
// went straight to `fetchWithTimeout`, so ONE network micro-outage was enough
// to make all four fail.
//
// What the existing Dropbox suites could not see: they simulate REFUSED HTTP
// responses, never a REJECTION of `fetch`. And `retries` being optional,
// ignoring it breaks neither the typing nor the structural contract.
describe("list's `retries` contract holds for both providers", () => {
  function flaky(okBody: any, isDbx: boolean) {
    let n = 0;
    return vi.fn().mockImplementation(() => {
      n += 1;
      if (n === 1) return Promise.reject(new Error("net blip"));
      return Promise.resolve(isDbx
        ? { ok: true, status: 200, text: async () => JSON.stringify(okBody) }
        : { ok: true, status: 200, json: async () => okBody });
    });
  }

  it("Drive survives a micro-outage when asked for two attempts", async () => {
    (globalThis as any).fetch = flaky({ files: [] }, false);
    const r = await gdriveProvider.list("tok", {
      fields: "files(id,name)", orderBy: "createdTime+desc", retries: 2,
    });
    await r.json();
    expect((globalThis as any).fetch.mock.calls.length).toBe(2);
  }, 20000);

  it("Dropbox too — a single outage must not lose the backup", async () => {
    (globalThis as any).fetch = flaky({ entries: [] }, true);
    const r = await dropboxProvider.list("tok", {
      fields: "files(id,name)", orderBy: "createdTime+desc", retries: 2,
    });
    const body = await r.json();
    expect((globalThis as any).fetch.mock.calls.length,
      "dbxRpc goes out through fetchWithTimeout: the `retries` contract is ignored").toBe(2);
    expect(body.files, "the list did not succeed after the retry").toEqual([]);
  }, 20000);

  it("without `retries`, neither retries — the default does not change", async () => {
    (globalThis as any).fetch = flaky({ entries: [] }, true);
    let threw = false;
    await dropboxProvider.list("tok", { fields: "f", orderBy: "createdTime+desc" })
      .catch(() => { threw = true; });
    expect(threw, "a call with no retry requested was retried anyway").toBe(true);
    expect((globalThis as any).fetch.mock.calls.length).toBe(1);
  }, 20000);
});

// ── D2: the one-shot markers of the OAuth return ─────────────────────────────
//
// `gdriveDeleteBackupById` writes `cave-backup-delete-pending` then asks for
// `getCloudToken("list")` — and that path is PROVIDER-BLIND: without a
// Dropbox token it redirects just like Drive. The Google dispatcher reads the
// three markers before routing; the Dropbox dispatcher did `if (ac === "list")
// runSyncDiagnostic()`, reading nothing. So a deletion the user had just
// confirmed vanished: the file stayed in the cloud, the panel re-rendered
// with the row intact, no message.
//
// The decision is now ONE pure function that both dispatchers call, so that
// a third provider cannot reopen the hole.
describe("consumeListResume — which button launched the « list » redirect", () => {
  beforeEach(() => { localStorage.clear(); });
  const NOW = 1_700_000_000_000;

  it("without a marker, it falls back to the backups panel", () => {
    expect(consumeListResume(NOW)).toEqual({ kind: "diag" });
  });

  it("DELETION is checked first — it is the only one that mutates", () => {
    localStorage.setItem(BACKUP_DELETE_PENDING_KEY, JSON.stringify({ id: "id:x", ts: NOW - 1000 }));
    localStorage.setItem(CLOUD_CHECK_PENDING_KEY, String(NOW - 1000));
    expect(consumeListResume(NOW)).toEqual({ kind: "delete", id: "id:x" });
  });

  it("each marker is READ before being cleared, and consumed only once", () => {
    localStorage.setItem(BACKUP_DELETE_PENDING_KEY, JSON.stringify({ id: "id:x", ts: NOW }));
    expect(consumeListResume(NOW)).toEqual({ kind: "delete", id: "id:x" });
    expect(localStorage.getItem(BACKUP_DELETE_PENDING_KEY)).toBeNull();
    expect(consumeListResume(NOW), "a consumed marker replayed").toEqual({ kind: "diag" });
  });

  it("a STALE marker does nothing — especially the one that deletes", () => {
    localStorage.setItem(BACKUP_DELETE_PENDING_KEY,
      JSON.stringify({ id: "id:x", ts: NOW - 10 * 60 * 1000 }));
    expect(consumeListResume(NOW)).toEqual({ kind: "diag" });
  });

  it("the cloud check comes before the diagnostic", () => {
    localStorage.setItem(CLOUD_CHECK_PENDING_KEY, String(NOW - 500));
    expect(consumeListResume(NOW)).toEqual({ kind: "check" });
    localStorage.setItem("cave-sync-diag-pending", String(NOW - 500));
    expect(consumeListResume(NOW)).toEqual({ kind: "diag" });
  });

  it("survives a forged marker without throwing", () => {
    for (const junk of ["", "nope", "{}", '{"id":""}', '{"id":123}', "[]", "null"]) {
      localStorage.setItem(BACKUP_DELETE_PENDING_KEY, junk);
      expect(() => consumeListResume(NOW), junk).not.toThrow();
      expect(consumeListResume(NOW).kind, junk).toBe("diag");
    }
  });

  it("BOTH dispatchers consult the shared decision", async () => {
    // What rots is not the function, it is the number of callers: the original
    // hole was ONE dispatcher out of two.
    const src = (await import("node:fs")).readFileSync("src/hooks/useGdriveSync.ts", "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/[^\n]*/g, "$1 ");
    expect((src.match(/consumeListResume\(/g) || []).length,
      "a dispatcher still routes « list » without reading the markers").toBeGreaterThanOrEqual(3);
  });
});

// ── D6: `autorename: true` and the « (1) » suffix ────────────────────────────
//
// Dropbox does no real PATCH: `dbxUpload` sends `autorename: true` to survive
// a name collision within the same second (a double-tap on « Sauvegarder »).
// The file then arrives as `… (1).json` — and both regexes anchor `\.json$`
// right after the counters/slug group, so they no longer recognise anything.
//
// Consequence: the backup the double-tap just created — the exact case
// `autorename` was enabled for — shows up in the picker WITHOUT its
// « t12 · p3 · j40 » line and without a device name in the sync panel.
describe("a name renamed by Dropbox stays readable", () => {
  const BASE = "cave-tabac-20260825-101112-t12-p3-w2-a1-j40-iphone";

  it("the counters survive the suffix", () => {
    const want = { tobaccos: 12, pipes: 3, wishlist: 2, accessories: 1, sessions: 40 };
    expect(parseBackupCounts(BASE + ".json")).toEqual(want);
    expect(parseBackupCounts(BASE + " (1).json"),
      "the picker loses the counters of the backup autorename has just created")
      .toEqual(want);
    expect(parseBackupCounts(BASE + " (12).json")).toEqual(want);
  });

  it("the device name survives the suffix", () => {
    expect(backupDeviceName(BASE + ".json")).toBe("iphone");
    expect(backupDeviceName(BASE + " (1).json")).toBe("iphone");
  });

  it("a renamed auto file keeps its device identity", () => {
    // Otherwise it becomes "legacy" and ANOTHER device may sweep it.
    const auto = "cave-tabac-auto-8udtad73xz-20260825-101112-t1-p0-w0-a0-j0";
    expect(autoFileDeviceId(auto + ".json")).toBe("8udtad73xz");
    expect(autoFileDeviceId(auto + " (1).json")).toBe("8udtad73xz");
  });

  it("the tolerance stays NARROW — not just anything between the counters and .json", () => {
    // A loose tolerance would let a forged name pass for a backup.
    expect(parseBackupCounts(BASE + "-autre.json"),
      "a second slug was swallowed").toBeNull();
    expect(parseBackupCounts(BASE + " (a).json")).toBeNull();
    expect(parseBackupCounts(BASE + " ().json")).toBeNull();
    expect(parseBackupCounts(BASE + ".json.bak")).toBeNull();
    expect(backupDeviceName(BASE + " (a).json")).toBe("");
  });
});
