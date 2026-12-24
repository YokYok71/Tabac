// Backup encryption — the defects found by the security audit of 24 Dec 2026,
// each one reproduced before it was fixed:
//
//   • Settings → « Entrer la phrase » cached a passphrase nobody had checked;
//   • a save started before the switch was turned on still left in clear, and
//     a second tab opened before the switch never encrypted at all;
//   • the catalogue stream was uploaded raw whatever the switch said;
//   • turning the switch on kept the photo pack written under the old phrase.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act, waitFor, fireEvent } from "@testing-library/react";
import { useGdriveSync } from "../hooks/useGdriveSync";
import { makeEncryptionVerifier, isEncryptedEnvelopeJSON, decryptBackup, encryptBackup } from "../utils/cryptoBackup";
import { applyEncryptionSwitch, checkTypedPassphrase } from "../utils/encryptionSwitch";
import { INIT } from "../constants";
import { renderWithCtx } from "./viewTestUtils";
import { CuratorSettingsModal } from "../views/curator/SettingsModal";
import { LANG } from "../i18n.ts";
import { catalogueSave } from "../utils/catalogueStore.ts";

const KDF_WAIT = { timeout: 30_000 };
vi.setConfig({ testTimeout: 60_000 });

const CATALOGUE_CSV = "brand;name\nHalvorsen;A PRIVATE CATALOGUE ROW\n";

vi.mock("../utils/imgCache.ts", () => ({
  imgCache: {
    get: vi.fn().mockResolvedValue(null),
    put: vi.fn().mockResolvedValue(undefined),
    keys: vi.fn().mockResolvedValue([]),
    open: vi.fn(),
  },
}));
vi.mock("../utils/catalogueStore.ts", () => ({
  catalogueGetCsv: vi.fn().mockResolvedValue("brand;name\nHalvorsen;A PRIVATE CATALOGUE ROW\n"),
  catalogueGetMeta: vi.fn().mockResolvedValue({ name: "mine.csv" }),
  catalogueSave: vi.fn().mockResolvedValue({ ok: true }),
}));

const VERIFIER_KEY = "cave-drive-enc-verifier";
const GOOD = "la-vraie-phrase";
const CELLAR = { ...INIT, tobaccos: [{ id: 1, name: "Halvorsen Foxtrot", brand: "Halvorsen", lots: [] }] };

type Call = { url: string; init: any };
let calls: Call[];
let downloadText = "{}";
let listFiles: any[] = [];

async function uploadedBodies(): Promise<string[]> {
  const out: string[] = [];
  for (const c of calls) {
    if (!c.url.includes("upload")) continue;
    const b = c.init && c.init.body;
    if (!b) continue;
    if (typeof b === "string") { out.push(b); continue; }
    if (typeof b.get === "function") {
      const part = b.get("file");
      if (part && typeof part.text === "function") out.push(await part.text());
      else if (typeof part === "string") out.push(part);
    }
  }
  return out;
}

function makeProps(overrides: Record<string, any> = {}): Record<string, any> {
  return {
    data: CELLAR,
    t: (k: string) => k,
    setImportModal: vi.fn(),
    pendingSync: false,
    setPendingSync: vi.fn(),
    excludeApiKey: true,
    apiKey: "",
    stageImport: vi.fn(),
    ...overrides,
  };
}

function signInGoogle() {
  sessionStorage.setItem("gdrive-tk", JSON.stringify({ t: "gtok", x: Date.now() + 3000000 }));
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  calls = [];
  downloadText = "{}";
  listFiles = [];
  (globalThis as any).fetch = vi.fn().mockImplementation((url: any, init: any) => {
    calls.push({ url: String(url), init });
    return Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ files: listFiles, id: "g1" }),
      text: () => Promise.resolve(downloadText),
    });
  }) as any;
});
afterEach(() => { vi.restoreAllMocks(); });

