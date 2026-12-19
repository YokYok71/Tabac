/**
 * THE OPTIONAL ENCRYPTION OF CLOUD BACKUPS, AT THE WIRING LEVEL.
 *
 * `cryptoBackup.test.ts` covers the PURE module — `encryptBackup`,
 * `verifyPassphrase`, `makeEncryptionVerifier` — and covers it well. What
 * nothing covered was the place where those functions are CALLED: MEASURED,
 * the word « encrypt » did not appear a single time in the 145 cases of
 * `useGdriveSync.test.ts`. It is the shape this repository keeps paying for —
 * `chooseAutoSaveTarget`, `reDeductRestoredSessions`, `findParityGaps`: a rule
 * proven where it is DEFINED and not guarded where it is CALLED.
 *
 * Here the consequence is the worst this application can produce. The
 * passphrase lives only in MEMORY (never persisted, deliberately), so it is
 * lost on every reload; the next manual backup asks for it again. Without the
 * check against the verifier stored at activation time, **a typo encrypts the
 * backup under a passphrase the user does not know** — permanently unreadable
 * — and `markExported()` fires anyway, which disarms the « you have not backed
 * up » reminder for 30 days. Probed: neutralising this check leaves **5788
 * tests green**.
 *
 * WHAT IS PINNED HERE IS THE WIRING, NOT THE CRYPTO. The assertions bear on
 * what goes out on the network (an envelope, plaintext, or nothing), because
 * that is the only thing the user experiences.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { useGdriveSync } from "../hooks/useGdriveSync";
import { makeEncryptionVerifier, isEncryptedEnvelopeJSON } from "../utils/cryptoBackup";
import { INIT } from "../constants";
import { imgCache } from "../utils/imgCache.ts";

// THE WAITS ARE SIZED FOR PBKDF2, NOT FOR THE DEFAULT 1 s. Every encrypted
// case derives a key with 600 000 PBKDF2-SHA256 iterations (cryptoBackup.ts)
// — some twice or three times (verifier, passphrase check, payload; the photo
// pack and the auto file). MEASURED idle: the photo-pack case took 761 ms of a
// 1000 ms waitFor default; under 8 busy processes on 4 cores the file failed
// 5 runs out of 5, and a timed-out case's upload, still in flight, landed in
// the NEXT case's `calls` and failed it too (« une invite ANNULÉE » in 58 ms).
// waitFor still returns the moment its condition holds, so a fast machine
// pays nothing; only a slow one is given the time the crypto really costs.
const KDF_WAIT = { timeout: 20_000 };
vi.setConfig({ testTimeout: 30_000 });

vi.mock("../utils/imgCache.ts", () => ({
  imgCache: {
    get: vi.fn().mockResolvedValue(null),
    put: vi.fn().mockResolvedValue(undefined),
    open: vi.fn(),
  },
}));

const VERIFIER_KEY = "cave-drive-enc-verifier";

/** What actually goes out on the wire.
 *
 * MEASURED rather than assumed: the body of a Drive upload is a `FormData`
 * whose `file` part is a Blob, NOT a string. A first version filtered on
 * `typeof body === "string"` and therefore never found anything — six red
 * cases accusing the code when the fault lay with the reader. Dumping the DOM
 * once costs thirty seconds and saves two blind fixes. */
