// Contact form endpoint for t-cellar.app — a Cloudflare Worker routed at
// https://t-cellar.app/api/contact (see ../wrangler.jsonc and the section
// « Contact form (Cloudflare Worker) » in docs/integrations.md).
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
// website? } with the page's own Origin. `website` is a honeypot accepted for
// any future client — the app's own form sends NONE (an autofill could fill a
// hidden field and the message would vanish silently). A request that fills
// it gets a 200 and nothing is sent.
// Answers are JSON: { ok: true } or { ok: false, error: "<code>" }.
//
// LIMITS, in the order they apply: 2 per minute per IPv4 address or IPv6 /64
// (CONTACT_LIMITER), 5 per UTC day for one visitor (CONTACT_QUOTA in KV;
// CONTACT_VISITOR_DAILY_MAX overrides the figure), 5 per minute for everyone
// (CONTACT_LIMITER_GLOBAL), 100 per UTC day for everyone (CONTACT_QUOTA;
// CONTACT_DAILY_MAX overrides the figure).

const DEFAULT_ALLOWED_ORIGIN = "https://t-cellar.app";
const DEFAULT_FROM = "formulaire@t-cellar.app";
const PATH = "/api/contact";
const MAX_BODY_BYTES = 16 * 1024;
const LIMITS = { name: 100, email: 254, message: 5000, lang: 8, build: 32 };
const DEFAULT_DAILY_MAX = 100; // the user's figure, 19 Dec 2026
const DEFAULT_VISITOR_DAILY_MAX = 5;
const QUOTA_TTL_SECONDS = 2 * 24 * 3600;

