// THE THREE DROPBOX DEFECTS THE AUDIT LEFT OPEN.
//
// Each had been recorded rather than fixed, for a different reason: the first
// needed external proof, the other two needed a decision on what to display
// and where to send the user.

import { describe, it, expect, vi, beforeEach } from "vitest";
import { cloudRefusalKind, isAuthRefusal } from "../utils/gdriveApi.ts";
import { LANGUAGES } from "../i18n/languages.ts";
import { translate } from "../i18n.ts";

// ── (1) A FULL DROPBOX ARRIVES AS 409, NOT 507 ──────────────────────────────
//
// The code recognised `insufficient_space` under HTTP 507 — an assumption: the
// STRING comes from the real API, the STATUS had been guessed. The v2 API
// documents that **every** endpoint-specific error returns **409**, and
// Dropbox's engineering blog post explains why: 409 has no defined meaning in
// the HTTP spec, so intermediaries (proxies, client libraries) relay it
// untouched.
//
// Consequence of the mistake: under 409 the screen showed the provider's raw
// English prose instead of the translated remedy — on the one refusal where
// the remedy (free up space) is precisely what needs saying.
//
// THE MARKER CARRIES THE DECISION, NOT THE STATUS: 409 is also the status of
// `path/conflict`, `path/not_found` and everything else, so a 409 without a
// recognised marker must stay `other`.
describe("Dropbox: the status says nothing, the marker says everything", () => {
  it("out of space, under the status the v2 API really returns", () => {
    expect(cloudRefusalKind({ code: 409, message: "Dropbox: path/insufficient_space/..." }))
      .toBe("quota");
    // The `path/reason/insufficient_space` form also exists depending on the
    // endpoint — the marker is searched for anywhere in the message.
    expect(cloudRefusalKind({ code: 409, message: "Dropbox: path/reason/insufficient_space/.." }))
      .toBe("quota");
  });

  it("507 is still accepted — the marker decides, not the status", () => {
    // Removing 507 would be a behaviour change on a case I cannot test
    // against the live API. Keeping it costs nothing: an `error_summary` that
    // says `insufficient_space` means exactly that.
    expect(cloudRefusalKind({ code: 507, message: "Dropbox: path/insufficient_space/..." }))
      .toBe("quota");
  });

  it("too-frequent writes under 409 TOO — the repository already knew it", () => {
    // `dropboxProvider.remove` carries the comment: « Dropbox may briefly
    // return 429 (`too_many_write_operations`) or 409 (…under the
    // lock_conflict tag) ». The classifier only saw the 429.
    expect(cloudRefusalKind({ code: 429, message: "Dropbox: too_many_write_operations/..." }))
      .toBe("rate");
    expect(cloudRefusalKind({ code: 409, message: "Dropbox: ...too_many_write_operations..." }))
      .toBe("rate");
  });

  it("a 409 WITHOUT a recognised marker stays « other » — 409 is the status of everything", () => {
    // This is the guard that makes the widening safe: `path/conflict` is a
    // 409 and has nothing to do with a full disk.
    expect(cloudRefusalKind({ code: 409, message: "Dropbox: path/conflict/file/..." })).toBe("other");
    expect(cloudRefusalKind({ code: 409, message: "Dropbox: path/not_found/..." })).toBe("other");
    expect(cloudRefusalKind({ code: 409, message: "Dropbox: path/disallowed_name/..." })).toBe("other");
    expect(isAuthRefusal({ code: 409, message: "Dropbox: path/conflict/..." }),
      "a name conflict would discard the token").toBe(false);
  });

  // (« the code takes precedence over a message that MENTIONS a keyword » used
  // to live here with a body identical, word for word, to the one in
  // `cloudRefusal.test.ts`. The surviving case is there; probed, the same
  // mutation — the marker decides without the status bounding it — reddens
  // both. The counter-case of the 409 WITHOUT a recognised marker, just above,
  // stays here: it is what makes the widening safe, and it has no equivalent
  // elsewhere.)
});