async function uploadedBodies(calls: Array<{ url: string; init: any }>): Promise<string[]> {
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

function makeProps(overrides: Record<string, any> = {}) {
  return {
    data: { ...INIT, tobaccos: [{ id: 1, name: "Halvorsen Foxtrot", brand: "Halvorsen", lots: [] }] },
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

let calls: Array<{ url: string; init: any }>;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  calls = [];
  (globalThis as any).fetch = vi.fn().mockImplementation((url: any, init: any) => {
    calls.push({ url: String(url), init });
    return Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ files: [], id: "g1" }),
      text: () => Promise.resolve("{}"),
    });
  }) as any;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("encrypted manual backup — the wiring", () => {
  it("NON-VACUITY: without encryption, what goes out is readable plain text", async () => {
    // The control case. Without it, every case below could pass because
    // NOTHING ever goes out, and the file would prove nothing.
    const props = makeProps({ driveEncryptionEnabled: false });
    const { result } = renderHook(() => useGdriveSync(props as any));
    await act(async () => { result.current.gdriveSave("gtok"); });
    await waitFor(async () => expect((await uploadedBodies(calls)).length).toBeGreaterThan(0), KDF_WAIT);
    const body = (await uploadedBodies(calls)).join("");
    expect(body).toContain("Halvorsen Foxtrot");
    expect(isEncryptedEnvelopeJSON(body.slice(body.indexOf("{")))).toBe(false);
  });

  it("encryption on + passphrase in memory: an ENVELOPE goes out, never the cellar in clear", async () => {
    const props = makeProps({
      driveEncryptionEnabled: true,
      drivePassphrase: "correcte-horse-battery",
      setDrivePassphrase: vi.fn(),
    });
    const { result } = renderHook(() => useGdriveSync(props as any));
    await act(async () => { result.current.gdriveSave("gtok"); });
    await waitFor(async () => expect((await uploadedBodies(calls)).length).toBeGreaterThan(0), KDF_WAIT);
    const body = (await uploadedBodies(calls)).join("");
    // What matters to the user: their tobacco's name is not on the wire.
    expect(body).not.toContain("Halvorsen Foxtrot");
    expect(body).toContain("_encrypted");
  });

  it("THE DEFECT: a typed passphrase that does NOT match the check value is refused, nothing goes out", async () => {
    // The probe that motivated this file. Without the check, this backup goes
    // out encrypted under « faute-de-frappe » (typo) and is never readable
    // again.
    const marker = await makeEncryptionVerifier("la-vraie-phrase");
    localStorage.setItem(VERIFIER_KEY, marker);
    const setDrivePassphrase = vi.fn();
    const props = makeProps({
      driveEncryptionEnabled: true,
      drivePassphrase: null,
      setDrivePassphrase,
      requestDrivePassphrase: vi.fn().mockResolvedValue("faute-de-frappe"),
    });
    const { result } = renderHook(() => useGdriveSync(props as any));
    await act(async () => { result.current.gdriveSave("gtok"); });
    // We wait for the FINAL status, not « a status ». `st_connecting` is set
    // early and satisfies a `toBeTruthy()` — a first version stopped there
    // and read the transient message.
    await waitFor(() =>
      expect(String(result.current.gdriveStatus)).toContain("enc_err_wrong_passphrase"),
      KDF_WAIT,
    );
    // NOTHING is uploaded — neither in plaintext nor encrypted under the wrong passphrase.
    expect(await uploadedBodies(calls)).toEqual([]);
    // And the wrong passphrase is not cached: keeping it would make every
    // later backup of the session fail as well.
    expect(setDrivePassphrase).not.toHaveBeenCalled();
  });

  it("a typed passphrase that MATCHES the check value goes through, and is cached", async () => {
    // The counter-case: an over-strict guard that refused everything would
    // satisfy the previous case on its own.
    const marker = await makeEncryptionVerifier("la-vraie-phrase");
    localStorage.setItem(VERIFIER_KEY, marker);
    const setDrivePassphrase = vi.fn();
    const props = makeProps({
      driveEncryptionEnabled: true,
      drivePassphrase: null,
      setDrivePassphrase,
      requestDrivePassphrase: vi.fn().mockResolvedValue("la-vraie-phrase"),
    });
    const { result } = renderHook(() => useGdriveSync(props as any));
    await act(async () => { result.current.gdriveSave("gtok"); });
    await waitFor(async () => expect((await uploadedBodies(calls)).length).toBeGreaterThan(0), KDF_WAIT);
    expect((await uploadedBodies(calls)).join("")).toContain("_encrypted");
    expect(setDrivePassphrase).toHaveBeenCalledWith("la-vraie-phrase");
  });

  it("a LEGACY user with no check value keeps the lenient behaviour", async () => {
    // The half that prevents « hardening » the guard by locking out the
    // installs that predate the verifier: without a marker there is nothing to
    // compare, and refusing by default would deprive them of any backup.
    expect(localStorage.getItem(VERIFIER_KEY)).toBeNull();
    const props = makeProps({
      driveEncryptionEnabled: true,
      drivePassphrase: null,
      setDrivePassphrase: vi.fn(),
      requestDrivePassphrase: vi.fn().mockResolvedValue("une-phrase-quelconque"),
    });
    const { result } = renderHook(() => useGdriveSync(props as any));
    await act(async () => { result.current.gdriveSave("gtok"); });
    await waitFor(async () => expect((await uploadedBodies(calls)).length).toBeGreaterThan(0), KDF_WAIT);
    expect((await uploadedBodies(calls)).join("")).toContain("_encrypted");
  });

  it("a CANCELLED prompt uploads nothing", async () => {
    const props = makeProps({
      driveEncryptionEnabled: true,
      drivePassphrase: null,
      setDrivePassphrase: vi.fn(),
      requestDrivePassphrase: vi.fn().mockResolvedValue(null),
    });
    const { result } = renderHook(() => useGdriveSync(props as any));
    await act(async () => { result.current.gdriveSave("gtok"); });
    // THIS CASE AWAITED `toBeTruthy()`, AND THE MEASUREMENT HALF-CORRECTS THE
    // REPORT — both halves are worth writing down.
    //
    // The WEAKNESS is real: `st_connecting` is set as the FIRST statement of
    // `gdriveSave`, before the token, before `cloud.list`, before the
    // encryption, so this `waitFor` returned immediately and waited for
    // nothing at all — it is the trap the comment three cases above
    // describes, written twice in this file and applied only once.
    //
    // But the case WAS NOT HOLLOW, and I VERIFIED it rather than inferred it:
    // under a probe that makes a cancelled prompt fall back to `return
    // plaintext` — the whole cellar in plaintext on Drive — the old version
    // already went red (`expected [ Array(1) ] to deeply equal []`), because
    // the cancelled path is entirely microtasks and the `await act(async …)`
    // drains them all. The `toEqual([])` was therefore measuring a moment
    // when the upload had indeed taken place.
    //
    // The fix is kept for what it REALLY brings: the assertion no longer
    // depends on how deep `act` drains. The day this path goes through a
    // network round trip, the original version silently becomes hollow;
    // this one cannot.
    await waitFor(() =>
      expect(String(result.current.gdriveStatus)).toContain("enc_err_cancelled"),
      KDF_WAIT,
    );
    expect(await uploadedBodies(calls)).toEqual([]);
  });
});

