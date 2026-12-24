// @vitest-environment node
// The contact-form Worker (workers/contact/src/index.js). It runs on
// Cloudflare, not in the app bundle, so it is exercised here through the
// standard Request/Response classes with a fake `send_email` binding.
import { describe, it, expect, vi } from "vitest";
import worker, { validate, buildEmail, oneLine, isEmail, rateKey, readBody, quotaKey, secondsToUtcMidnight, visitorKey } from "../../workers/contact/src/index.js";

const ORIGIN = "https://t-cellar.app";
const URL_OK = "https://t-cellar.app/api/contact";

function makeEnv(over: Record<string, unknown> = {}) {
  const send = vi.fn().mockResolvedValue({ messageId: "m1" });
  const limit = vi.fn().mockResolvedValue({ success: true });
  const env: Record<string, unknown> = {
    SEND_EMAIL: { send },
    CONTACT_LIMITER: { limit },
    CONTACT_TO: "owner@example.test",
    ...over,
  };
  return { env, send, limit };
}

function post(body: unknown, init: { origin?: string | null; type?: string; url?: string; raw?: string; ip?: string } = {}) {
  const headers: Record<string, string> = { "Content-Type": init.type ?? "application/json" };
  if (init.origin !== null) headers.Origin = init.origin ?? ORIGIN;
  headers["CF-Connecting-IP"] = init.ip ?? "203.0.113.7";
  return new Request(init.url ?? URL_OK, {
    method: "POST",
    headers,
    body: init.raw ?? JSON.stringify(body),
  });
}

async function call(req: Request, env: Record<string, unknown>) {
  const res: Response = await worker.fetch(req, env);
  return { status: res.status, body: await res.json(), res };
}

const GOOD = { name: "Jean", email: "jean@example.test", message: "Bonjour,\nune question.", lang: "fr", build: "1.2.2" };

