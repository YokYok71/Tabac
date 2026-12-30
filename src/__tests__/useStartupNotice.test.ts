import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import {
  parseNoticeForLang,
  useStartupNotice,
  NOTICE_SEEN_KEY,
  audienceMatches,
  buildStamp,
  readFirstBuild,
} from "../hooks/useStartupNotice";
import { APP_BUILD, APP_VERSION } from "../constants";
import { LANGUAGES } from "../i18n/languages";
import { readFileSync } from "node:fs";

// ── parseNoticeForLang (pure) ─────────────────────────────────────────────────

describe("parseNoticeForLang", () => {
  it("returns null on empty / undefined / non-object input", () => {
    expect(parseNoticeForLang(null, "fr")).toBeNull();
    expect(parseNoticeForLang(undefined, "fr")).toBeNull();
    expect(parseNoticeForLang("string", "fr")).toBeNull();
    expect(parseNoticeForLang(42, "fr")).toBeNull();
    expect(parseNoticeForLang({}, "fr")).toBeNull();
  });

  it("returns null when id is missing or empty", () => {
    expect(parseNoticeForLang({ fr: { body: "hi" } }, "fr")).toBeNull();
    expect(parseNoticeForLang({ id: "", fr: { body: "hi" } }, "fr")).toBeNull();
    expect(parseNoticeForLang({ id: "   ", fr: { body: "hi" } }, "fr")).toBeNull();
  });

  it("returns null when both fr and en are missing or empty", () => {
    expect(parseNoticeForLang({ id: "x" }, "fr")).toBeNull();
    expect(parseNoticeForLang({ id: "x", fr: {}, en: {} }, "fr")).toBeNull();
    expect(parseNoticeForLang({ id: "x", fr: { title: "" }, en: { body: "  " } }, "fr")).toBeNull();
  });

  it("picks the matching language slot", () => {
    const raw = {
      id: "abc",
      fr: { title: "Bonjour", body: "Salut" },
      en: { title: "Hello", body: "Hi" },
    };
    expect(parseNoticeForLang(raw, "fr")).toEqual({
      id: "abc",
      tone: "info",
      title: "Bonjour",
      body: "Salut",
    });
    expect(parseNoticeForLang(raw, "en")).toEqual({
      id: "abc",
      tone: "info",
      title: "Hello",
      body: "Hi",
    });
  });

  it("falls back to the other language when the requested slot is empty", () => {
    const raw = { id: "abc", fr: { title: "Bonjour", body: "Salut" } };
    const parsed = parseNoticeForLang(raw, "en");
    expect(parsed).not.toBeNull();
    expect(parsed!.title).toBe("Bonjour");
  });

  it("resolves the es/de/it slot when present", () => {
    const raw = {
      id: "abc",
      fr: { title: "Bonjour" }, en: { title: "Hello" },
      es: { title: "Hola" }, de: { title: "Hallo" }, it: { title: "Ciao" },
    };
    expect(parseNoticeForLang(raw, "es")!.title).toBe("Hola");
    expect(parseNoticeForLang(raw, "de")!.title).toBe("Hallo");
    expect(parseNoticeForLang(raw, "it")!.title).toBe("Ciao");
  });

  it("es/de/it fall back to en then fr when their slot is absent", () => {
    // en present, fr present, no es → es resolves to en (not fr)
    const rawEn = { id: "a", fr: { title: "Bonjour" }, en: { title: "Hello" } };
    expect(parseNoticeForLang(rawEn, "de")!.title).toBe("Hello");
    // only fr present → de resolves to fr
    const rawFr = { id: "b", fr: { title: "Bonjour" } };
    expect(parseNoticeForLang(rawFr, "it")!.title).toBe("Bonjour");
  });

  it("accepts info / success / warn / error tones", () => {
    const base = { id: "x", fr: { body: "hi" } };
    expect(parseNoticeForLang({ ...base, tone: "info" }, "fr")!.tone).toBe("info");
    expect(parseNoticeForLang({ ...base, tone: "success" }, "fr")!.tone).toBe("success");
    expect(parseNoticeForLang({ ...base, tone: "warn" }, "fr")!.tone).toBe("warn");
    expect(parseNoticeForLang({ ...base, tone: "error" }, "fr")!.tone).toBe("error");
  });

  it("falls back to info on an unknown tone", () => {
    const raw = { id: "x", tone: "nuclear", fr: { body: "hi" } };
    expect(parseNoticeForLang(raw, "fr")!.tone).toBe("info");
  });

  it("returns null when expiresAt is in the past", () => {
    const raw = { id: "x", expiresAt: "2020-01-01T00:00:00Z", fr: { body: "hi" } };
    expect(parseNoticeForLang(raw, "fr")).toBeNull();
  });

  it("returns the notice when expiresAt is in the future", () => {
    const raw = { id: "x", expiresAt: "2999-01-01T00:00:00Z", fr: { body: "hi" } };
    expect(parseNoticeForLang(raw, "fr")).not.toBeNull();
  });

  it("ignores a malformed expiresAt and still shows the notice", () => {
    const raw = { id: "x", expiresAt: "not-a-date", fr: { body: "hi" } };
    expect(parseNoticeForLang(raw, "fr")).not.toBeNull();
  });

  it("trims whitespace from title and body", () => {
    const raw = { id: "x", fr: { title: "  Hi  ", body: "  hello world  " } };
    const parsed = parseNoticeForLang(raw, "fr")!;
    expect(parsed.title).toBe("Hi");
    expect(parsed.body).toBe("hello world");
  });
});