describe("a passphrase typed in Settings is checked before it is cached", () => {
  it("checkTypedPassphrase: a typo is « wrong », the real phrase « ok »", async () => {
    localStorage.setItem(VERIFIER_KEY, await makeEncryptionVerifier(GOOD));
    expect(await checkTypedPassphrase("faute-de-frappe")).toBe("wrong");
    expect(await checkTypedPassphrase(GOOD)).toBe("ok");
  });

  it("an install older than the verifier has nothing to check against and stays lenient", async () => {
    expect(await checkTypedPassphrase("anything")).toBe("ok");
  });

  it("« Entrer la phrase » goes through the verified unlock and never caches by itself", async () => {
    localStorage.setItem("cave-settings-tab", "data");
    const trFr = (k: string) => (LANG.fr as any)[k] || k;
    const ctx: Record<string, any> = {
      importModal: true, t: trFr, settingsTab: "data", setSettingsTab: () => {},
      modalOpenTs: { current: 0 },
      data: { tobaccos: [], pipes: [], accessories: [], sessions: [], wishlist: [] },
      tkGet: () => null,
      driveEncryptionEnabled: true,
      drivePassphrase: null,
      saveDriveEncryptionEnabled: vi.fn(),
      setDrivePassphrase: vi.fn(),
      setGdriveStatus: vi.fn(),
      requestDrivePassphrase: vi.fn().mockResolvedValue("faute-de-frappe"),
      unlockDrivePassphrase: vi.fn().mockResolvedValue("wrong"),
    };
    const { container } = renderWithCtx(<CuratorSettingsModal />, ctx);
    const label = trFr("enc_unlock_btn");
    const btn = Array.from(container.ownerDocument.querySelectorAll("button"))
      .find((b) => (b.textContent || "").trim() === label);
    expect(btn, "unlock button present").toBeTruthy();
    fireEvent.click(btn!);
    await waitFor(() => expect(ctx.unlockDrivePassphrase).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(ctx.setGdriveStatus).toHaveBeenCalledWith(trFr("enc_err_wrong_passphrase")));
    expect(ctx.setDrivePassphrase).not.toHaveBeenCalled();
    expect(ctx.requestDrivePassphrase).not.toHaveBeenCalled();
  });
});

