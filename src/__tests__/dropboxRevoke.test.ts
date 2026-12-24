// « Déconnecter Dropbox » and the factory reset used to erase the tokens from
// the device and nothing else: the long-lived refresh token stayed valid at
// Dropbox (security audit, 24 Dec 2026). See dbxRevokeAndClear.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { dbxRevokeAndClear } from "../hooks/useDropboxAuth";
import { stripOAuthReturn } from "../utils/dropboxAuthCore";
import { recordOAuthEvent, readOAuthEvent } from "../utils/oauthDiag";
import { renderHook, act, waitFor } from "@testing-library/react";
import { useGdriveSync } from "../hooks/useGdriveSync";
import { INIT } from "../constants";

type Call = { url: string; init: any };
let calls: Call[];

function mockFetch(answer: (url: string) => any) {
  (globalThis as any).fetch = vi.fn().mockImplementation((url: any, init: any) => {
    calls.push({ url: String(url), init });
    const a = answer(String(url));
    if (a instanceof Error) return Promise.reject(a);
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(a) });
  }) as any;
}

beforeEach(() => { localStorage.clear(); calls = []; });
afterEach(() => { vi.restoreAllMocks(); });

describe("dbxRevokeAndClear", () => {
  it("a live access token: the device forgets it at once and Dropbox is told to disable it", async () => {
    localStorage.setItem("dropbox-tk", JSON.stringify({ t: "live-access", x: Date.now() + 600000 }));
    localStorage.setItem("dropbox-rt", "refresh-1");
    mockFetch(() => ({}));
    const done = dbxRevokeAndClear();
    // Synchronously, before any answer.
    expect(localStorage.getItem("dropbox-tk")).toBe(null);
    expect(localStorage.getItem("dropbox-rt")).toBe(null);
    await done;
    expect(calls.length).toBe(1);
    expect(calls[0]!.url).toBe("https://api.dropboxapi.com/2/auth/token/revoke");
    expect(calls[0]!.init.method).toBe("POST");
    expect(calls[0]!.init.headers.Authorization).toBe("Bearer live-access");
  });

  it("an expired access token is renewed once for the call, and never stored again", async () => {
    localStorage.setItem("dropbox-tk", JSON.stringify({ t: "stale", x: Date.now() - 1000 }));
    localStorage.setItem("dropbox-rt", "refresh-1");
    mockFetch((url) => (url.indexOf("/oauth2/token") >= 0 ? { access_token: "renewed", expires_in: 14400 } : {}));
    await dbxRevokeAndClear();
    expect(calls.map((c) => c.url)).toEqual([
      "https://api.dropboxapi.com/oauth2/token",
      "https://api.dropboxapi.com/2/auth/token/revoke",
    ]);
    expect(String(calls[0]!.init.body)).toContain("refresh_token=refresh-1");
    expect(calls[1]!.init.headers.Authorization).toBe("Bearer renewed");
    expect(localStorage.getItem("dropbox-tk")).toBe(null);
    expect(localStorage.getItem("dropbox-rt")).toBe(null);
  });

  it("nothing to revoke: no request at all", async () => {
    mockFetch(() => ({}));
    await dbxRevokeAndClear();
    expect(calls).toEqual([]);
  });

  it("offline: the device is still signed out and nothing is thrown", async () => {
    localStorage.setItem("dropbox-tk", JSON.stringify({ t: "live-access", x: Date.now() + 600000 }));
    localStorage.setItem("dropbox-rt", "refresh-1");
    mockFetch(() => new Error("network down"));
    await expect(dbxRevokeAndClear()).resolves.toBeUndefined();
    expect(localStorage.getItem("dropbox-tk")).toBe(null);
    expect(localStorage.getItem("dropbox-rt")).toBe(null);
  });

  it("a renewal that Dropbox refuses: no revoke call, no throw", async () => {
    localStorage.setItem("dropbox-rt", "refresh-1");
    mockFetch(() => ({ error: "invalid_grant" }));
    await dbxRevokeAndClear();
    expect(calls.length).toBe(1);
    expect(localStorage.getItem("dropbox-rt")).toBe(null);
  });
});

describe("stripOAuthReturn", () => {
  it("removes code and state and keeps the rest", () => {
    expect(stripOAuthReturn("?code=abc&state=xyz")).toBe("");
    expect(stripOAuthReturn("?lang=de&code=abc&state=xyz")).toBe("?lang=de");
  });
  it("leaves a query string that is not an OAuth return alone", () => {
    expect(stripOAuthReturn("")).toBe(null);
    expect(stripOAuthReturn("?code=abc")).toBe(null);
    expect(stripOAuthReturn("?lang=de")).toBe(null);
  });
});

describe("the OAuth diagnostic entry is bounded", () => {
  it("a long error text from the address bar is cut", () => {
    recordOAuthEvent("return-error", "x".repeat(500), "e".repeat(5000));
    const entry = readOAuthEvent()!;
    expect(entry.detail!.length).toBe(120);
    expect(entry.action!.length).toBe(40);
  });
});

// The wiring: « Déconnecter Dropbox » must go through the revocation.
describe("« Déconnecter Dropbox » revokes", () => {
  it("dropboxDisconnect clears the device and calls Dropbox", async () => {
    localStorage.setItem("dropbox-tk", JSON.stringify({ t: "live-access", x: Date.now() + 600000 }));
    localStorage.setItem("dropbox-rt", "refresh-1");
    localStorage.setItem("dropbox-fid", "f1");
    mockFetch(() => ({}));
    const props: any = {
      data: INIT, t: (k: string) => k, setImportModal: vi.fn(), pendingSync: false,
      setPendingSync: vi.fn(), excludeApiKey: true, apiKey: "", stageImport: vi.fn(),
    };
    const { result } = renderHook(() => useGdriveSync(props));
    act(() => { result.current.dropboxDisconnect(); });
    expect(localStorage.getItem("dropbox-tk")).toBe(null);
    expect(localStorage.getItem("dropbox-rt")).toBe(null);
    expect(localStorage.getItem("dropbox-fid")).toBe(null);
    await waitFor(() => expect(calls.some((c) => c.url === "https://api.dropboxapi.com/2/auth/token/revoke")).toBe(true));
  });
});
