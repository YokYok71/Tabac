// @vitest-environment node
// The contact form's network half (src/utils/contactForm.ts). Its limits and
// e-mail rule MIRROR the Worker's (workers/contact/src/index.js); the parity
// block below imports the Worker so the two copies cannot drift apart.
import { describe, it, expect, vi, afterEach } from "vitest";
import {
  sendContactMessage, validateContactDraft, isContactEmail, CONTACT_ENDPOINT, CONTACT_LIMITS,
} from "../utils/contactForm.ts";
import { validate as workerValidate, isEmail as workerIsEmail } from "../../workers/contact/src/index.js";

const META = { lang: "fr", build: "1.2 · 3" };
const DRAFT = { name: "Ann", email: "ann@example.test", message: "Bonjour" };

function fakeFetch(status: number, body: unknown, asText = false) {
  return vi.fn(async () => new Response(asText ? String(body) : JSON.stringify(body), {
    status, headers: { "Content-Type": asText ? "text/html" : "application/json" },
  })) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
}

afterEach(() => { vi.unstubAllGlobals(); });

describe("sendContactMessage", () => {
  it("posts the trimmed draft, same-origin, never cached", async () => {
    const f = fakeFetch(200, { ok: true });
    const res = await sendContactMessage({ name: " Ann ", email: " ann@example.test ", message: " Bonjour " }, META, f);
    expect(res).toEqual({ ok: true });
    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = (f as any).mock.calls[0]!;
    expect(url).toBe(CONTACT_ENDPOINT);
    expect(CONTACT_ENDPOINT).toBe("/api/contact");
    expect(init.method).toBe("POST");
    // `no-store` is what makes public/sw.js return before touching the POST.
    expect(init.cache).toBe("no-store");
    expect(init.headers["Content-Type"]).toBe("application/json");
    expect(JSON.parse(init.body)).toEqual({ name: "Ann", email: "ann@example.test", message: "Bonjour", lang: "fr", build: "1.2 · 3" });
  });

  it("does not hit the network for a draft the Worker would refuse", async () => {
    const f = fakeFetch(200, { ok: true });
    expect(await sendContactMessage({ name: "", email: "", message: "   " }, META, f)).toEqual({ ok: false, error: "message_required" });
    expect(await sendContactMessage({ name: "", email: "nope", message: "m" }, META, f)).toEqual({ ok: false, error: "bad_email" });
    expect(f).not.toHaveBeenCalled();
  });

  it("reports offline without trying", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    const f = fakeFetch(200, { ok: true });
    expect(await sendContactMessage(DRAFT, META, f)).toEqual({ ok: false, error: "offline" });
    expect(f).not.toHaveBeenCalled();
  });

  it("maps a thrown fetch to network", async () => {
    const f = vi.fn(async () => { throw new TypeError("Failed to fetch"); }) as unknown as typeof fetch;
    expect(await sendContactMessage(DRAFT, META, f)).toEqual({ ok: false, error: "network" });
  });

  it("passes the Worker's actionable refusals through", async () => {
    expect(await sendContactMessage(DRAFT, META, fakeFetch(429, { ok: false, error: "rate_limited" })))
      .toEqual({ ok: false, error: "rate_limited" });
    expect(await sendContactMessage(DRAFT, META, fakeFetch(429, { ok: false, error: "daily_limit" })))
      .toEqual({ ok: false, error: "daily_limit" });
    expect(await sendContactMessage(DRAFT, META, fakeFetch(400, { ok: false, error: "bad_email" })))
      .toEqual({ ok: false, error: "bad_email" });
  });

  it("collapses every other failure to unavailable", async () => {
    for (const [status, body] of [
      [403, { ok: false, error: "forbidden_origin" }],
      [500, { ok: false, error: "not_configured" }],
      [502, { ok: false, error: "send_failed" }],
      [400, { ok: false, error: "__proto__" }],
      [200, { ok: false }],
    ] as const) {
      expect(await sendContactMessage(DRAFT, META, fakeFetch(status, body))).toEqual({ ok: false, error: "unavailable" });
    }
    // The route down: GitHub Pages answers with an HTML 404.
    expect(await sendContactMessage(DRAFT, META, fakeFetch(404, "<html>404</html>", true)))
      .toEqual({ ok: false, error: "unavailable" });
  });
});

describe("the app and the Worker agree", () => {
  const emails = ["a@b.cd", "x@y", "x y@z.test", "a@b.c", "\"q\"@x.test", "ann@example.test", "a@b.test\r\nBcc: x@y.test", "a<b>@c.test"];
  it("on what an e-mail address is", () => {
    for (const e of emails) expect(isContactEmail(e)).toBe(workerIsEmail(e));
  });

  it("on the length limits — at the limit both accept, one over both refuse", () => {
    const at = { name: "n".repeat(CONTACT_LIMITS.name), email: "", message: "m".repeat(CONTACT_LIMITS.message) };
    expect(validateContactDraft(at)).toBeNull();
    expect(workerValidate(at).ok).toBe(true);
    const longMsg = { name: "", email: "", message: "m".repeat(CONTACT_LIMITS.message + 1) };
    expect(validateContactDraft(longMsg)).toBe("message_too_long");
    expect(workerValidate(longMsg).error).toBe("message_too_long");
    const longName = { name: "n".repeat(CONTACT_LIMITS.name + 1), email: "", message: "m" };
    expect(validateContactDraft(longName)).toBe("name_too_long");
    expect(workerValidate(longName).error).toBe("name_too_long");
  });
});
