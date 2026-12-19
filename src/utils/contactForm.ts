// The in-app contact form's network half. It posts to the Cloudflare Worker in
// `workers/contact/` (see docs/integrations.md, « Contact form »), which mails
// the message to the owner through a `send_email` binding — no credential lives
// in the app or in that Worker.
//
// Same origin on purpose: the Worker is routed on `t-cellar.app/api/contact`,
// so the CSP's `connect-src 'self'` already allows it and nothing is added to
// the policy. `cache: "no-store"` makes `public/sw.js` return before touching
// the request, so the service worker never sees a POST.
//
// The limits and the e-mail shape MIRROR the Worker's. The Worker is the
// authority (it re-checks everything); checking here only spares the user a
// round trip and gives a precise message. `contactForm.test.ts` imports the
// Worker and asserts both agree, so the two copies cannot drift silently.

export var CONTACT_ENDPOINT = "/api/contact";
export var CONTACT_LIMITS = { name: 100, email: 254, message: 5000 };

export type ContactError =
  | "offline" | "network" | "rate_limited" | "daily_limit" | "unavailable"
  | "message_required" | "message_too_long" | "name_too_long" | "bad_email";

export interface ContactDraft { name: string; email: string; message: string }
export type ContactResult = { ok: true } | { ok: false; error: ContactError };

export function isContactEmail(value: string): boolean {
  return /^[!-~]+$/.test(value) && /^[^\s@<>"(),;:[\]\\]+@[^\s@<>"(),;:[\]\\]+\.[^\s@<>"(),;:[\]\\]{2,}$/.test(value);
}

// The checks the Worker would refuse with a 400, in the order it applies them.
export function validateContactDraft(d: ContactDraft): ContactError | null {
  var message = String(d.message || "").trim();
  var name = String(d.name || "").trim();
  var email = String(d.email || "").trim();
  if (!message) return "message_required";
  if (message.length > CONTACT_LIMITS.message) return "message_too_long";
  if (name.length > CONTACT_LIMITS.name) return "name_too_long";
  if (email && (email.length > CONTACT_LIMITS.email || !isContactEmail(email))) return "bad_email";
  return null;
}

// A Map, not an object literal: the key comes off the network, and
// `obj["__proto__"]` on a plain object is not a miss.
var SERVER_ERRORS = new Map<string, ContactError>([
  ["rate_limited", "rate_limited"],
  ["daily_limit", "daily_limit"],
  ["message_required", "message_required"],
  ["message_too_long", "message_too_long"],
  ["name_too_long", "name_too_long"],
  ["bad_email", "bad_email"],
]);

// Every other refusal — forbidden_origin, not_configured, send_failed, a 404
// HTML page when the route is down — means the same thing to the user: the
// form cannot deliver right now, write by e-mail instead.
export async function sendContactMessage(
  d: ContactDraft,
  meta: { lang: string; build: string },
  fetchImpl: typeof fetch = fetch,
): Promise<ContactResult> {
  var invalid = validateContactDraft(d);
  if (invalid) return { ok: false, error: invalid };
  if (typeof navigator !== "undefined" && navigator.onLine === false) return { ok: false, error: "offline" };
  var res: Response;
  try {
    res = await fetchImpl(CONTACT_ENDPOINT, {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: String(d.name || "").trim(),
        email: String(d.email || "").trim(),
        message: String(d.message || "").trim(),
        lang: meta.lang,
        build: meta.build,
      }),
    });
  } catch {
    return { ok: false, error: "network" };
  }
  var body: any;
  try { body = await res.json(); } catch { body = null; }
  if (res.ok && body && body.ok === true) return { ok: true };
  var code = body && typeof body.error === "string" ? body.error : "";
  return { ok: false, error: SERVER_ERRORS.get(code) || "unavailable" };
}