describe("contact worker — routing and request gate", () => {
  it("answers 404 off its path and 405 for anything but POST", async () => {
    const { env, send } = makeEnv();
    expect((await call(post(GOOD, { url: "https://t-cellar.app/api/other" }), env)).status).toBe(404);
    const get = await worker.fetch(new Request(URL_OK, { headers: { Origin: ORIGIN } }), env);
    expect(get.status).toBe(405);
    expect(get.headers.get("Allow")).toBe("POST");
    expect(send).not.toHaveBeenCalled();
  });

  it("refuses a foreign or missing Origin", async () => {
    const { env, send } = makeEnv();
    expect((await call(post(GOOD, { origin: "https://evil.example" }), env)).body.error).toBe("forbidden_origin");
    expect((await call(post(GOOD, { origin: null }), env)).status).toBe(403);
    expect(send).not.toHaveBeenCalled();
  });

  it("honours ALLOWED_ORIGIN from the environment", async () => {
    const { env, send } = makeEnv({ ALLOWED_ORIGIN: "http://localhost:5173" });
    expect((await call(post(GOOD, { origin: "http://localhost:5173" }), env)).status).toBe(200);
    expect((await call(post(GOOD), env)).status).toBe(403);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("requires a JSON content type, a parsable body and a bounded size", async () => {
    const { env, send } = makeEnv();
    expect((await call(post(GOOD, { type: "text/plain" }), env)).status).toBe(415);
    expect((await call(post(null, { raw: "{not json" }), env)).body.error).toBe("bad_json");
    const huge = { message: "x".repeat(20 * 1024) };
    expect((await call(post(huge), env)).status).toBe(413);
    expect(send).not.toHaveBeenCalled();
  });

  it("throttles by client IP before reading the body", async () => {
    const { env, send, limit } = makeEnv();
    limit.mockResolvedValueOnce({ success: false });
    const r = await call(post(GOOD), env);
    expect(r.status).toBe(429);
    expect(r.res.headers.get("Retry-After")).toBe("60");
    expect(limit).toHaveBeenCalledWith({ key: "203.0.113.7" });
    expect(send).not.toHaveBeenCalled();
  });

  it("still works without the optional rate-limit binding", async () => {
    const { env, send } = makeEnv({ CONTACT_LIMITER: undefined });
    expect((await call(post(GOOD), env)).status).toBe(200);
    expect(send).toHaveBeenCalledTimes(1);
  });
});

describe("contact worker — sending", () => {
  it("sends one mail to CONTACT_TO with the visitor in Reply-To", async () => {
    const { env, send } = makeEnv();
    const r = await call(post(GOOD), env);
    expect(r).toMatchObject({ status: 200, body: { ok: true } });
    const mail = send.mock.calls[0]![0];
    expect(mail.to).toBe("owner@example.test");
    expect(mail.from).toEqual({ name: "t-cellar.app", email: "formulaire@t-cellar.app" });
    expect(mail.replyTo).toBe("jean@example.test");
    expect(mail.subject).toBe("[t-cellar.app] Message de Jean");
    expect(mail.text).toContain("Bonjour,\nune question.");
    expect(mail.text).toContain("Version : 1.2.2");
  });

  it("omits Reply-To when no address was given", async () => {
    const { env, send } = makeEnv();
    await call(post({ message: "Anonyme" }), env);
    const mail = send.mock.calls[0]![0];
    expect("replyTo" in mail).toBe(false);
    expect(mail.subject).toBe("[t-cellar.app] Nouveau message");
  });

  it("answers 200 to a filled honeypot without sending anything", async () => {
    const { env, send } = makeEnv();
    const r = await call(post({ ...GOOD, website: "http://spam.example" }), env);
    expect(r).toMatchObject({ status: 200, body: { ok: true } });
    expect(send).not.toHaveBeenCalled();
  });

  it("reports a missing configuration instead of throwing", async () => {
    const { env, send } = makeEnv({ CONTACT_TO: undefined });
    expect((await call(post(GOOD), env))).toMatchObject({ status: 500, body: { error: "not_configured" } });
    expect(send).not.toHaveBeenCalled();
  });

  it("maps a binding failure to 502 send_failed", async () => {
    const { env, send } = makeEnv();
    send.mockRejectedValueOnce(new Error("E_RECIPIENT_NOT_VERIFIED"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await call(post(GOOD), env))).toMatchObject({ status: 502, body: { error: "send_failed" } });
    err.mockRestore();
  });

  it("logs the error NAME only — a send error's message can quote the addresses", async () => {
    const { env, send } = makeEnv();
    send.mockRejectedValueOnce(new TypeError("cannot deliver to owner@example.test from jean@example.test"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await call(post(GOOD), env);
    const logged = JSON.stringify(err.mock.calls);
    err.mockRestore();
    expect(logged).toContain("TypeError");
    expect(logged).not.toContain("@");
  });

  it("counts IPv6 clients per /64, so rotating inside one line does not reset the limit", async () => {
    const { env, limit } = makeEnv();
    const req = (ip: string) => new Request(URL_OK, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: ORIGIN, "CF-Connecting-IP": ip },
      body: JSON.stringify(GOOD),
    });
    await call(req("2001:db8:1:2:aaaa::1"), env);
    await call(req("2001:0db8:0001:0002:ffff:ffff:ffff:ffff"), env);
    expect(limit.mock.calls.map((c) => c[0].key)).toEqual(["2001:db8:1:2::/64", "2001:db8:1:2::/64"]);
  });

  it("stops reading a body with no Content-Length once it passes the cap", async () => {
    let pulled = 0;
    const chunk = new Uint8Array(4096).fill(0x61);
    const stream = new ReadableStream<Uint8Array>({
      pull(ctrl) { pulled++; if (pulled > 1000) ctrl.close(); else ctrl.enqueue(chunk); },
    });
    const r = await readBody({ headers: new Headers(), body: stream } as unknown as Request);
    expect(r).toEqual({ tooLarge: true });
    // 16 KiB is five 4 KiB chunks; the reader must not have drained the 4 MB.
    expect(pulled).toBeLessThan(10);
  });

  it("still reads a normal body intact, multi-byte characters included", async () => {
    const r = await readBody(new Request(URL_OK, { method: "POST", body: JSON.stringify({ message: "Grüße — 日本" }) }));
    expect(JSON.parse(r.text!).message).toBe("Grüße — 日本");
  });
});

function fakeKv(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial));
  return {
    store,
    get: vi.fn(async (k: string) => (store.has(k) ? store.get(k)! : null)),
    put: vi.fn(async (k: string, v: string) => { store.set(k, v); }),
  };
}