describe("the switch is read when the upload happens, not when the save started", () => {
  it("a quiet save in flight while the switch is turned on leaves encrypted", async () => {
    localStorage.setItem("cave-autosave", "1");
    localStorage.setItem("gdrive-auto-fid", "auto1");
    localStorage.setItem("pipe-cellar-v6", JSON.stringify(CELLAR));
    signInGoogle();
    let releaseList: (() => void) | null = null;
    let listSeen = 0;
    (globalThis as any).fetch = vi.fn().mockImplementation((url: any, init: any) => {
      calls.push({ url: String(url), init });
      const resp = {
        ok: true, status: 200,
        json: () => Promise.resolve({ files: [], id: "g1" }),
        text: () => Promise.resolve("{}"),
      };
      const isList = String(url).includes("spaces=appDataFolder") && (!init || !init.method || init.method === "GET");
      if (isList && listSeen++ === 0) {
        return new Promise((res) => { releaseList = () => res(resp); });
      }
      return Promise.resolve(resp);
    }) as any;
    let props: any = makeProps({ driveEncryptionEnabled: false, drivePassphrase: null, autoSaveDrive: true });
    const { result, rerender } = renderHook((p: any) => useGdriveSync(p), { initialProps: props });
    // The save starts while encryption is off…
    await act(async () => { result.current.gdriveSaveQuiet(); });
    await waitFor(() => expect(releaseList).toBeTruthy(), KDF_WAIT);
    // …the user finishes the setup dialog…
    props = { ...props, driveEncryptionEnabled: true, drivePassphrase: GOOD };
    await act(async () => { rerender(props); });
    // …and only then does the listing answer.
    await act(async () => { releaseList!(); });
    await waitFor(async () => expect((await uploadedBodies()).length).toBeGreaterThan(0), KDF_WAIT);
    for (const body of await uploadedBodies()) {
      expect(body, "nothing leaves in clear").not.toContain("Halvorsen Foxtrot");
      expect(isEncryptedEnvelopeJSON(body)).toBe(true);
      expect(await decryptBackup(body, GOOD)).toContain("Halvorsen Foxtrot");
    }
  });

  it("a tab that never learnt of the switch: the quiet save is skipped, the manual one asks for the phrase", async () => {
    // What ANOTHER tab wrote; this instance's React state still says off.
    localStorage.setItem("cave-drive-encryption-enabled", "1");
    localStorage.setItem(VERIFIER_KEY, await makeEncryptionVerifier(GOOD));
    localStorage.setItem("cave-autosave", "1");
    localStorage.setItem("pipe-cellar-v6", JSON.stringify(CELLAR));
    signInGoogle();
    const props = makeProps({
      driveEncryptionEnabled: false,
      drivePassphrase: null,
      setDrivePassphrase: vi.fn(),
      requestDrivePassphrase: vi.fn().mockResolvedValue(null),
    });
    const { result } = renderHook(() => useGdriveSync(props as any));
    act(() => { result.current.gdriveSaveQuiet(); });
    await act(async () => { result.current.gdriveSave("gtok"); });
    await waitFor(() => expect(props.requestDrivePassphrase).toHaveBeenCalledWith("unlock"), KDF_WAIT);
    await new Promise((r) => setTimeout(r, 300));
    expect(await uploadedBodies(), "the prompt was cancelled: nothing is uploaded").toEqual([]);

    // The phrase is given: the save goes out, encrypted.
    props.requestDrivePassphrase.mockResolvedValue(GOOD);
    await act(async () => { result.current.gdriveSave("gtok"); });
    await waitFor(async () => expect((await uploadedBodies()).length).toBe(1), KDF_WAIT);
    const body = (await uploadedBodies())[0]!;
    expect(isEncryptedEnvelopeJSON(body)).toBe(true);
    expect(await decryptBackup(body, GOOD)).toContain("Halvorsen Foxtrot");
  });

  it("control: switch off everywhere, the save is in clear as before", async () => {
    const props = makeProps({ driveEncryptionEnabled: false, drivePassphrase: null });
    const { result } = renderHook(() => useGdriveSync(props as any));
    await act(async () => { result.current.gdriveSave("gtok"); });
    await waitFor(async () => expect((await uploadedBodies()).length).toBe(1), KDF_WAIT);
    expect((await uploadedBodies())[0]).toContain("Halvorsen Foxtrot");
  });
});

describe("the catalogue stream follows the switch", () => {
  it("encryption on: the catalogue is uploaded as an envelope the phrase opens", async () => {
    const props = makeProps({ driveEncryptionEnabled: true, drivePassphrase: GOOD, setDrivePassphrase: vi.fn() });
    const { result } = renderHook(() => useGdriveSync(props as any));
    await act(async () => { await result.current.catalogueCloudSave("gtok"); });
    const bodies = await uploadedBodies();
    expect(bodies.length).toBe(1);
    expect(bodies[0]).not.toContain("A PRIVATE CATALOGUE ROW");
    expect(isEncryptedEnvelopeJSON(bodies[0]!)).toBe(true);
    expect(await decryptBackup(bodies[0]!, GOOD)).toBe(CATALOGUE_CSV);
  });

  it("encryption off: the catalogue is uploaded as the CSV it is", async () => {
    const props = makeProps({ driveEncryptionEnabled: false, drivePassphrase: null });
    const { result } = renderHook(() => useGdriveSync(props as any));
    await act(async () => { await result.current.catalogueCloudSave("gtok"); });
    expect(await uploadedBodies()).toEqual([CATALOGUE_CSV]);
  });

  it("an encrypted catalogue is opened before it is installed", async () => {
    listFiles = [{ id: "c1", name: "t-cellar-catalogue-mine.csv", modifiedTime: "2026-12-24T09:00:00Z", createdTime: "2026-12-24T09:00:00Z" }];
    downloadText = await encryptBackup(CATALOGUE_CSV, GOOD);
    const props = makeProps({ driveEncryptionEnabled: true, drivePassphrase: GOOD, setDrivePassphrase: vi.fn() });
    const { result } = renderHook(() => useGdriveSync(props as any));
    let ok: boolean | undefined;
    await act(async () => { ok = await result.current.catalogueCloudRestore("gtok"); });
    expect(ok).toBe(true);
    expect((catalogueSave as any).mock.calls[0]![0]).toBe(CATALOGUE_CSV);
  });

  it("a catalogue saved in clear is still restored", async () => {
    listFiles = [{ id: "c1", name: "t-cellar-catalogue-mine.csv", modifiedTime: "2026-12-24T09:00:00Z", createdTime: "2026-12-24T09:00:00Z" }];
    downloadText = CATALOGUE_CSV;
    const props = makeProps({ driveEncryptionEnabled: true, drivePassphrase: GOOD, setDrivePassphrase: vi.fn() });
    const { result } = renderHook(() => useGdriveSync(props as any));
    await act(async () => { await result.current.catalogueCloudRestore("gtok"); });
    expect((catalogueSave as any).mock.calls[0]![0]).toBe(CATALOGUE_CSV);
  });
});

