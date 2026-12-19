// « THE SERVER REFUSES » IS NOT « YOUR SESSION HAS EXPIRED ».
//
// MEASURED by driving the real `useGdriveSync` with a provider refusal:
//
//   refusal                      status shown          token
//   403 Drive quota full         « st_connecting »     DISCARDED
//   403 genuine auth             « st_connecting »     DISCARDED
//   500 server side              « err_prefix: Internal Error »  kept
//
// The two 403s are indistinguishable to the code, which looks only at `code`.
// Yet Google puts the discriminant in `error.errors[].reason`:
// `storageQuotaExceeded` for a full Drive, `insufficientPermissions` for a
// real authorisation problem.
//
// What the confusion costs: a full Drive makes a VALID token get DISCARDED,
// then re-runs an authentication — on iOS standalone that is a full OAuth
// redirect, so the user goes back through Google, in a loop, for a problem
// that has nothing to do with their session. And they are never told their
// Drive is full. It is the failure shape this repository records most often:
// sending the user to the wrong remedy.
//
// Drive's free quota is shared with Gmail and Photos, so filling it up is
// ordinary.

import { describe, it, expect } from "vitest";
import { cloudRefusalKind, isAuthRefusal } from "../utils/gdriveApi.ts";

describe("cloudRefusalKind — telling apart what the provider objects to", () => {
  it("Drive full: quota, not auth", () => {
    const e = { code: 403, message: "The user's Drive storage quota has been exceeded.",
      errors: [{ reason: "storageQuotaExceeded", domain: "global" }] };
    expect(cloudRefusalKind(e)).toBe("quota");
    expect(isAuthRefusal(e), "a full Drive would get the token thrown away").toBe(false);
  });

  it("project quota exceeded: quota too", () => {
    expect(cloudRefusalKind({ code: 403, errors: [{ reason: "quotaExceeded" }] })).toBe("quota");
  });

  it("too many requests: rate, not auth", () => {
    for (const reason of ["rateLimitExceeded", "userRateLimitExceeded"]) {
      const e = { code: 403, errors: [{ reason }] };
      expect(cloudRefusalKind(e), reason).toBe("rate");
      expect(isAuthRefusal(e), reason + " would get the token thrown away").toBe(false);
    }
  });

  it("a genuine authorisation 403: auth", () => {
    const e = { code: 403, message: "Insufficient Permission",
      errors: [{ reason: "insufficientPermissions" }] };
    expect(cloudRefusalKind(e)).toBe("auth");
    expect(isAuthRefusal(e)).toBe(true);
  });

  it("401: auth, with or without a reason", () => {
    // The HISTORICAL behaviour, which must not move: a 401 is a token
    // expiry, full stop.
    expect(isAuthRefusal({ code: 401, message: "Unauthorized" })).toBe(true);
    expect(isAuthRefusal({ code: 401, errors: [{ reason: "authError" }] })).toBe(true);
  });

  it("a 403 WITHOUT a usable reason stays auth — the default does not change", () => {
    // The point that makes this change safe: we reclassify ONLY what we can
    // name. Everything else keeps exactly the old behaviour.
    expect(isAuthRefusal({ code: 403, message: "Forbidden" })).toBe(true);
    expect(isAuthRefusal({ code: 403, errors: [] })).toBe(true);
    expect(isAuthRefusal({ code: 403, errors: [{ reason: "somethingNew" }] })).toBe(true);
  });

  it("Dropbox: out of space, and writing too often", () => {
    // `dropboxProvider` normalises to `{code: <HTTP status>, message: "Dropbox: " + summary}`,
    // so the discriminant is in the MESSAGE.
    expect(cloudRefusalKind({ code: 507, message: "Dropbox: path/insufficient_space/.." })).toBe("quota");
    expect(cloudRefusalKind({ code: 429, message: "Dropbox: too_many_write_operations/..." })).toBe("rate");
  });

  it("a 5xx or a network error stays « other » — neither auth nor quota", () => {
    expect(cloudRefusalKind({ code: 500, message: "Internal Error" })).toBe("other");
    expect(cloudRefusalKind({ code: 404, message: "File not found" })).toBe("other");
    expect(isAuthRefusal({ code: 500 })).toBe(false);
  });

  it("survives absurd input without throwing", () => {
    // The input comes from the network: it can be anything.
    for (const junk of [null, undefined, 0, "", "nope", [], {}, { errors: "not an array" },
                        { code: "403" }, { errors: [null] }, { errors: [{ reason: 42 }] }]) {
      expect(() => cloudRefusalKind(junk as any)).not.toThrow();
      expect(() => isAuthRefusal(junk as any)).not.toThrow();
    }
    expect(cloudRefusalKind(null as any)).toBe("other");
    // A forged key must not resolve on Object.prototype.
    expect(cloudRefusalKind({ code: 403, errors: [{ reason: "__proto__" }] })).toBe("auth");
  });

  it("the code takes precedence over a message that MENTIONS a keyword", () => {
    // Counterweight: a blend named « insufficient_space » in an unrelated
    // error message must not be read as a quota. The Dropbox marker is
    // accepted only on the statuses Dropbox uses for it.
    expect(cloudRefusalKind({ code: 401, message: "Dropbox: insufficient_space" })).toBe("auth");
    expect(cloudRefusalKind({ code: 500, message: "too_many_write_operations" })).toBe("other");
  });
});

