// Contact form endpoint for t-cellar.app — a Cloudflare Worker routed at
// https://t-cellar.app/api/contact (see ../wrangler.jsonc and the section
// « Formulaire de contact » in docs/integrations.md).
//
// WHY A WORKER. The app is a static site with no backend, and sending mail
// from the browser would mean shipping an SMTP password or an API key in the
// bundle. This Worker holds NO credential at all: the right to send comes
// from the `send_email` binding attached to it in the Cloudflare account, and
// that binding can only deliver to an address VERIFIED in Email Routing. The
// worst a stranger can do with this endpoint is write to the owner — never to
// anyone else.
//
// WHAT IS NOT IN THIS FILE, ON PURPOSE: the owner's address. The repository
// is public, so the destination comes from the `CONTACT_TO` secret set in the
// Cloudflare dashboard. The visitor's address only ever goes into Reply-To.
//
// API (the app's side): POST JSON { name?, email?, message, lang?, build?,
// website? } with the page's own Origin. `website` is a honeypot — a field the
// form hides from humans; a bot that fills it gets a 200 and nothing is sent.
// Answers are JSON: { ok: true } or { ok: false, error: "<code>" }.

const DEFAULT_ALLOWED_ORIGIN = "https://t-cellar.app";
const DEFAULT_FROM = "formulaire@t-cellar.app";
const PATH = "/api/contact";
const MAX_BODY_BYTES = 16 * 1024;
const LIMITS = { name: 100, email: 254, message: 5000, lang: 8, build: 32 };

function json(status, body, extraHeaders) {
  return new Response(JSON.stringify(body), {
    status,
    headers: Object.assign(
      { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
      extraHeaders || {},
    ),
  });
}

// Header-bound values (name in the subject, the Reply-To address) must stay on
// one line: a CR/LF there is the classic header-injection vector.
export function oneLine(value) {
  return String(value).replace(/[\r\n\u2028\u2029\t]+/g, " ").replace(/\s{2,}/g, " ").trim();
}

// Body text keeps its line breaks but loses every other control character.
export function cleanText(value) {
  return String(value)
    .replace(/\r\n?/g, "\n")
    // eslint-disable-next-line no-control-regex -- stripping control characters is the point
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .trim();
}

export function isEmail(value) {
  return /^[^\s@<>"(),;:[\]\\]+@[^\s@<>"(),;:[\]\\]+\.[^\s@<>"(),;:[\]\\]{2,}$/.test(value);
}

function field(input, key) {
  const v = input[key];
  if (v === undefined || v === null) return "";
  if (typeof v !== "string") return null;
  return v;
}

// Pure validation. Returns { ok: true, spam: true } for a filled honeypot,
// { ok: true, value } for a good message, { ok: false, error } otherwise.
export function validate(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, error: "bad_request" };
  const honeypot = field(input, "website");
  if (honeypot === null || String(honeypot).trim() !== "") return { ok: true, spam: true };

  const raw = {};
  for (const key of ["name", "email", "message", "lang", "build"]) {
    const v = field(input, key);
    if (v === null) return { ok: false, error: "bad_" + key };
    raw[key] = v;
  }
  const name = oneLine(raw.name);
  const email = oneLine(raw.email);
  const message = cleanText(raw.message);
  const lang = oneLine(raw.lang);
  const build = oneLine(raw.build);

  if (!message) return { ok: false, error: "message_required" };
  if (message.length > LIMITS.message) return { ok: false, error: "message_too_long" };
  if (name.length > LIMITS.name) return { ok: false, error: "name_too_long" };
  if (email && (email.length > LIMITS.email || !isEmail(email))) return { ok: false, error: "bad_email" };
  if (lang.length > LIMITS.lang || build.length > LIMITS.build) return { ok: false, error: "bad_request" };

  return { ok: true, value: { name, email, message, lang, build } };
}

// The object handed to the binding's send(). The builder form (no raw MIME)
// lets Cloudflare encode the headers, so nothing here assembles a header line.
export function buildEmail(value, env) {
  const subject = oneLine("[t-cellar.app] " + (value.name ? "Message de " + value.name : "Nouveau message")).slice(0, 150);
  const lines = [
    "Nom : " + (value.name || "(non renseigné)"),
    "E-mail : " + (value.email || "(non renseigné — impossible de répondre)"),
    "Langue de l'app : " + (value.lang || "?"),
    "Version : " + (value.build || "?"),
    "",
    value.message,
  ];
  const mail = {
    from: { name: "t-cellar.app", email: env.CONTACT_FROM || DEFAULT_FROM },
    to: env.CONTACT_TO,
    subject,
    text: lines.join("\n"),
  };
  if (value.email) mail.replyTo = value.email;
  return mail;
}

async function readBody(request) {
  const declared = Number(request.headers.get("Content-Length") || "0");
  if (declared > MAX_BODY_BYTES) return { tooLarge: true };
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) return { tooLarge: true };
  return { text };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== PATH) return json(404, { ok: false, error: "not_found" });
    if (request.method !== "POST") return json(405, { ok: false, error: "method_not_allowed" }, { Allow: "POST" });

    // Only the app's own pages may post. A browser always sends Origin on a
    // POST fetch, so a missing one means a script, not the app.
    const allowedOrigin = env.ALLOWED_ORIGIN || DEFAULT_ALLOWED_ORIGIN;
    if (request.headers.get("Origin") !== allowedOrigin) return json(403, { ok: false, error: "forbidden_origin" });

    const contentType = request.headers.get("Content-Type") || "";
    if (!/^application\/json\b/i.test(contentType)) return json(415, { ok: false, error: "unsupported_media_type" });

    // Counted before validation, so a flood of junk is throttled too. The
    // binding is optional: without it the Worker still runs, unthrottled.
    if (env.CONTACT_LIMITER) {
      const ip = request.headers.get("CF-Connecting-IP") || "unknown";
      const { success } = await env.CONTACT_LIMITER.limit({ key: ip });
      if (!success) return json(429, { ok: false, error: "rate_limited" }, { "Retry-After": "60" });
    }

    const body = await readBody(request);
    if (body.tooLarge) return json(413, { ok: false, error: "too_large" });
    let input;
    try { input = JSON.parse(body.text); } catch { return json(400, { ok: false, error: "bad_json" }); }

    const checked = validate(input);
    if (!checked.ok) return json(400, { ok: false, error: checked.error });
    if (checked.spam) return json(200, { ok: true });

    if (!env.SEND_EMAIL || !env.CONTACT_TO) return json(500, { ok: false, error: "not_configured" });
    try {
      await env.SEND_EMAIL.send(buildEmail(checked.value, env));
    } catch (err) {
      console.error("contact: send failed", err && err.message ? err.message : err);
      return json(502, { ok: false, error: "send_failed" });
    }
    return json(200, { ok: true });
  },
};