describe("turning the switch on re-sends the automatic backup", () => {
  it("the pending sync the switch raises produces an encrypted upload", async () => {
    localStorage.setItem("cave-autosave", "1");
    localStorage.setItem("gdrive-auto-fid", "auto1");
    localStorage.setItem("pipe-cellar-v6", JSON.stringify(CELLAR));
    signInGoogle();
    let props: any = makeProps({ driveEncryptionEnabled: false, drivePassphrase: null, autoSaveDrive: true });
    const { rerender } = renderHook((p: any) => useGdriveSync(p), { initialProps: props });
    await new Promise((r) => setTimeout(r, 200));
    expect(await uploadedBodies(), "nothing pending: nothing sent").toEqual([]);
    // What App does when the setup dialog is confirmed.
    applyEncryptionSwitch(true);
    props = { ...props, driveEncryptionEnabled: true, drivePassphrase: GOOD, pendingSync: true };
    await act(async () => { rerender(props); });
    await waitFor(async () => expect((await uploadedBodies()).length).toBeGreaterThan(0), KDF_WAIT);
    for (const body of await uploadedBodies()) {
      expect(isEncryptedEnvelopeJSON(body)).toBe(true);
      expect(await decryptBackup(body, GOOD)).toContain("Halvorsen Foxtrot");
    }
  });
});

describe("applyEncryptionSwitch", () => {
  it("on: the flag, a pending sync, and the photo-pack records forgotten", () => {
    localStorage.setItem("cave-photo-pack-gdrive", JSON.stringify({ fp: "x", name: "old" }));
    localStorage.setItem("cave-photo-pack-dropbox", JSON.stringify({ fp: "y", name: "old" }));
    localStorage.setItem(VERIFIER_KEY, "kept");
    applyEncryptionSwitch(true);
    expect(localStorage.getItem("cave-drive-encryption-enabled")).toBe("1");
    expect(localStorage.getItem("cave-pending-sync")).toBe("1");
    expect(localStorage.getItem("cave-photo-pack-gdrive")).toBe(null);
    expect(localStorage.getItem("cave-photo-pack-dropbox")).toBe(null);
    expect(localStorage.getItem(VERIFIER_KEY)).toBe("kept");
  });

  it("off: the flag and the verifier go, no sync is asked for", () => {
    localStorage.setItem(VERIFIER_KEY, "stale");
    localStorage.setItem("cave-photo-pack-gdrive", JSON.stringify({ fp: "x", name: "old" }));
    applyEncryptionSwitch(false);
    expect(localStorage.getItem("cave-drive-encryption-enabled")).toBe("0");
    expect(localStorage.getItem(VERIFIER_KEY)).toBe(null);
    expect(localStorage.getItem("cave-photo-pack-gdrive")).toBe(null);
    expect(localStorage.getItem("cave-pending-sync")).toBe(null);
  });
});
