// FORK CONFIGURATION — `.env` is the one place a fork changes the four
// owner-specific values the app reads (site URL, contact address, Google
// client id, Dropbox app key). The app code reads them through
// import.meta.env (src/constants.ts); the STATIC files below cannot, so this
// test is what keeps them in step: every failure names the file to fix.
// README.md → "Forking" lists what no file can carry (Google / Dropbox /
// Cloudflare consoles).
//
// Every expected value is DERIVED from .env — nothing here restates the
// owner's values, so a fork that edits .env gets a test that checks THEIR
// copy, not ours.
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { loadEnv } from "vite";
import { join, relative } from "node:path";
import { SITE_URL, CONTACT_EMAIL, GDRIVE_CLIENT_ID, DROPBOX_APP_KEY } from "../constants.ts";

const ROOT = join(__dirname, "..", "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

// What the BUILD sees: .env, then .env.local, then the shell (loadEnv's own
// precedence) — reading .env alone turned a developer's legitimate
// .env.local override into a false failure here.
const ENV: Record<string, string> = loadEnv("test", ROOT, "VITE_");
const ENV_FILE = read(".env");

const KEYS = ["VITE_SITE_URL", "VITE_CONTACT_EMAIL", "VITE_GDRIVE_CLIENT_ID", "VITE_DROPBOX_APP_KEY"] as const;
const site = String(ENV.VITE_SITE_URL || "");
const host = (() => { try { return new URL(site).host; } catch { return ""; } })();
const email = String(ENV.VITE_CONTACT_EMAIL || "");

describe(".env — the fork configuration", () => {
  it("declares the four owner-specific values, well-formed", () => {
    for (const k of KEYS) expect(ENV_FILE, `.env must declare ${k}`).toMatch(new RegExp(`^${k}=\\S`, "m"));
    for (const k of KEYS) expect(ENV[k], `.env: ${k} is missing or empty`).toBeTruthy();
    expect(site, ".env: VITE_SITE_URL must be https://<host> with no path or trailing slash").toMatch(/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}$/);
    expect(email, ".env: VITE_CONTACT_EMAIL is not an address").toMatch(/^[^@\s]+@[^@\s]+\.[^@\s]+$/);
    expect(ENV.VITE_GDRIVE_CLIENT_ID, ".env: VITE_GDRIVE_CLIENT_ID is not a Google OAuth client id").toMatch(/\.apps\.googleusercontent\.com$/);
  });

  it("is what the app actually reads (Vite loads it for the build and the tests)", () => {
    expect(SITE_URL).toBe(site);
    expect(CONTACT_EMAIL).toBe(email);
    expect(GDRIVE_CLIENT_ID).toBe(ENV.VITE_GDRIVE_CLIENT_ID);
    expect(DROPBOX_APP_KEY).toBe(ENV.VITE_DROPBOX_APP_KEY);
  });

  it("holds nothing that looks like a secret (it is committed and bundled)", () => {
    for (const k of Object.keys(ENV)) {
      expect(k, `.env: ${k} — secrets do not belong in a committed, bundled file`).not.toMatch(/SECRET|PASSWORD|TOKEN|PRIVATE/);
    }
  });

  it("is not git-ignored, while local overrides are", () => {
    // Asked of git itself: a `.env*` or `*.env` pattern would ignore the file
    // while a line-by-line read of .gitignore still passed. --no-index: .env
    // is TRACKED, and check-ignore never reports a tracked file without it.
    const ignored = (p: string) => {
      try { execFileSync("git", ["check-ignore", "-q", "--no-index", p], { cwd: ROOT }); return true; } catch { return false; }
    };
    expect(ignored(".env"), ".gitignore must NOT ignore .env — it is the committed config").toBe(false);
    expect(ignored(".env.local"), ".gitignore must ignore .env.local").toBe(true);
  });
});