function json(status, body, extraHeaders) {
  return new Response(JSON.stringify(body), {
    status,
    headers: Object.assign(
      { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
      extraHeaders || {},
    ),
  });
}

// Bidi controls (LRE…RLO, LRI…PDI): U+202E in a subject displays the rest of
// the line backwards, which is how a sender name is made to read as something
// else in the owner's mail client.
const BIDI = /[\u202a-\u202e\u2066-\u2069]/g;

// Header-bound values (name in the subject, the Reply-To address) must stay on
// one line: a CR/LF there is the classic header-injection vector. Line breaks
// become a space; every OTHER control or format character (NUL, BEL, \v, \f,
// U+0085, zero-width and bidi marks — Unicode Cc and Cf) is removed outright.
export function oneLine(value) {
  return String(value)
    .replace(/[\r\n\u0085\u2028\u2029\t\v\f]+/g, " ")
    .replace(/[\p{Cc}\p{Cf}]/gu, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

// Body text keeps its line breaks but loses every other control character,
// and the bidi controls (see BIDI).
export function cleanText(value) {
  return String(value)
    .replace(/\r\n?/g, "\n")
    // eslint-disable-next-line no-control-regex -- stripping control characters is the point
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .replace(BIDI, "")
    .trim();
}

// Printable ASCII only ([!-~]): the address goes into Reply-To, and a non-ASCII
// look-alike (a Cyrillic « а » in « аpple.com ») or a control character there
// is a spoof, not a correspondent. The app's isContactEmail is the same test.
export function isEmail(value) {
  return /^[!-~]+$/.test(value) && /^[^\s@<>"(),;:[\]\\]+@[^\s@<>"(),;:[\]\\]+\.[^\s@<>"(),;:[\]\\]{2,}$/.test(value);
}

// The rate-limit key. IPv4 is counted per address. IPv6 is counted per /64:
// one subscriber line routinely holds a whole /64, so keying on the full
// address let a single client change address on every request and never meet
// the limit.
export function rateKey(ip) {
  const raw = String(ip || "");
  if (raw.indexOf(":") === -1) return raw || "unknown";
  const halves = raw.toLowerCase().split("::");
  if (halves.length > 2) return raw;
  const head = halves[0] ? String(halves[0]).split(":") : [];
  const tail = halves.length === 2 && halves[1] ? String(halves[1]).split(":") : [];
  const fill = halves.length === 2 ? Math.max(0, 8 - head.length - tail.length) : 0;
  const groups = head.concat(new Array(fill).fill("0"), tail);
  return groups.slice(0, 4).map((g) => String(g).replace(/^0+(?=.)/, "")).join(":") + "::/64";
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

// Reads at most MAX_BODY_BYTES. The size is counted WHILE reading: a chunked
// request carries no Content-Length, and request.text() would have buffered
// the whole upload (tens of MB) before the size check ever ran.
export async function readBody(request) {
  const declared = Number(request.headers.get("Content-Length") || "0");
  if (declared > MAX_BODY_BYTES) return { tooLarge: true };
  if (!request.body) return { text: "" };
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      try { await reader.cancel(); } catch { /* the stream is abandoned either way */ }
      return { tooLarge: true };
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) { bytes.set(c, offset); offset += c.byteLength; }
  return { text: new TextDecoder().decode(bytes) };
}

// The daily counter's key, per UTC day: KV's own limits and Cloudflare's reset
// at midnight UTC, and one clock for every visitor keeps the cap a cap.
export function quotaKey(now) {
  return "sent:" + new Date(now).toISOString().slice(0, 10);
}

// Seconds until the next UTC midnight, for Retry-After on a full day.
export function secondsToUtcMidnight(now) {
  const d = new Date(now);
  const next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
  return Math.max(1, Math.ceil((next - now) / 1000));
}

function dailyMax(env) {
  const n = parseInt(String(env.CONTACT_DAILY_MAX || ""), 10);
  return n > 0 ? n : DEFAULT_DAILY_MAX;
}

function visitorDailyMax(env) {
  const n = parseInt(String(env.CONTACT_VISITOR_DAILY_MAX || ""), 10);
  return n > 0 ? n : DEFAULT_VISITOR_DAILY_MAX;
}

// One visitor's daily counter key. NOT the address: a keyed hash (HMAC-SHA-256)
// of the rate key and the UTC day. A plain hash of an IPv4 address can be
// undone by trying all four billion of them, so the hash is keyed with a
// value only this Worker holds — CONTACT_TO, already a secret, which keeps
// the cap from needing a second one. The day is part of the input, so the
// same visitor gets an unrelated key tomorrow and the entries cannot be
// joined across days; each one expires with QUOTA_TTL_SECONDS.
export async function visitorKey(env, ip, now) {
  const day = new Date(now).toISOString().slice(0, 10);
  const enc = new TextEncoder();
  const secret = await crypto.subtle.importKey(
    "raw", enc.encode("t-cellar-contact|" + String(env.CONTACT_TO || "")),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", secret, enc.encode(day + "|" + rateKey(ip))));
  let hex = "";
  for (let i = 0; i < 12; i++) hex += (mac[i] + 0x100).toString(16).slice(1);
  return "visitor:" + day + ":" + hex;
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
      const { success } = await env.CONTACT_LIMITER.limit({ key: rateKey(request.headers.get("CF-Connecting-IP")) });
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

    // One visitor's daily cap. The two shared limits below guard the owner's
    // mailbox, and nothing stopped ONE address from using all of them up:
    // three messages a minute filled the day's hundred in about half an hour
    // and closed the form to everyone until midnight UTC (security audit,
    // 24 Dec 2026). Checked HERE, before the shared per-minute limit, so a
    // visitor past their own cap no longer spends that allowance either.
    // Same contract as the daily cap: read before sending, counted after a
    // send that worked, and a KV failure lets the message through. It stops
    // one address; an attacker who changes address for every message meets
    // only the shared limits, as before.
    const now = Date.now();
    let visitor = "";
    let sentByVisitor = 0;
    if (env.CONTACT_QUOTA) {
      try {
        visitor = await visitorKey(env, request.headers.get("CF-Connecting-IP"), now);
        sentByVisitor = parseInt(String((await env.CONTACT_QUOTA.get(visitor)) || "0"), 10) || 0;
      } catch { visitor = ""; sentByVisitor = 0; }
      if (sentByVisitor >= visitorDailyMax(env)) {
        return json(429, { ok: false, error: "daily_limit" }, { "Retry-After": String(secondsToUtcMidnight(now)) });
      }
    }

    // Everyone together, one constant key: what an attacker rotating
    // addresses meets once the per-IP limit no longer does. Counted HERE,
    // after validation — unlike the per-IP limit above. It guards the SEND,
    // and it used to be charged first: six requests a minute carrying no
    // message at all (an empty body is enough, from any address) used up the
    // shared allowance and every real visitor was answered « rate_limited »
    // for as long as that went on (security audit, 24 Dec 2026). Junk is
    // still throttled, per address, by the limit above; only a message that
    // would actually be sent now spends the shared one.
    if (env.CONTACT_LIMITER_GLOBAL) {
      const { success } = await env.CONTACT_LIMITER_GLOBAL.limit({ key: "all" });
      if (!success) return json(429, { ok: false, error: "rate_limited" }, { "Retry-After": "60" });
    }

    // The daily cap. Read BEFORE sending, counted only AFTER a send that
    // worked, so a failed send costs nothing. KV is not a lock: two messages
    // landing in the same instant can both read 99 and both go, so the cap
    // can be passed by the few messages the per-minute limit lets through at
    // once — a ceiling on a flood, not an exact count. Without the binding,
    // or if KV fails, the message goes: the cap must never stop a real one.
    const key = quotaKey(now);
    let sentToday = 0;
    if (env.CONTACT_QUOTA) {
      try { sentToday = parseInt(String((await env.CONTACT_QUOTA.get(key)) || "0"), 10) || 0; } catch { sentToday = 0; }
      if (sentToday >= dailyMax(env)) {
        return json(429, { ok: false, error: "daily_limit" }, { "Retry-After": String(secondsToUtcMidnight(now)) });
      }
    }

    try {
      await env.SEND_EMAIL.send(buildEmail(checked.value, env));
    } catch (err) {
      // The error NAME only. A send error's message can quote the addresses it
      // was given — the owner's (the CONTACT_TO secret) and the visitor's — and
      // these logs are persisted.
      console.error("contact: send failed", err && err.name ? String(err.name) : "unknown");
      return json(502, { ok: false, error: "send_failed" });
    }
    if (env.CONTACT_QUOTA) {
      try {
        await env.CONTACT_QUOTA.put(key, String(sentToday + 1), { expirationTtl: QUOTA_TTL_SECONDS });
        if (visitor) await env.CONTACT_QUOTA.put(visitor, String(sentByVisitor + 1), { expirationTtl: QUOTA_TTL_SECONDS });
      } catch (err) {
        console.error("contact: quota write failed", err && err.name ? String(err.name) : "unknown");
      }
    }
    return json(200, { ok: true });
  },
};
