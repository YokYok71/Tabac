// THE APP BECAME t-cellar.app (1.2.0), AND ITS CLOUD FILES WITH IT.
//
// Everything the app WRITES now starts with `t-cellar-`; everything it READS
// may still start with `cave-tabac-` — every backup made before the update,
// and every file a not-yet-updated device keeps writing. The rule this file
// locks: an old name is read EXACTLY like its new equivalent (type, device,
// name, stamp, rotation), and both listings ask for both prefixes. No prompt
// asks the user to redo a backup: an old one stays restorable, and the next
// backups replace it (decided by the user, 13 Dec 2026).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  canonBackupName,
  classifyBackup,
  autoFileDeviceId,
  backupDeviceId,
  backupDeviceName,
  isOwnPhotoPack,
  parseBackupCounts,
  backupRev,
  isSideStream,
  pruneByType,
} from "../utils/gdriveApi";
import { dropboxProvider } from "../utils/cloudProvider";
import { GDRIVE_FILE_PREFIX, LEGACY_BACKUP_PREFIX } from "../constants";

const OLD_AUTO = "cave-tabac-auto-iphone1-20261004-093000-rab12-t3-p1-w0-a0-j7-iphone.json";
const NEW_AUTO = "t-cellar-auto-iphone1-20261214-093000-rcd34-t3-p1-w0-a0-j8-iphone.json";
const OLD_MANUAL = "cave-tabac-20261004-093000-dipad1-t3-p1-w0-a0-j7-ipad.json";
const OLD_PACK = "cave-tabac-photos-iphone1-20261004-093000-iphone.json";
const OLD_CAT = "cave-tabac-catalogue-20261004-093000-mabase.csv";

describe("the two prefixes", () => {
  it("writes t-cellar-, still knows cave-tabac-", () => {
    expect(GDRIVE_FILE_PREFIX).toBe("t-cellar-");
    expect(LEGACY_BACKUP_PREFIX).toBe("cave-tabac-");
  });
  it("canonBackupName maps the old prefix only, and only at the start", () => {
    expect(canonBackupName(OLD_AUTO)).toBe("t-cellar-" + OLD_AUTO.slice("cave-tabac-".length));
    expect(canonBackupName(NEW_AUTO)).toBe(NEW_AUTO);
    expect(canonBackupName("unrelated.txt")).toBe("unrelated.txt");
    expect(canonBackupName("x-cave-tabac-1.json")).toBe("x-cave-tabac-1.json");
    expect(canonBackupName("")).toBe("");
  });
});

describe("an old name is read exactly like a new one", () => {
  it("type", () => {
    expect(classifyBackup(OLD_AUTO)).toBe("auto");
    expect(classifyBackup("cave-tabac-auto.json")).toBe("auto");   // the legacy fixed-name auto file
    expect(classifyBackup(OLD_MANUAL)).toBe("manual");
    expect(classifyBackup(OLD_PACK)).toBe("photos");
    expect(classifyBackup(OLD_CAT)).toBe("catalogue");
    expect(isSideStream(OLD_PACK)).toBe(true);
    expect(isSideStream(OLD_CAT)).toBe(true);
  });
  it("device, device name, counts and revision", () => {
    expect(autoFileDeviceId(OLD_AUTO)).toBe("iphone1");
    expect(backupDeviceId(OLD_AUTO)).toBe("iphone1");
    expect(backupDeviceId(OLD_MANUAL)).toBe("ipad1");
    expect(backupDeviceId(OLD_PACK)).toBe("iphone1");
    expect(backupDeviceName(OLD_PACK)).toBe("iphone");
    expect(backupDeviceName(OLD_AUTO)).toBe("iphone");
    expect(parseBackupCounts(OLD_AUTO)).toEqual({ tobaccos: 3, pipes: 1, wishlist: 0, accessories: 0, sessions: 7 });
    expect(backupRev(OLD_AUTO)).toBe("ab12");
  });
  it("a device's old photo pack is still its own (so it can be cleaned up)", () => {
    expect(isOwnPhotoPack(OLD_PACK, "iphone1")).toBe(true);
    expect(isOwnPhotoPack(OLD_PACK, "ipad1")).toBe(false);
  });
});

describe("rotation counts old and new manual backups together", () => {
  it("keeping 3, the oldest goes first, whatever its name", async () => {
    const files = [
      { id: "new1", name: "t-cellar-20261214-100000-dx-t1-p0-w0-a0-j0.json", createdTime: "2026-12-14T10:00:00Z" },
      { id: "old3", name: "cave-tabac-20261003-100000-dx-t1-p0-w0-a0-j0.json", createdTime: "2026-10-03T10:00:00Z" },
      { id: "old2", name: "cave-tabac-20261002-100000-dx-t1-p0-w0-a0-j0.json", createdTime: "2026-10-02T10:00:00Z" },
      { id: "old1", name: "cave-tabac-20261001-100000-dx-t1-p0-w0-a0-j0.json", createdTime: "2026-10-01T10:00:00Z" },
      { id: "auto", name: OLD_AUTO, createdTime: "2026-09-01T10:00:00Z" },
      { id: "cat", name: OLD_CAT, createdTime: "2026-08-01T10:00:00Z" },
    ];
    const removed: string[] = [];
    await pruneByType(files, "manual", 3, "tok", (_t, id) => { removed.push(id); return Promise.resolve(); });
    expect(removed, "only the oldest manual backup; never the auto file or the reference base").toEqual(["old1"]);
  });
});

describe("both listings return both prefixes", () => {
  let fetchSpy: any;
  beforeEach(() => { fetchSpy = vi.spyOn(globalThis, "fetch"); });
  afterEach(() => { fetchSpy.mockRestore(); });
  it("Dropbox keeps old and new files, still drops foreign ones", async () => {
    fetchSpy.mockResolvedValue({
      ok: true, status: 200,
      text: () => Promise.resolve(JSON.stringify({ entries: [
        { ".tag": "file", id: "id:o", name: OLD_AUTO, size: 1, client_modified: "2026-10-04T09:30:00Z", server_modified: "2026-10-04T09:30:00Z" },
        { ".tag": "file", id: "id:n", name: NEW_AUTO, size: 1, client_modified: "2026-12-14T09:30:00Z", server_modified: "2026-12-14T09:30:00Z" },
        { ".tag": "file", id: "id:x", name: "notes.txt", size: 1, client_modified: "2026-12-14T09:30:00Z", server_modified: "2026-12-14T09:30:00Z" },
      ] })),
    });
    const r = await dropboxProvider.list("tok", { fields: "", orderBy: "createdTime+desc" });
    const ids = (await r.json()).files.map((x: any) => x.id).sort();
    expect(ids).toEqual(["id:n", "id:o"]);
  });
});