describe("encrypted AUTO backup — never a leak in clear", () => {
  /** The auto-save reads its snapshot from `localStorage[SK]`, NOT from the
   *  prop, and takes its token from the cache — hence these two primers. */
  function amorcerAutoSave() {
    localStorage.setItem("cave-autosave", "1");
    sessionStorage.setItem("gdrive-tk", JSON.stringify({ t: "quiet-token", x: Date.now() + 3600000 }));
    localStorage.setItem(
      "pipe-cellar-v6",
      JSON.stringify({ ...INIT, tobaccos: [{ id: 1, name: "Halvorsen Foxtrot", brand: "Halvorsen", lots: [] }] }),
    );
  }

  /** THE HALF THAT MAKES THE NEGATIVE ASSERTION NON-HOLLOW. `gdriveSaveQuiet`
   *  reaches the network only after `gatherLocalImages` AND
   *  `maybeEncryptPayloadQuiet`, i.e. several microtasks after the call: an
   *  immediate `expect(...).toEqual([])` would pass with the guard DELETED. The
   *  neighbouring file has already paid for exactly that. It is the POSITIVE
   *  case below that proves this delay is enough — a negative assertion is only
   *  worth as much as its positive control. */
  async function laisserRetomber() {
    await act(async () => {
      for (let i = 0; i < 8; i++) await Promise.resolve();
      await new Promise((r) => setTimeout(r, 0));
    });
  }

  it("encryption on + passphrase absent: the auto-save uploads NOTHING", async () => {
    // The consequence if this gave way: the cellar goes to the cloud in
    // plaintext while the user believes their backups are encrypted, silently
    // and on every change.
    //
    // TWO LAYERS close this path, and that is not a reading of the code but a
    // MEASUREMENT — three probes, two of them GREEN, which is precisely what
    // establishes it:
    //   · removing the early exit of `gdriveSaveQuiet`
    //     (`driveEncryptionEnabled && !drivePassphrase`) alone → 8 green;
    //   · making `maybeEncryptPayloadQuiet` return the plaintext when the
    //     passphrase is missing (the `!drivePassphrase` branch; it was
    //     `maybeEncryptQuiet`, merged into it for CodeQL alert #24) alone →
    //     8 green (redone in build 58 on the new shape: 10 green out of 10,
    //     both → red);
    //   · removing BOTH → this case goes red, the cellar goes out in plaintext.
    // A green probe is therefore not the sign of a hollow test here: it is the
    // absorbing layer showing itself. This case pins the RESULT on the wire,
    // so it holds whichever of the two a refactor removes — and it will go red
    // the day someone removes both while believing they are simplifying one.
    amorcerAutoSave();
    const props = makeProps({
      driveEncryptionEnabled: true,
      drivePassphrase: null,
      pendingSync: true,
    });
    const { result } = renderHook(() => useGdriveSync(props as any));
    act(() => { result.current.gdriveSaveQuiet(); });
    await laisserRetomber();
    expect(await uploadedBodies(calls)).toEqual([]);
    const tout = calls.map((c) => (c.init && c.init.body) || "").join("");
    expect(tout).not.toContain("Halvorsen Foxtrot");
  });

  it("encryption on + passphrase in memory: the auto-save uploads an envelope", async () => {
    // The counter-case of the previous one: without it, « uploads nothing »
    // would be satisfied by an auto-save that never works.
    amorcerAutoSave();
    const props = makeProps({
      driveEncryptionEnabled: true,
      drivePassphrase: "correcte-horse-battery",
      pendingSync: true,
    });
    const { result } = renderHook(() => useGdriveSync(props as any));
    act(() => { result.current.gdriveSaveQuiet(); });
    await laisserRetomber();
    await waitFor(async () => expect((await uploadedBodies(calls)).length).toBeGreaterThan(0), KDF_WAIT);
    const body = (await uploadedBodies(calls)).join("");
    expect(body).toContain("_encrypted");
    expect(body).not.toContain("Halvorsen Foxtrot");
  });
});