// ── useStartupNotice hook ─────────────────────────────────────────────────────

describe("useStartupNotice", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function mockFetch(payload: any, ok = true) {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve({
          ok,
          json: () => Promise.resolve(payload),
        }),
      ),
    );
  }

  it("renders nothing for an empty notice.json", async () => {
    mockFetch({});
    const { result } = renderHook(() => useStartupNotice("fr"));
    await waitFor(() => {
      expect(result.current.notice).toBeNull();
    });
  });

  it("surfaces a fresh notice", async () => {
    mockFetch({
      id: "2026-06-12",
      tone: "warn",
      fr: { title: "Avis", body: "Bonjour" },
    });
    const { result } = renderHook(() => useStartupNotice("fr"));
    await waitFor(() => {
      expect(result.current.notice).not.toBeNull();
    });
    expect(result.current.notice!.id).toBe("2026-06-12");
    expect(result.current.notice!.tone).toBe("warn");
    expect(result.current.notice!.title).toBe("Avis");
    expect(result.current.notice!.body).toBe("Bonjour");
  });

  it("does NOT show a notice the user has already dismissed", async () => {
    localStorage.setItem(NOTICE_SEEN_KEY, "2026-06-12");
    mockFetch({
      id: "2026-06-12",
      fr: { body: "Bonjour" },
    });
    const { result } = renderHook(() => useStartupNotice("fr"));
    // Give the microtask queue a chance to drain
    await new Promise(r => setTimeout(r, 10));
    expect(result.current.notice).toBeNull();
  });

  it("DOES show a notice when the dismissed id differs from the current one", async () => {
    localStorage.setItem(NOTICE_SEEN_KEY, "old-id");
    mockFetch({
      id: "new-id",
      fr: { body: "Bonjour" },
    });
    const { result } = renderHook(() => useStartupNotice("fr"));
    await waitFor(() => {
      expect(result.current.notice).not.toBeNull();
    });
    expect(result.current.notice!.id).toBe("new-id");
  });

  it("dismiss() persists the id and hides the notice", async () => {
    mockFetch({
      id: "abc",
      fr: { body: "Bonjour" },
    });
    const { result } = renderHook(() => useStartupNotice("fr"));
    await waitFor(() => {
      expect(result.current.notice).not.toBeNull();
    });
    act(() => {
      result.current.dismiss();
    });
    expect(result.current.notice).toBeNull();
    expect(localStorage.getItem(NOTICE_SEEN_KEY)).toBe("abc");
  });

  it("silently swallows fetch failures (no banner, no throw)", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("offline"))));
    const { result } = renderHook(() => useStartupNotice("fr"));
    await new Promise(r => setTimeout(r, 10));
    expect(result.current.notice).toBeNull();
  });

  it("silently swallows non-OK HTTP responses", async () => {
    mockFetch({}, false);
    const { result } = renderHook(() => useStartupNotice("fr"));
    await new Promise(r => setTimeout(r, 10));
    expect(result.current.notice).toBeNull();
  });

  it("uses a cache-busting query string so the SW bypass triggers", async () => {
    const fetchSpy = vi.fn(() =>
      Promise.resolve({ ok: true, json: () => Promise.resolve({}) }),
    );
    vi.stubGlobal("fetch", fetchSpy);
    renderHook(() => useStartupNotice("fr"));
    await new Promise(r => setTimeout(r, 10));
    expect(fetchSpy).toHaveBeenCalled();
    const firstCall = fetchSpy.mock.calls[0] as unknown as [string, ...unknown[]];
    const url = firstCall[0];
    expect(url).toContain("notice.json");
    expect(url).toContain("?_v=");
  });
});