describe("static files agree with .env", () => {
  it("CNAME and public/CNAME name the host of VITE_SITE_URL", () => {
    expect(read("CNAME").trim(), "CNAME").toBe(host);
    expect(read("public/CNAME").trim(), "public/CNAME").toBe(host);
  });

  it("the contact Worker is routed on that host, and sends from its zone", () => {
    const w = read("workers/contact/wrangler.jsonc");
    const pattern = /"pattern"\s*:\s*"([^"]+)"/.exec(w)?.[1];
    const zone = /"zone_name"\s*:\s*"([^"]+)"/.exec(w)?.[1] || "";
    expect(pattern, "workers/contact/wrangler.jsonc: routes[0].pattern").toBe(`${host}/api/contact`);
    expect(host === zone || host.endsWith("." + zone), "workers/contact/wrangler.jsonc: zone_name must be the site's zone").toBe(true);
    const senders = /"allowed_sender_addresses"\s*:\s*\[([^\]]*)\]/.exec(w)?.[1] || "";
    const list = [...senders.matchAll(/"([^"]+)"/g)].map(m => m[1]!);
    expect(list.length, "workers/contact/wrangler.jsonc: allowed_sender_addresses").toBeGreaterThan(0);
    for (const a of list) expect(a.endsWith("@" + zone), `workers/contact/wrangler.jsonc: sender ${a} is not on ${zone}`).toBe(true);

    const src = read("workers/contact/src/index.js");
    expect(/DEFAULT_ALLOWED_ORIGIN = "([^"]+)"/.exec(src)?.[1], "workers/contact/src/index.js: DEFAULT_ALLOWED_ORIGIN").toBe(site);
    const from = /DEFAULT_FROM = "([^"]+)"/.exec(src)?.[1] || "";
    expect(list, "workers/contact/src/index.js: DEFAULT_FROM must be one of wrangler.jsonc's allowed_sender_addresses").toContain(from);
  });

  it("privacy.html gives the contact address in every language section", () => {
    const html = read("public/privacy.html");
    const ids = [...html.matchAll(/<div id="(sec-[a-z]{2})"/g)].map(m => m[1]!);
    expect(ids.length).toBeGreaterThanOrEqual(6);
    for (let i = 0; i < ids.length; i++) {
      const start = html.indexOf(`<div id="${ids[i]}"`);
      const end = i + 1 < ids.length ? html.indexOf(`<div id="${ids[i + 1]}"`) : html.length;
      expect(html.slice(start, end), `public/privacy.html: #${ids[i]} must link mailto:${email}`).toContain(`mailto:${email}`);
    }
  });

  it("every mailto: in public/ is the .env address", () => {
    for (const f of ["public/privacy.html", "public/licenses.html", "public/help.html", "public/changelog.html"]) {
      for (const m of read(f).matchAll(/mailto:([^"'?\s>]+)/g)) {
        expect(m[1], `${f}: mailto:${m[1]} differs from VITE_CONTACT_EMAIL`).toBe(email);
      }
    }
  });

  it("links to the site itself (a bare https origin) point at VITE_SITE_URL", () => {
    // The install steps and footers of help.html / privacy.html link the bare
    // origin; a fork that missed them sent its users to the owner's site.
    // Every third-party link in these pages has a path, so a bare origin IS a
    // link to the site.
    let seen = 0;
    for (const f of ["public/help.html", "public/privacy.html", "public/changelog.html", "public/reset.html"]) {
      for (const m of read(f).matchAll(/href="(https?:\/\/[^"/]+)\/?"/g)) {
        seen++;
        expect(m[1], `${f}: href="${m[1]}" differs from VITE_SITE_URL`).toBe(site);
      }
    }
    expect(seen, "no site link found — the pattern stopped matching").toBeGreaterThan(6);
  });

  it("security.txt's Canonical sits on the site", () => {
    const txt = read("public/.well-known/security.txt");
    expect(/^Canonical:\s*(\S+)/m.exec(txt)?.[1], "public/.well-known/security.txt: Canonical").toBe(`${site}/.well-known/security.txt`);
  });
});

describe("no copy of a .env value hard-coded in the app source", () => {
  function walk(dir: string, acc: string[] = []): string[] {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) { if (name !== "__tests__") walk(p, acc); }
      else if (/\.(ts|tsx|js|jsx)$/.test(name)) acc.push(p);
    }
    return acc;
  }
  const files = walk(join(ROOT, "src"));

  it("finds the source files (non-vacuity)", () => {
    expect(files.length).toBeGreaterThan(50);
    expect(files.some(f => f.endsWith("constants.ts"))).toBe(true);
  });

  for (const k of KEYS) {
    it(`${k} appears only through import.meta.env`, () => {
      const v = String(ENV[k] || "");
      expect(v.length).toBeGreaterThan(5);
      const hits = files.filter(f => readFileSync(f, "utf8").includes(v)).map(f => relative(ROOT, f));
      expect(hits, `literal ${k} value found — read it from constants.ts instead`).toEqual([]);
    });
  }

  it("the contact error strings take the address as {email} in every dictionary", () => {
    const dir = join(ROOT, "src/i18n");
    const dicts = readdirSync(dir).filter(f => /^[a-z]{2}\.ts$/.test(f));
    expect(dicts.length).toBeGreaterThanOrEqual(6);
    for (const f of dicts) {
      const src = readFileSync(join(dir, f), "utf8");
      for (const key of ["contact_err_unavailable", "contact_err_daily_limit"]) {
        const line = new RegExp(`${key}\\s*:\\s*"([^"]*)"`).exec(src)?.[1] || "";
        expect(line, `src/i18n/${f}: ${key} must contain {email}`).toContain("{email}");
      }
    }
  });
});