// ── THE WIRING, which is what rots ──────────────────────────────────────────
//
// The pure classifier guarantees nothing on its own: it is the most repeated
// lesson of this repository (`chooseAutoSaveTarget` had its own suite and its
// CALL was covered by nothing). These cases therefore drive the real
// `useGdriveSync`.

import { renderHook, act, waitFor } from "@testing-library/react";
import { vi as _vi, beforeEach as _beforeEach } from "vitest";
import { useGdriveSync } from "../hooks/useGdriveSync.ts";
import { LANGUAGES } from "../i18n/languages.ts";
import { translate } from "../i18n.ts";

describe("a NON-auth refusal keeps the token and says what is wrong", () => {
  const t = (k: string) => translate("fr", k);
  // `cloudProviderId` is a PROP, not a storage key: writing
  // `cave-cloud-provider` here routes nothing (App.tsx reads the key and
  // passes the prop). Setting it explicitly is what makes the Dropbox case
  // really Dropbox — without it, it measured Drive while believing otherwise.
  const props = (provider?: "gdrive" | "dropbox") => ({
    cloudProviderId: provider || "gdrive",
    data: { tobaccos: [], pipes: [], accessories: [], sessions: [], wishlist: [] },
    t, lang: "fr", setSaveError: _vi.fn(), setSaveWarn: _vi.fn(),
    stageImport: _vi.fn(), pendingSync: false, setPendingSync: _vi.fn(),
    markExported: _vi.fn(), imgLocal: {}, setImgLocal: _vi.fn(),
    setImportModal: _vi.fn(), setSettingsTab: _vi.fn(), setPhotoErr: _vi.fn(),
  });

  _beforeEach(() => {
    localStorage.clear(); sessionStorage.clear();
    localStorage.setItem("gdrive-tk", JSON.stringify({ t: "tok", x: Date.now() + 3600e3 }));
  });

  async function save(uploadErr: any) {
    (globalThis as any).fetch = _vi.fn()
      .mockResolvedValueOnce({ json: async () => ({ files: [] }) })
      .mockResolvedValue({ json: async () => uploadErr });
    const { result } = renderHook(() => useGdriveSync(props() as any));
    act(() => { (result.current as any).gdriveSave("tok"); });
    await waitFor(() => expect((result.current as any).gdriveStatus).toMatch(/plein|refuse|Erreur/i),
      { timeout: 4000 }).catch(() => {});
    return result;
  }

  it("Drive full: the token SURVIVES and the screen names the real problem", async () => {
    const r = await save({ error: { code: 403, errors: [{ reason: "storageQuotaExceeded" }],
      message: "The user's Drive storage quota has been exceeded." } });
    expect(localStorage.getItem("gdrive-tk"),
      "a VALID token was thrown away — on iOS that restarts an OAuth redirect").not.toBeNull();
    const st = String((r.current as any).gdriveStatus);
    expect(st, "the screen does not say the storage is full: « " + st + " »").toMatch(/plein/i);
    expect(st, "the provider's English prose was passed through as is")
      .not.toMatch(/storage quota has been exceeded/i);
  }, 30000);

  it("a genuine authorisation 403: the token is thrown away, as before", async () => {
    // The counterweight. Without it, a guard that refused ALL reclassification
    // would pass the case above while breaking re-authentication, which is
    // the ordinary path of an expired token.
    await save({ error: { code: 403, errors: [{ reason: "insufficientPermissions" }],
      message: "Insufficient Permission" } });
    await waitFor(() => expect(localStorage.getItem("gdrive-tk")).toBeNull(), { timeout: 4000 });
  }, 30000);

  it("both messages exist in all six languages and do not render their key", () => {
    for (const l of LANGUAGES) {
      for (const k of ["err_cloud_full", "err_cloud_rate"]) {
        const v = translate(l.code, k);
        expect(v, l.code + " lacks " + k).not.toBe(k);
        expect(String(v).length, l.code + "/" + k + " is empty").toBeGreaterThan(10);
      }
    }
  });

  // DROPBOX IS THE OTHER HALF, and it had been left to the classifier alone.
  // The four cases above all pin `cave-cloud-provider: "gdrive"`, so the
  // end-to-end behaviour on the Dropbox side was verified by nothing —
  // exactly the kind of gap this file exists to close (a pure function
  // tested, its CALL covered by nobody). Yet the path is DIFFERENT:
  // `dropboxProvider` reads `r.text()` then JSON.parse where Drive reads
  // `r.json()`, and it normalises by recycling the HTTP status into
  // `error.code`, so a 507 looks like no Drive code at all.
  async function dbxSave(status: number, summary: string) {
    localStorage.setItem("dropbox-tk", JSON.stringify({ t: "dtok", x: Date.now() + 3600e3 }));
    localStorage.setItem("dropbox-rt", "refresh");
    (globalThis as any).fetch = _vi.fn().mockImplementation((url: any) => {
      if (String(url).indexOf("list_folder") >= 0) {
        return Promise.resolve({ ok: true, status: 200,
          text: async () => JSON.stringify({ entries: [] }) });
      }
      return Promise.resolve({ ok: false, status: status,
        text: async () => JSON.stringify({ error_summary: summary }) });
    });
    const { result } = renderHook(() => useGdriveSync(props("dropbox") as any));
    act(() => { (result.current as any).gdriveSave("dtok"); });
    await waitFor(() => expect(String((result.current as any).gdriveStatus))
      .toMatch(/Erreur/i), { timeout: 6000 }).catch(() => {});
    return result;
  }

  it("Dropbox full: the token SURVIVES and the screen names the storage", async () => {
    const r = await dbxSave(507, "path/insufficient_space/...");
    expect(localStorage.getItem("dropbox-tk"),
      "a valid Dropbox token was thrown away over a full disk").not.toBeNull();
    expect(localStorage.getItem("dropbox-rt"),
      "the refresh token was thrown away — silent reconnection is dead").not.toBeNull();
    const st = String((r.current as any).gdriveStatus);
    // Compared against the dictionary VALUE, not a word: a rewording of the
    // message stays true, a wrong message does not.
    expect(st, "the screen does not say the storage is full: « " + st + " »")
      .toContain(t("err_cloud_full"));
    expect(st, "the provider's English prose was passed through as is")
      .not.toMatch(/insufficient_space/i);
  }, 30000);

  it("Dropbox writes too fast: rate, token kept, message translated", async () => {
    // `dbxUpload` retries ONCE on a 429 after a 600 ms wait, so this case
    // goes through that retry too; what is pinned here is what the user sees
    // once the retry is exhausted.
    const r = await dbxSave(429, "too_many_write_operations/...");
    expect(localStorage.getItem("dropbox-tk"),
      "a valid token was thrown away over rate limiting").not.toBeNull();
    const st = String((r.current as any).gdriveStatus);
    expect(st, "the screen does not say writes are too frequent: « " + st + " »")
      .toContain(t("err_cloud_rate"));
    expect(st).not.toMatch(/too_many_write_operations/i);
  }, 30000);

  it("Dropbox, a genuine 401: the token is thrown away, as before", async () => {
    // The counterweight on the Dropbox side: without it, a guard that refused
    // ALL reclassification would pass the two cases above while breaking
    // re-authentication.
    await dbxSave(401, "invalid_access_token/...");
    await waitFor(() => expect(localStorage.getItem("dropbox-tk")).toBeNull(), { timeout: 6000 });
  }, 30000);

  it("the eight refusal sites go through isAuthRefusal, not the raw code", async () => {
    // Source-level: what rots is a site that falls back to `code === 403`.
    const src = (await import("node:fs")).readFileSync("src/hooks/useGdriveSync.ts", "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/[^\n]*/g, "$1 ");
    expect((src.match(/isAuthRefusal\(/g) || []).length,
      "fewer than eight sites go through the classifier").toBeGreaterThanOrEqual(8);
    expect(src, "a site still compares the raw code")
      .not.toMatch(/error\.code === 401 \|\| \w+\.error\.code === 403/);
  });
});