/**
 * A NOTICE'S AUDIENCE — written for a real case, not for the general one.
 *
 * `apple-mobile-web-app-status-bar-style` is read AT THE MOMENT the app is
 * added to the home screen, not on load. MEASURED on the user's iPad: build
 * 20 shown, Safari SHARP, installed app BLURRY, never reinstalled. An install
 * predating build 16 therefore keeps the veil, and NO bump can do anything
 * about it — an update is a reload, and that reload has already happened.
 * Those users must be told, and ONLY them: a fresh install gets the right
 * setting from the start.
 */
describe("audienceMatches", () => {
  const ios = { iosStandalone: true, installPreexisted: true };
  const fresh = { iosStandalone: true, installPreexisted: false };
  const browser = { iosStandalone: false, installPreexisted: true };

  // THE SECOND LAUNCH OF A FRESH INSTALL — the defect an audit found.
  // `installPreexisted` means « has already run once », not « old », because
  // useAppUpdate writes `cave-last-build` unconditionally on the first mount.
  // An icon added today therefore looked like an old one from its second
  // launch on, and received a notice asking it to back up and reinstall for
  // nothing.
  describe("installedBefore — telling « old » apart from « launched twice »", () => {
    const NOTICE = { iosStandalone: true, existingInstallOnly: true, installedBefore: "1.1.16" };

    it("excludes an install that KNOWS it was born at the fix's build or later", () => {
      expect(audienceMatches(NOTICE, { ...ios, firstBuild: "1.1.16" })).toBe(false);
      expect(audienceMatches(NOTICE, { ...ios, firstBuild: "1.1.84" })).toBe(false);
      expect(audienceMatches(NOTICE, { ...ios, firstBuild: "1.2.36" })).toBe(false);
    });

    it("keeps an install that knows it was born BEFORE", () => {
      expect(audienceMatches(NOTICE, { ...ios, firstBuild: "1.1.15" })).toBe(true);
      expect(audienceMatches(NOTICE, { ...ios, firstBuild: "1.0.99" })).toBe(true);
    });

    // THE COUNTER RESTARTS AT EVERY MINOR VERSION. The comparison was build
    // against build, and the shipped notice said "16" for 1.1 build 16: an
    // icon added at 1.2 build 5 read as « older than 16 » and was asked, at
    // its second launch, to back up and reinstall an app that had nothing
    // wrong. These are the cases the old comparison got backwards.
    it("a LATER version with a SMALLER build number is newer, not older", () => {
      expect(audienceMatches(NOTICE, { ...ios, firstBuild: "1.2.0" })).toBe(false);
      expect(audienceMatches(NOTICE, { ...ios, firstBuild: "1.2.5" })).toBe(false);
      expect(audienceMatches(NOTICE, { ...ios, firstBuild: "1.3.2" })).toBe(false);
      expect(audienceMatches(NOTICE, { ...ios, firstBuild: "2.0.0" })).toBe(false);
    });

    // The marks ALREADY on devices are bare build numbers, written by 1.1
    // from build 23 and by 1.2 up to build 35. Read as the earliest build
    // that can have written them.
    describe("a bare mark, as recorded before 1.2 build 36", () => {
      it("below 23 can only be 1.2 — the installs the old comparison got wrong", () => {
        for (const n of ["0", "5", "15", "16", "22"]) {
          expect(readFirstBuild(n), n).toEqual([1, 2, parseInt(n, 10)]);
          expect(audienceMatches(NOTICE, { ...ios, firstBuild: n }), n).toBe(false);
        }
      });
      it("from 23 up is read as 1.1, the OLDER of its two possible readings", () => {
        expect(readFirstBuild("23")).toEqual([1, 1, 23]);
        expect(readFirstBuild("84")).toEqual([1, 1, 84]);
        // Against this notice both readings are past the fix anyway.
        expect(audienceMatches(NOTICE, { ...ios, firstBuild: "30" })).toBe(false);
        // Where they disagree, the older reading wins and the notice SHOWS:
        // one too many, never one missing.
        const later = { ...NOTICE, installedBefore: "1.2.10" };
        expect(audienceMatches(later, { ...ios, firstBuild: "30" })).toBe(true);
        expect(audienceMatches(later, { ...ios, firstBuild: "5" })).toBe(true);
        expect(audienceMatches(later, { ...ios, firstBuild: "12" })).toBe(false);
      });
    });

    it("a BARE threshold restricts nothing — it names a different build in every version", () => {
      const bare = { ...NOTICE, installedBefore: "16" };
      expect(audienceMatches(bare, { ...ios, firstBuild: "1.2.36" })).toBe(true);
      expect(audienceMatches(bare, { ...ios, firstBuild: "22" })).toBe(true);
    });

    it("the stamp this build writes is a full one", () => {
      expect(buildStamp("1.2", "36")).toBe("1.2.36");
      expect(readFirstBuild(buildStamp(APP_VERSION, APP_BUILD))).toEqual(
        [...APP_VERSION.split(".").map(Number), Number(APP_BUILD)]);
    });

    it("restricts NOTHING when the mark is missing — the case of old installs", () => {
      // Installs predating the key's introduction have nothing recorded and
      // no data can give it back to them. They must fall back to the previous
      // behaviour: better one notice too many on a closed window than a
      // notice missing for someone who needs it.
      expect(audienceMatches(NOTICE, ios)).toBe(true);
      expect(audienceMatches(NOTICE, { ...ios, firstBuild: null })).toBe(true);
    });

    it("an unreadable value excludes nobody — when in doubt, show", () => {
      expect(audienceMatches(NOTICE, { ...ios, firstBuild: "bientôt" })).toBe(true);
      expect(audienceMatches(NOTICE, { ...ios, firstBuild: "" })).toBe(true);
    });

    it("a notice WITHOUT `installedBefore` behaves exactly as before", () => {
      const noThreshold = { iosStandalone: true, existingInstallOnly: true };
      expect(audienceMatches(noThreshold, { ...ios, firstBuild: "1.2.22" })).toBe(true);
      expect(audienceMatches(noThreshold, { ...fresh, firstBuild: "1.2.22" })).toBe(false);
    });

    it("the threshold does not rescue an install that has never run", () => {
      // `existingInstallOnly` stays the first condition: the order matters.
      expect(audienceMatches(NOTICE, { ...fresh, firstBuild: "1.1.0" })).toBe(false);
    });
  });

  // `markFirstBuild` READS TWO MODULE CONSTANTS, evaluated at import — so it
  // cannot be exercised without reloading the module with a prepared storage.
  //
  // THIS BLOCK EXISTS BECAUSE A PROBE STAYED GREEN. Removing the guard
  // `if (INSTALL_PREEXISTED) return;` broke NO test, whereas it is the line
  // everything depends on: without it, an old install gets stamped with the
  // current build on the first launch after the update, `installedBefore`
  // excludes it, and the notice disappears for exactly those it is meant for.
  // A guard nobody has seen go red guards nothing.
  describe("markFirstBuild — who gets the mark, and who does not", () => {
    async function loadWith(seed: Record<string, string>) {
      localStorage.clear();
      for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v);
      vi.resetModules();
      return await import("../hooks/useStartupNotice");
    }

    it("marks a TRULY fresh install", async () => {
      const m = await loadWith({});
      m.markFirstBuild("22");
      expect(localStorage.getItem("cave-first-build")).toBe("22");
    });

    it("does NOT mark an install that has already run — the heart of the guard", async () => {
      const m = await loadWith({ "cave-last-build": "20" });
      m.markFirstBuild("22");
      expect(localStorage.getItem("cave-first-build"),
        "stamping it would make it pass for fresh and take the notice away from it").toBeNull();
    });

    it("never overwrites an existing mark", async () => {
      const m = await loadWith({ "cave-first-build": "9" });
      m.markFirstBuild("22");
      expect(localStorage.getItem("cave-first-build")).toBe("9");
    });

    it("the hook stamps a fresh install with the VERSION and the build", async () => {
      // Driven through the hook, not through `markFirstBuild("…")`: what must
      // not regress is the ARGUMENT the hook passes. A bare APP_BUILD here is
      // the whole defect.
      const m = await loadWith({});
      vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("offline"))));
      try {
        renderHook(() => m.useStartupNotice("fr"));
        expect(localStorage.getItem("cave-first-build")).toBe(APP_VERSION + "." + APP_BUILD);
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it("is idempotent: two calls change nothing in the result", async () => {
      const m = await loadWith({});
      m.markFirstBuild("22");
      m.markFirstBuild("23");
      expect(localStorage.getItem("cave-first-build")).toBe("22");
    });
  });

  it("without an audience, the notice addresses everyone (previous behaviour)", () => {
    for (const env of [ios, fresh, browser]) {
      expect(audienceMatches(undefined, env)).toBe(true);
      expect(audienceMatches({}, env)).toBe(true);
    }
  });

  it("iosStandalone excludes the browser, not the installed app", () => {
    expect(audienceMatches({ iosStandalone: true }, ios)).toBe(true);
    expect(audienceMatches({ iosStandalone: true }, browser)).toBe(false);
  });

  it("existingInstallOnly excludes a FRESH install — it does not have the defect", () => {
    expect(audienceMatches({ existingInstallOnly: true }, ios)).toBe(true);
    expect(audienceMatches({ existingInstallOnly: true }, fresh)).toBe(false);
  });

  it("both together: the only targeted audience is the pre-existing iOS install", () => {
    const a = { iosStandalone: true, existingInstallOnly: true };
    expect(audienceMatches(a, ios)).toBe(true);
    expect(audienceMatches(a, fresh)).toBe(false);
    expect(audienceMatches(a, browser)).toBe(false);
    expect(audienceMatches(a, { iosStandalone: false, installPreexisted: false })).toBe(false);
  });

  it("an explicit `false` restricts nothing — only `true` filters", () => {
    // A field set to false says « I express no opinion », not « the opposite ».
    expect(audienceMatches({ iosStandalone: false }, browser)).toBe(true);
  });

  // WHAT SHIPS IN public/notice.json. The file is EMPTY today: the iOS
  // reinstall notice it carried from September 2026 was withdrawn on the
  // owner's decision (30 Dec 2026), and two guards written for THAT text went
  // with it (its first step had to be the backup; the Settings paths it quoted
  // had to exist in each dictionary). What stays is what any notice owes:
  // an end, the six languages, and a threshold that names its version.
  // The rules are run on samples too, so an empty file does not make this
  // block green for nothing.
  describe("what ships in public/notice.json", () => {
    const slot = { title: "T", body: "B" };
    const complete = {
      id: "sample", tone: "info", expiresAt: "2027-06-30T00:00:00Z",
      audience: { iosStandalone: true, existingInstallOnly: true, installedBefore: "1.2.36" },
      fr: slot, en: slot, es: slot, de: slot, it: slot, pt: slot,
    };
    function problems(n: any): string[] {
      const out: string[] = [];
      // No id = no notice: `parseNoticeForLang` returns null and nothing shows.
      if (!n || !String(n.id || "").trim()) return out;
      // A NOTICE MUST CARRY ITS END. Without `expiresAt` it shows until
      // someone thinks of emptying the file, and nobody does. Not required to
      // be in the future: that would turn the suite red on the due date, for
      // a notice the hook has already stopped showing. What is required is
      // that an end was DECIDED.
      if (!Number.isFinite(Date.parse(n.expiresAt))) out.push("no readable expiresAt");
      for (const code of LANGUAGES.map((l) => l.code)) {
        if (!(n[code] && n[code].title && n[code].body)) out.push("slot " + code + " incomplete");
      }
      const before = n.audience && n.audience.installedBefore;
      if (before != null && !/^\d+\.\d+\.\d+$/.test(String(before))) out.push("installedBefore is not <version>.<build>");
      return out;
    }

    it("the shipped file is empty, or a complete notice", () => {
      const n = JSON.parse(readFileSync("public/notice.json", "utf8"));
      expect(problems(n)).toEqual([]);
    });

    it("the rules accept a complete notice and name what a broken one lacks", () => {
      expect(problems({})).toEqual([]);
      expect(problems(complete)).toEqual([]);
      expect(problems({ ...complete, expiresAt: undefined })).toEqual(["no readable expiresAt"]);
      expect(problems({ ...complete, expiresAt: "soon" })).toEqual(["no readable expiresAt"]);
      expect(problems({ ...complete, pt: { title: "T" } })).toEqual(["slot pt incomplete"]);
      expect(problems({ ...complete, audience: { installedBefore: "16" } }))
        .toEqual(["installedBefore is not <version>.<build>"]);
    });

    it("an empty file shows nothing, in any language", () => {
      for (const code of LANGUAGES.map((l) => l.code)) expect(parseNoticeForLang({}, code)).toBeNull();
    });
  });

  // THE NOTICE STATES A ROUTE; THIS ONE HOLDS IT TO THE CODE.
  //
  // It says « touchez l'icône ☁️ en haut de l'accueil : elle ouvre
  // directement l'onglet Données » (tap the ☁️ icon at the top of Home: it
  // opens the Data tab directly). That is true today — HomeViewV2's "cloud"
  // IconBtn calls setSettingsTab("data") — and nothing else guarantees it
  // tomorrow. The label guard above cannot see it: it checks that « Données »
  // is QUOTED, not that the button leads there.
  //
  // IT IS EXACTLY THE DEFECT THAT WAS JUST COMMITTED. The notice had been
  // rewritten around the GEAR, which the named sections do not depend on: it
  // opens on « prefs », where none of them appears. Exact names at the end of
  // a wrong route are still a wrong route; a gate that looks only at the
  // names lets precisely that through.
  it("the Home cloud icon does lead to the tab the notice names", () => {
    const home = readFileSync("src/views/curator/HomeViewV2.tsx", "utf8");
    const i = home.indexOf('icon="cloud"');
    expect(i, "the cloud IconBtn must exist on Home").toBeGreaterThan(-1);
    // Sliced FORWARD over what FOLLOWS the anchor — a regex across the tag
    // stops at the first `>` of a lambda (the CatalogView lesson).
    const button = home.slice(i, i + 400);
    expect(button, "the cloud must open the backups tab")
      .toContain('setSettingsTab("data")');
    // Non-vacuity: a truncated slice could contain the call by chance without
    // being the button; we require it to carry its label as well.
    expect(button, "the slice must really be THIS button").toContain("sec_cloud");
  });

  // « ON NE PEUT PAS SCROLLER » (we cannot scroll), reported from an iPhone,
  // with a screenshot.
  //
  // MEASURED in Chromium at 390×664 (iPhone UA, navigator.standalone), with
  // the real notice: the panel was 1328 px tall for a 664 px window, its top
  // was at −328 and its bottom at 1000 — cut on BOTH SIDES — the backdrop
  // offered only 360 px of scrolling for 664 px of overflow, and the « C'est
  // noté » button was not visible. The mechanism: `Modal`'s backdrop carries
  // `overflowY:auto` AND `alignItems:center`, and a scrolling container cannot
  // reach what overflows BEFORE its origin. Centring loses the top.
  //
  // After `capHeight` + an inner region: panel 609 px, nothing cut, 751 px of
  // scrolling INSIDE the modal, button visible, start of the text reachable.
  //
  // The guard is STRUCTURAL because jsdom does no layout — it cannot
  // re-measure, it can stop the shape from coming back. Same shape as
  // « scrolls INSIDE the modal » in CatalogView.test.tsx.
  it("the notice modal caps its height and scrolls internally", () => {
    const src = readFileSync("src/views/curator/StartupNoticeModal.tsx", "utf8");
    // Sliced rather than regexed across the tag: it contains JSX braces, and a
    // `[^>]*` stops at the first `>` that comes along.
    const openTag = src.slice(src.indexOf("<Modal"), src.indexOf("ariaLabel={heading}"));
    expect(openTag, "the panel must cap its height").toContain("capHeight");
    expect(src, "the inner region owns the scrolling")
      .toMatch(/flex:\s*1,\s*minHeight:\s*0,\s*overflowY:\s*"auto"/);
    expect(src, "scrolling must not propagate to the page behind")
      .toContain('overscrollBehavior: "contain"');
    // A `vh` knows nothing of the backdrop's padding — that is the assumption
    // `capHeight` replaces.
    expect(src, "a vh assumption cannot know the backdrop")
      .not.toMatch(/maxHeight:\s*"\d+vh"/);
  });
});
