// Two things a cloud restore now tells the picker and the Home, driven
// through the real hook:
//
//   • the file arrived IN CLEAR while backup encryption is switched on here
//     (`unencryptedFile`) — it used to be accepted without a word;
//   • the restore was applied on a device whose auto-save is OFF
//     (`cave-autosave-offer`), so the Home can offer to turn it on.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { useGdriveSync } from "../hooks/useGdriveSync";
import { encryptBackup } from "../utils/cryptoBackup";
import { AUTOSAVE_OFFER_KEY } from "../utils/autoSaveReminder";

vi.setConfig({ testTimeout: 60_000 });

const mockFetch = vi.fn();
const PHRASE = "la-vraie-phrase";
const BACKUP_TEXT = JSON.stringify({
  tobaccos: [{ id: 1, brand: "Brackwater", name: "Duskfall", lots: [] }],
  pipes: [], wishlist: [], accessories: [], sessions: [],
});

function driveProps(overrides: Record<string, any> = {}) {
  return {
    data: { tobaccos: [], pipes: [], wishlist: [], accessories: [], sessions: [] } as any,
    t: (k: string) => k,
    lang: "fr",
    stageImport: vi.fn(),
    setImportModal: vi.fn(),
    setImgLocal: vi.fn(),
    markExported: vi.fn(),
    pendingSync: false,
    setPendingSync: vi.fn(),
    cloudProviderId: "gdrive",
    excludeApiKey: true,
    apiKey: "",
    aiProvider: "anthropic",
    driveEncryptionEnabled: false,
    drivePassphrase: "",
    setDrivePassphrase: vi.fn(),
    promptPassphrase: vi.fn(),
    setPhotoErr: vi.fn(),
    ...overrides,
  };
}

// Arms the newer-cloud-backup banner, taps « Restaurer », and returns once
// the downloaded file has been staged.
async function restoreFromBanner(fileText: string, overrides: Record<string, any> = {}) {
  vi.useFakeTimers();
  localStorage.setItem("cave-autosave", "1");
  localStorage.setItem("cave-autosave-ts", String(Date.now() - 3 * 86400000));
  sessionStorage.setItem("gdrive-tk", JSON.stringify({ t: "tok", x: Date.now() + 3600000 }));
  const newerIso = new Date(Date.now() - 3600000).toISOString();
  mockFetch.mockResolvedValueOnce({
    ok: true, status: 200,
    json: () => Promise.resolve({
      files: [{ id: "remote-file-id", name: "cave-tabac-x-t1-p0-w0-a0-j0.json", modifiedTime: newerIso }],
    }),
  });
  mockFetch.mockResolvedValueOnce({ ok: true, status: 200, text: () => Promise.resolve(fileText) });
  const stageImport = vi.fn();
  const { result } = renderHook(() => useGdriveSync(driveProps({ stageImport, ...overrides }) as any));
  await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
  expect(result.current.cloudNewerBackup, "the banner must be armed").not.toBeNull();
  await act(async () => { result.current.restoreCloudNewerBackup(); });
  await act(async () => { await vi.advanceTimersByTimeAsync(100); });
  vi.useRealTimers();
  // Decrypting is real key derivation: wait for it on the real clock.
  await waitFor(() => expect(stageImport).toHaveBeenCalled(), { timeout: 30_000 });
  return { result, stageImport, options: stageImport.mock.calls[0]![2] as Record<string, any> };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockFetch.mockReset();
  localStorage.clear();
  sessionStorage.clear();
  (globalThis as any).fetch = mockFetch;
});
afterEach(() => { vi.useRealTimers(); localStorage.clear(); sessionStorage.clear(); });

describe("a cloud file in clear while encryption is on is flagged to the picker", () => {
  it("encryption on, file in clear: flagged", async () => {
    localStorage.setItem("cave-drive-encryption-enabled", "1");
    const { options } = await restoreFromBanner(BACKUP_TEXT, { driveEncryptionEnabled: true, drivePassphrase: PHRASE });
    expect(options.unencryptedFile).toBe(true);
  });

  it("encryption off, file in clear: the ordinary case, not flagged", async () => {
    const { options } = await restoreFromBanner(BACKUP_TEXT);
    expect(options.unencryptedFile).toBe(false);
  });

  it("encryption on, file encrypted: not flagged", async () => {
    localStorage.setItem("cave-drive-encryption-enabled", "1");
    const envelope = await encryptBackup(BACKUP_TEXT, PHRASE);
    const { options } = await restoreFromBanner(envelope, { driveEncryptionEnabled: true, drivePassphrase: PHRASE });
    expect(options.unencryptedFile).toBe(false);
  });
});

describe("a restore applied with auto-save off raises the offer to turn it on", () => {
  it("auto-save off when the restore lands: the offer is recorded", async () => {
    const { options } = await restoreFromBanner(BACKUP_TEXT);
    localStorage.setItem("cave-autosave", "0");
    expect(localStorage.getItem(AUTOSAVE_OFFER_KEY), "nothing before the import is applied").toBeNull();
    await act(async () => { options.onApplied("merge"); });
    expect(localStorage.getItem(AUTOSAVE_OFFER_KEY)).toBe("1");
  });

  it("auto-save on: nothing to offer", async () => {
    const { options } = await restoreFromBanner(BACKUP_TEXT);
    await act(async () => { options.onApplied("merge"); });
    expect(localStorage.getItem(AUTOSAVE_OFFER_KEY)).toBeNull();
  });
});