describe("contact worker — global and daily caps", () => {
  it("counts everyone together on one constant key", async () => {
    const global = vi.fn().mockResolvedValue({ success: false });
    const { env, send } = makeEnv({ CONTACT_LIMITER_GLOBAL: { limit: global } });
    const r = await call(post(GOOD), env);
    expect(r).toMatchObject({ status: 429, body: { error: "rate_limited" } });
    expect(global).toHaveBeenCalledWith({ key: "all" });
    expect(send).not.toHaveBeenCalled();
  });

  // Charged before validation, six empty requests a minute used up the
  // allowance every visitor shares (security audit, 24 Dec 2026).
  it("a request that would send nothing does not spend the shared allowance", async () => {
    const global = vi.fn().mockResolvedValue({ success: true });
    const { env, send } = makeEnv({ CONTACT_LIMITER_GLOBAL: { limit: global } });
    const junk = [
      new Request(URL_OK, { method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/json" }, body: "" }),
      new Request(URL_OK, { method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/json" }, body: "{not json" }),
      post({ ...GOOD, message: "" }),
      post({ ...GOOD, email: "not-an-address" }),
    ];
    for (const r of junk) expect((await call(r, env)).status).toBe(400);
    expect(global).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    // A real message still does.
    expect((await call(post(GOOD), env)).status).toBe(200);
    expect(global).toHaveBeenCalledTimes(1);
  });

  it("refuses once today's counter reaches the cap, without sending", async () => {
    const kv = fakeKv({ [quotaKey(Date.now())]: "100" });
    const { env, send } = makeEnv({ CONTACT_QUOTA: kv });
    const r = await call(post(GOOD), env);
    expect(r).toMatchObject({ status: 429, body: { error: "daily_limit" } });
    expect(Number(r.res.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(send).not.toHaveBeenCalled();
    expect(kv.put).not.toHaveBeenCalled();
  });

  it("counts a sent message, with an expiry, and only after it went", async () => {
    const key = quotaKey(Date.now());
    const kv = fakeKv({ [key]: "3" });
    const { env, send } = makeEnv({ CONTACT_QUOTA: kv });
    expect((await call(post(GOOD), env)).status).toBe(200);
    expect(send).toHaveBeenCalledTimes(1);
    expect(kv.put).toHaveBeenCalledWith(key, "4", { expirationTtl: 172800 });
  });

  it("does not count a send that failed", async () => {
    const kv = fakeKv();
    const { env, send } = makeEnv({ CONTACT_QUOTA: kv });
    send.mockRejectedValueOnce(new Error("x"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await call(post(GOOD), env)).status).toBe(502);
    err.mockRestore();
    expect(kv.put).not.toHaveBeenCalled();
  });

  it("honours CONTACT_DAILY_MAX and lets the message through when KV fails", async () => {
    const lowered = makeEnv({ CONTACT_QUOTA: fakeKv({ [quotaKey(Date.now())]: "2" }), CONTACT_DAILY_MAX: "2" });
    expect((await call(post(GOOD), lowered.env)).body.error).toBe("daily_limit");
    const broken = { get: vi.fn().mockRejectedValue(new Error("kv down")), put: vi.fn().mockRejectedValue(new Error("kv down")) };
    const { env, send } = makeEnv({ CONTACT_QUOTA: broken });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await call(post(GOOD), env)).status).toBe(200);
    err.mockRestore();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("keys the counter by UTC day and points Retry-After at UTC midnight", () => {
    const t = Date.UTC(2026, 11, 31, 23, 59, 0);
    expect(quotaKey(t)).toBe("sent:2026-12-31");
    expect(secondsToUtcMidnight(t)).toBe(60);
    expect(quotaKey(t + 60_000)).toBe("sent:2027-01-01");
  });
});

// One address could fill the day's hundred by itself (three a minute, about
// half an hour) and close the form to everyone (security audit, 24 Dec 2026).
describe("contact worker — one visitor's daily cap", () => {
  const IP = "203.0.113.7";

  it("refuses a visitor at their cap without sending and without spending the shared allowance", async () => {
    const { env: probe } = makeEnv();
    const key = await visitorKey(probe, IP, Date.now());
    const kv = fakeKv({ [key]: "5" });
    const global = vi.fn().mockResolvedValue({ success: true });
    const { env, send } = makeEnv({ CONTACT_QUOTA: kv, CONTACT_LIMITER_GLOBAL: { limit: global } });
    const r = await call(post(GOOD), env);
    expect(r).toMatchObject({ status: 429, body: { error: "daily_limit" } });
    expect(Number(r.res.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(send).not.toHaveBeenCalled();
    expect(global, "a capped visitor must not use up everyone's per-minute allowance").not.toHaveBeenCalled();
    expect(kv.put).not.toHaveBeenCalled();
  });

  it("another address is not affected by it", async () => {
    const { env: probe } = makeEnv();
    const kv = fakeKv({ [await visitorKey(probe, IP, Date.now())]: "5" });
    const { env, send } = makeEnv({ CONTACT_QUOTA: kv });
    expect((await call(post(GOOD, { ip: "198.51.100.20" }), env)).status).toBe(200);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("five messages go, the sixth is refused, and the counter only moves on a send", async () => {
    const kv = fakeKv();
    const { env, send } = makeEnv({ CONTACT_QUOTA: kv });
    for (let i = 0; i < 5; i++) expect((await call(post(GOOD), env)).status).toBe(200);
    expect((await call(post(GOOD), env)).body.error).toBe("daily_limit");
    expect(send).toHaveBeenCalledTimes(5);
    const key = await visitorKey(env, IP, Date.now());
    expect(kv.store.get(key)).toBe("5");
    expect(kv.put).toHaveBeenCalledWith(key, "1", { expirationTtl: 172800 });
    // Junk and a failed send cost the visitor nothing.
    const kv2 = fakeKv();
    const second = makeEnv({ CONTACT_QUOTA: kv2 });
    expect((await call(post({ ...GOOD, message: "" }), second.env)).status).toBe(400);
    second.send.mockRejectedValueOnce(new Error("x"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await call(post(GOOD), second.env)).status).toBe(502);
    err.mockRestore();
    expect(kv2.put).not.toHaveBeenCalled();
  });

  it("honours CONTACT_VISITOR_DAILY_MAX", async () => {
    const { env: probe } = makeEnv();
    const kv = fakeKv({ [await visitorKey(probe, IP, Date.now())]: "1" });
    const { env } = makeEnv({ CONTACT_QUOTA: kv, CONTACT_VISITOR_DAILY_MAX: "1" });
    expect((await call(post(GOOD), env)).body.error).toBe("daily_limit");
  });

  it("the stored key holds no address, changes every day, and needs the Worker's secret", async () => {
    const { env } = makeEnv();
    const t = Date.UTC(2026, 11, 24, 12, 0, 0);
    const key = await visitorKey(env, IP, t);
    expect(key).toMatch(/^visitor:2026-12-24:[0-9a-f]{24}$/);
    expect(key).not.toContain("203");
    expect(await visitorKey(env, IP, t), "stable within the day").toBe(key);
    const hash = (k: string) => k.split(":")[2];
    expect(hash(await visitorKey(env, IP, t + 86_400_000)), "unlinkable from one day to the next").not.toBe(hash(key));
    expect(hash(await visitorKey(env, "203.0.113.8", t))).not.toBe(hash(key));
    const other = makeEnv({ CONTACT_TO: "someone-else@example.test" });
    expect(hash(await visitorKey(other.env, IP, t)), "keyed: not a plain hash of the address").not.toBe(hash(key));
    // One IPv6 subscriber line is one visitor.
    expect(await visitorKey(env, "2001:db8:1:2:aaaa::1", t)).toBe(await visitorKey(env, "2001:db8:1:2:bbbb::9", t));
  });
});

describe("contact worker — validation (pure)", () => {
  it("requires a non-empty message and caps the lengths", () => {
    expect(validate({ message: "   " })).toEqual({ ok: false, error: "message_required" });
    expect(validate({ message: "x".repeat(5001) }).error).toBe("message_too_long");
    expect(validate({ message: "ok", name: "n".repeat(101) }).error).toBe("name_too_long");
    expect(validate({ message: "ok", email: "pas-une-adresse" }).error).toBe("bad_email");
    expect(validate({ message: 42 }).error).toBe("bad_message");
    expect(validate([]).ok).toBe(false);
    expect(validate(null).ok).toBe(false);
  });

  it("keeps header-bound fields on one line (no header injection)", () => {
    const v = validate({ message: "m", name: "Eve\r\nBcc: victim@example.test" });
    expect(v.ok).toBe(true);
    expect(v.value!.name).toBe("Eve Bcc: victim@example.test");
    const mail = buildEmail(v.value!, { CONTACT_TO: "o@example.test" });
    expect(mail.subject).not.toMatch(/[\r\n]/);
    expect(validate({ message: "m", email: "a@b.test\r\nBcc: x@y.test" }).error).toBe("bad_email");
  });

  it("strips control characters from the body but keeps line breaks", () => {
    const v = validate({ message: "a\u0000b\r\nc\u0007" });
    expect(v.value!.message).toBe("ab\nc");
  });

  it("helpers behave", () => {
    expect(oneLine(" a \n\t b ")).toBe("a b");
    // A LONE line break is the case that matters: "\r\n" or " \n " would also
    // be folded by the whitespace collapse, so they cannot prove the CR/LF rule.
    expect(oneLine("a\nb")).toBe("a b");
    expect(oneLine("a\rb")).toBe("a b");
    expect(validate({ message: "m", name: "Eve\nBcc: x@y.test" }).value!.name).toBe("Eve Bcc: x@y.test");
    expect(isEmail("x@y.zz")).toBe(true);
    expect(isEmail("x@y")).toBe(false);
    expect(isEmail("x y@z.test")).toBe(false);
  });

  it("removes control and bidi characters from header-bound fields", () => {
    expect(oneLine("a\u0000b\u0007c")).toBe("abc");
    expect(oneLine("a\u0085b\vc\fd")).toBe("a b c d");
    expect(oneLine("Jean\u202egnp.exe")).toBe("Jeangnp.exe");
    expect(oneLine("x\u200by")).toBe("xy");
    const mail = buildEmail(validate({ message: "m\u202ex", name: "\u202eEve\u0000" }).value!, { CONTACT_TO: "o@example.test" });
    expect(mail.subject).toBe("[t-cellar.app] Message de Eve");
    expect(mail.text.includes("\u0000") || mail.text.includes("\u202e")).toBe(false);
  });

  it("accepts printable ASCII addresses only", () => {
    expect(isEmail("x@\u0430pple.com")).toBe(false); // Cyrillic « а »
    expect(isEmail("x\u0000@y.zz")).toBe(false);
    expect(isEmail("first.last+tag@sub.example.org")).toBe(true);
  });

  it("rateKey keeps IPv4 whole and reduces IPv6 to its /64", () => {
    expect(rateKey("203.0.113.7")).toBe("203.0.113.7");
    expect(rateKey(null)).toBe("unknown");
    expect(rateKey("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(rateKey("::1")).toBe("0:0:0:0::/64");
    expect(rateKey("2001:DB8:AB:CD:1:2:3:4")).toBe("2001:db8:ab:cd::/64");
  });
});
