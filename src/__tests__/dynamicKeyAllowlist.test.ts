/**
 * A DEAD LICENCE IS WORSE THAN NO LICENCE.
 *
 * `doc-check.allowlist.json` declares PREFIXES of dynamically built i18n keys
 * (`t(prefix + v)`, a `labelKey` table, an `L.<key>` access). These keys are
 * invisible to the extraction, which only sees a literal `t("…")`, so without
 * the prefix they would all show up as "never called" and drown the signal —
 * that is why the prefixes exist.
 *
 * BUT A PREFIX THAT NO LONGER SUPPRESSES ANYTHING IS NOT HARMLESS: it
 * whitewashes in advance the FIRST key of its family that will die. That is
 * exactly how `bak_word_other` survived — orphaned since the first public
 * commit, in all six languages, re-verified by the parity gate on every
 * commit, and never reported because a prefix covered it.
 *
 * MEASURED, one prefix at a time, against the real sources: of 27 declared,
 * THREE suppressed nothing (`bak_word_`, `home_mat_`, `warn_storage_`), and
 * they were removed. This file stops the next ones from settling in.
 *
 * AND IT CORRECTS A MISTAKE THAT NEARLY GOT THROUGH. An agent report claimed
 * that the `tasting_err_` family was entirely literal and that its prefix was
 * therefore useless. Measurement says the opposite: its two keys go through
 * `tr(lang, "…")`, a LOCAL helper that the extraction — which matches
 * `t("…")` — does not see. The prefix is necessary. **A prefix is not removed
 * on a reading, it is removed on a measurement.**
 *
 * The rule is therefore the same as `storageBlockedBoot.test.ts`'s for its
 * list of exempted files: an exemption must name something that exists AND
 * still needs it.
 */

import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const docChecks = require("../../scripts/docChecks.cjs");
const allowlist = JSON.parse(readFileSync("scripts/doc-check.allowlist.json", "utf8"));

/** All PRODUCTION sources, in the same scope as doc-check: excluding tests,
 *  the dictionaries themselves and the i18n registry. */
function productionSources(): string[] {
  const out: string[] = [];
  const skip = new Set(["src/i18n.ts", "src/i18n/languages.ts"]);
  function walk(dir: string) {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== "__tests__") walk(p); continue; }
      if (!/\.(ts|tsx|js|jsx)$/.test(e.name)) continue;
      if (/\.test\.(ts|tsx|js|jsx)$/.test(e.name)) continue;
      if (skip.has(p) || p.startsWith("src/i18n/")) continue;
      out.push(p);
    }
  }
  walk("src");
  return out;
}

/** The keys the extraction really sees — THE SAME extraction as the gate's.
 *  Rewriting it here would make this test a second source of truth, i.e. the
 *  drift this repo keeps paying for. */
function literallyCalledKeys(): Set<string> {
  const srcs = productionSources().map((f) => readFileSync(f, "utf8"));
  return new Set<string>(docChecks.extractTKeys(srcs));
}

/** The keys of the reference dictionary. */
function referenceKeys(): string[] {
  const fr = readFileSync("src/i18n/fr.ts", "utf8");
  return [...fr.matchAll(/^\s*([a-zA-Z0-9_]+):"/gm)].map((m) => m[1] as string);
}

describe("doc-check's dynamic prefixes are all still useful", () => {
  const prefixes: string[] = allowlist.dynamicKeyPrefixes || [];
  const keys = referenceKeys();
  const called = literallyCalledKeys();

  it("NON-VACUITY: the list and the extraction return something", () => {
    // Without this guard, an empty allowlist or a broken extraction would turn
    // every case below green while examining nothing.
    expect(prefixes.length, "no prefix declared").toBeGreaterThan(10);
    expect(keys.length, "reference dictionary unreadable").toBeGreaterThan(500);
    expect(called.size, "extraction broken").toBeGreaterThan(200);
  });

  it("every prefix names a family that EXISTS", () => {
    // A prefix without a single key is a licence for a name no longer used
    // anywhere: it would whitewash the first future key to attach to it.
    const orphelins = prefixes.filter((p) => !keys.some((k) => k.startsWith(p)));
    expect(orphelins, "prefix(es) covering no key of the dictionary").toEqual([]);
  });

  it("…and every prefix still SUPPRESSES at least one warning", () => {
    // The real rule. A prefix whose keys are all called literally hides
    // nothing today — and will hide the first one that dies tomorrow. Remove
    // it: the gate will become talkative again at the right moment.
    const inertes = prefixes.filter((p) => {
      const fam = keys.filter((k) => k.startsWith(p));
      return fam.length > 0 && fam.every((k) => called.has(k));
    });
    expect(
      inertes,
      "prefix(es) gone inert — all their keys are called literally, " +
      "so they now only whitewash a future orphan. Remove them from " +
      "scripts/doc-check.allowlist.json.",
    ).toEqual([]);
  });

  it("the dynamic keys named one by one exist too", () => {
    // Same rule on the other half of the allowlist.
    const nommees: string[] = allowlist.dynamicKeys || [];
    const absentes = nommees.filter((k) => !keys.includes(k));
    expect(absentes, "allowlisted key(s) that no longer exist").toEqual([]);
  });
});
