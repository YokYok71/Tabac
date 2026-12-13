// public/.well-known/security.txt (RFC 9116) tells a security researcher how
// to report a flaw: the private GitHub advisory channel SECURITY.md describes.
// Cloudflare's dashboard suggested it on 13 Dec 2026; it lives HERE rather
// than in Cloudflare so it is versioned with the code, like everything else
// a reviewer can check.
//
// THE FIELD THAT ROTS IS `Expires` — RFC 9116 requires it, and a file past its
// date is to be treated as stale. This test goes red 30 days BEFORE it, so the
// renewal is a one-line commit made in time, not a lapse nobody notices.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const TXT = readFileSync("public/.well-known/security.txt", "utf8");
const field = (name: string) =>
  TXT.split("\n").filter((l) => l.startsWith(name + ":")).map((l) => l.slice(name.length + 1).trim());

describe("security.txt", () => {
  it("names the private reporting channel and the policy", () => {
    expect(field("Contact")).toEqual(["https://github.com/YokYok71/Tabac/security/advisories/new"]);
    expect(field("Policy")).toEqual(["https://github.com/YokYok71/Tabac/blob/main/SECURITY.md"]);
  });

  it("its Canonical URL is on the domain the site is actually served from", () => {
    const host = readFileSync("public/CNAME", "utf8").trim();
    expect(field("Canonical")).toEqual([`https://${host}/.well-known/security.txt`]);
  });

  it("has exactly one Expires, in the future and not within 30 days — renew it", () => {
    const exp = field("Expires");
    expect(exp.length).toBe(1);
    const t = Date.parse(exp[0]!);
    expect(Number.isNaN(t), "Expires is not a date").toBe(false);
    const days = (t - Date.now()) / 86400000;
    expect(days, `security.txt expires in ${Math.floor(days)} days: move Expires forward (at most a year)`).toBeGreaterThan(30);
    expect(days, "RFC 9116 recommends an Expires less than a year away").toBeLessThan(366);
  });
});