// Build 54 — the photos travel in a separate PACK. It must be encrypted exactly
// like the auto file: a photo is personal data too.
describe("the photo bundle (build 54) — encrypted like the backup", () => {
  const PHOTO = "data:image/jpeg;base64,U0VDUkVUUEhPVE8=";
  function amorcer() {
    localStorage.setItem("cave-autosave", "1");
    sessionStorage.setItem("gdrive-tk", JSON.stringify({ t: "quiet-token", x: Date.now() + 3600000 }));
    localStorage.setItem("pipe-cellar-v6", JSON.stringify({
      ...INIT,
      tobaccos: [{ id: 1, name: "Halvorsen Foxtrot", brand: "Halvorsen", imageUrl: "local-photo-1", lots: [] }],
    }));
    (imgCache.get as any).mockImplementation((k: string) => Promise.resolve(k === "local-photo-1" ? PHOTO : null));
  }
  async function deuxEnvois(props: any) {
    const { result } = renderHook(() => useGdriveSync(props as any));
    act(() => { result.current.gdriveSaveQuiet(); });
    await waitFor(async () => expect((await uploadedBodies(calls)).length).toBe(2), KDF_WAIT);
    return uploadedBodies(calls);
  }

  it("NON-VACUITY: without encryption, the photo goes in the bundle and NOT in the auto file", async () => {
    amorcer();
    const [pack, auto] = await deuxEnvois(makeProps({ pendingSync: true }));
    expect(pack, "the bundle carries the photo").toContain(PHOTO);
    expect(auto, "the auto file no longer carries it").not.toContain(PHOTO);
    expect(auto).toContain("_photoPack");
  });

  it("encryption on + passphrase in memory: the bundle AND the auto file go out as envelopes", async () => {
    amorcer();
    const bodies = await deuxEnvois(makeProps({
      driveEncryptionEnabled: true, drivePassphrase: "correcte-horse-battery", pendingSync: true,
    }));
    for (const b of bodies) {
      expect(b).toContain("_encrypted");
      expect(b).not.toContain(PHOTO);
      expect(b).not.toContain("Halvorsen Foxtrot");
    }
  });
});