// ── (2) A NETWORK OUTAGE IS NOT « RECONNECT » ───────────────────────────────
//
// `getToken` redirected to dropbox.com on ANY rejection from
// `getTokenSilent` — yet that one rejects for three reasons that are
// indistinguishable at this point: no refresh token (legitimate redirect),
// revoked grant (legitimate), or **the network call failed**. In the third
// case the application leaves its origin; offline, dropbox.com fails too, and
// on an installed PWA you have to close and reopen.
//
// The asymmetry was not justified: `gdriveGetToken` makes NO network call
// before deciding to redirect, so a transient outage cannot trigger a
// redirect there.
describe("the Dropbox refresh grant does not leave the app on a network outage", () => {
  beforeEach(() => { localStorage.clear(); sessionStorage.clear(); vi.resetModules(); });

  async function drive(fetchImpl: any) {
    const { renderHook } = await import("@testing-library/react");
    const { useDropboxAuth } = await import("../hooks/useDropboxAuth.ts");
    (globalThis as any).fetch = fetchImpl;
    const assign = vi.fn();
    const orig = window.location;
    Object.defineProperty(window, "location", {
      configurable: true,
      value: Object.assign({}, orig, { assign, origin: "https://x.test", search: "", pathname: "/", hash: "" }),
    });
    const { result } = renderHook(() => useDropboxAuth({ t: (k: string) => translate("fr", k) } as any));
    return { result, assign, restore: () => Object.defineProperty(window, "location", { configurable: true, value: orig }) };
  }

  it("network outage: we STAY in the app and say why", async () => {
    localStorage.setItem("dropbox-rt", "rt-value");
    const d = await drive(vi.fn().mockRejectedValue(new Error("Failed to fetch")));
    let msg = "";
    await (d.result.current as any).getToken("save").catch((e: any) => { msg = String(e && e.message); });
    expect(d.assign.mock.calls.length,
      "a network cut ejected the user out of the PWA to dropbox.com").toBe(0);
    expect(localStorage.getItem("dropbox-rt"),
      "the refresh token was discarded over a transient outage").toBe("rt-value");
    expect(msg, "the message is empty or raw: « " + msg + " »")
      .toBe(translate("fr", "err_cloud_unreachable"));
    d.restore();
  }, 30000);

  it("no grant at all: the redirect remains the right answer", async () => {
    const d = await drive(vi.fn());
    (d.result.current as any).getToken("save");
    // WAIT ON THE REDIRECT, NOT ON 50 ms. It comes after a PKCE challenge, and
    // `crypto.subtle.digest` resolves off the main thread — the one step in
    // this file that is not a microtask, so a loaded runner can outlast any
    // fixed delay. The same race failed a deploy in drainScheduler.test.ts.
    await vi.waitFor(() => expect(d.assign).toHaveBeenCalled());
    expect(d.assign.mock.calls.length,
      "without a refresh token it MUST redirect — otherwise the button is dead").toBe(1);
    expect(String(d.assign.mock.calls[0]![0])).toContain("dropbox.com/oauth2/authorize");
    d.restore();
  }, 30000);

  it("revoked grant: redirect too, and the dead token is cleared", async () => {
    localStorage.setItem("dropbox-rt", "rt-value");
    const d = await drive(vi.fn().mockResolvedValue({
      ok: false, status: 400,
      json: async () => ({ error: "invalid_grant" }),
      text: async () => JSON.stringify({ error: "invalid_grant" }),
    }));
    (d.result.current as any).getToken("save");
    await vi.waitFor(() => expect(d.assign).toHaveBeenCalled()); // PKCE digest, see above
    expect(d.assign.mock.calls.length).toBe(1);
    expect(localStorage.getItem("dropbox-rt"),
      "a revoked grant must be cleared, otherwise we keep hammering a dead token").toBeNull();
    d.restore();
  }, 30000);

  it("the message exists in all six languages", () => {
    for (const l of LANGUAGES) {
      const v = translate(l.code, "err_cloud_unreachable");
      expect(v, l.code).not.toBe("err_cloud_unreachable");
      expect(String(v).length, l.code).toBeGreaterThan(15);
    }
  });
});

// ── (3) « SESSION DRIVE EXPIRÉE » FOR A DROPBOX USER ────────────────────────
//
// Four sites throw `err_drive_expired`, and all four are reachable on Dropbox
// — so the message named the wrong service, in all six languages. Invisible to
// the i18n parity check (the key exists and is translated) as well as to the
// label contracts.
describe("the expiry message names the active service", () => {
  it("both keys exist in all six languages and differ", () => {
    for (const l of LANGUAGES) {
      const drive = translate(l.code, "err_drive_expired");
      const dbx = translate(l.code, "err_dropbox_expired");
      expect(dbx, l.code + " lacks err_dropbox_expired").not.toBe("err_dropbox_expired");
      expect(dbx, l.code + ": the two messages are identical").not.toBe(drive);
      expect(String(dbx).toLowerCase(), l.code + ": the Dropbox message talks about Drive")
        .not.toMatch(/\bdrive\b/);
      expect(String(drive).toLowerCase(), l.code + ": the Drive message no longer names Drive")
        .toMatch(/drive/);
    }
  });

  it("no call site throws err_drive_expired hard-coded — a helper chooses", async () => {
    // What rots is the number of sites: four copies, none of which looked at
    // the provider. The helper is the only way to stop a fifth from going off
    // again with the wrong key.
    const src = (await import("node:fs")).readFileSync("src/hooks/useGdriveSync.ts", "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/[^\n]*/g, "$1 ");
    expect(src.match(/t\("err_drive_expired"\)/g),
      "a call site still names Drive without looking at the active provider").toBeNull();
    expect((src.match(/cloudExpiredMessage\(\)/g) || []).length,
      "the four call sites do not go through the helper").toBeGreaterThanOrEqual(4);
  });

  it("both cloud-panel buttons escalate on Dropbox", async () => {
    // Where Drive escalates to an interactive authentication, Dropbox
    // stopped at `getTokenSilent`: both buttons became dead ends, with a
    // message naming the wrong service as the only answer. Escalating is
    // only safe since the dispatcher reads the markers (build 55) AND a
    // network outage no longer redirects (block 2 above).
    const src = (await import("node:fs")).readFileSync("src/hooks/useGdriveSync.ts", "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/[^\n]*/g, "$1 ");
    expect((src.match(/dbx\.getToken\("list"\)/g) || []).length,
      "the two buttons do not escalate").toBeGreaterThanOrEqual(2);
    // AND the other half of the rule, which is what my first — too broad —
    // assertion would have broken: the check AT LAUNCH must NEVER escalate.
    // It fires on mount, and the Drive branch stops there for that very
    // reason (« no popups from mount »). A third `getToken("list")` appearing
    // in this block would pop up an OAuth redirect while the app is
    // opening.
    const launch = src.slice(src.indexOf("not-engaged"), src.indexOf("no-drive-token"));
    expect(launch.length, "the launch-check block cannot be found")
      .toBeGreaterThan(50);
    expect(launch, "the launch check escalates — it would redirect on mount")
      .not.toMatch(/getToken\(/);
  });
});
