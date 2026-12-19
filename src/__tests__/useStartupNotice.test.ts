import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import {
  parseNoticeForLang,
  useStartupNotice,
  NOTICE_SEEN_KEY,
  audienceMatches,
} from "../hooks/useStartupNotice";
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
  const neuf = { iosStandalone: true, installPreexisted: false };
  const navigateur = { iosStandalone: false, installPreexisted: true };

  // THE SECOND LAUNCH OF A FRESH INSTALL — the defect an audit found.
  // `installPreexisted` means « has already run once », not « old », because
  // useAppUpdate writes `cave-last-build` unconditionally on the first mount.
  // An icon added today therefore looked like an old one from its second
  // launch on, and received a notice asking it to back up and reinstall for
  // nothing.
  describe("installedBefore — telling « old » apart from « launched twice »", () => {
    const AVIS = { iosStandalone: true, existingInstallOnly: true, installedBefore: "16" };

    it("excludes an install that KNOWS it was born at the fix's build or later", () => {
      expect(audienceMatches(AVIS, { ...ios, firstBuild: "16" })).toBe(false);
      expect(audienceMatches(AVIS, { ...ios, firstBuild: "22" })).toBe(false);
    });

    it("keeps an install that knows it was born BEFORE", () => {
      expect(audienceMatches(AVIS, { ...ios, firstBuild: "15" })).toBe(true);
      expect(audienceMatches(AVIS, { ...ios, firstBuild: "0" })).toBe(true);
    });

    it("restricts NOTHING when the mark is missing — the case of old installs", () => {
      // Installs predating the key's introduction have nothing recorded and
      // no data can give it back to them. They must fall back to the previous
      // behaviour: better one notice too many on a closed window than a
      // notice missing for someone who needs it.
      expect(audienceMatches(AVIS, ios)).toBe(true);
      expect(audienceMatches(AVIS, { ...ios, firstBuild: null })).toBe(true);
    });

    it("an unreadable value excludes nobody — when in doubt, show", () => {
      expect(audienceMatches(AVIS, { ...ios, firstBuild: "bientôt" })).toBe(true);
      expect(audienceMatches(AVIS, { ...ios, firstBuild: "" })).toBe(true);
    });

    it("a notice WITHOUT `installedBefore` behaves exactly as before", () => {
      const sansSeuil = { iosStandalone: true, existingInstallOnly: true };
      expect(audienceMatches(sansSeuil, { ...ios, firstBuild: "22" })).toBe(true);
      expect(audienceMatches(sansSeuil, { ...neuf, firstBuild: "22" })).toBe(false);
    });

    it("the threshold does not rescue an install that has never run", () => {
      // `existingInstallOnly` stays the first condition: the order matters.
      expect(audienceMatches(AVIS, { ...neuf, firstBuild: "0" })).toBe(false);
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
    async function chargerAvec(graine: Record<string, string>) {
      localStorage.clear();
      for (const [k, v] of Object.entries(graine)) localStorage.setItem(k, v);
      vi.resetModules();
      return await import("../hooks/useStartupNotice");
    }

    it("marks a TRULY fresh install", async () => {
      const m = await chargerAvec({});
      m.markFirstBuild("22");
      expect(localStorage.getItem("cave-first-build")).toBe("22");
    });

    it("does NOT mark an install that has already run — the heart of the guard", async () => {
      const m = await chargerAvec({ "cave-last-build": "20" });
      m.markFirstBuild("22");
      expect(localStorage.getItem("cave-first-build"),
        "stamping it would make it pass for fresh and take the notice away from it").toBeNull();
    });

    it("never overwrites an existing mark", async () => {
      const m = await chargerAvec({ "cave-first-build": "9" });
      m.markFirstBuild("22");
      expect(localStorage.getItem("cave-first-build")).toBe("9");
    });

    it("is idempotent: two calls change nothing in the result", async () => {
      const m = await chargerAvec({});
      m.markFirstBuild("22");
      m.markFirstBuild("23");
      expect(localStorage.getItem("cave-first-build")).toBe("22");
    });
  });

  it("without an audience, the notice addresses everyone (previous behaviour)", () => {
    for (const env of [ios, neuf, navigateur]) {
      expect(audienceMatches(undefined, env)).toBe(true);
      expect(audienceMatches({}, env)).toBe(true);
    }
  });

  it("iosStandalone excludes the browser, not the installed app", () => {
    expect(audienceMatches({ iosStandalone: true }, ios)).toBe(true);
    expect(audienceMatches({ iosStandalone: true }, navigateur)).toBe(false);
  });

  it("existingInstallOnly excludes a FRESH install — it does not have the defect", () => {
    expect(audienceMatches({ existingInstallOnly: true }, ios)).toBe(true);
    expect(audienceMatches({ existingInstallOnly: true }, neuf)).toBe(false);
  });

  it("both together: the only targeted audience is the pre-existing iOS install", () => {
    const a = { iosStandalone: true, existingInstallOnly: true };
    expect(audienceMatches(a, ios)).toBe(true);
    expect(audienceMatches(a, neuf)).toBe(false);
    expect(audienceMatches(a, navigateur)).toBe(false);
    expect(audienceMatches(a, { iosStandalone: false, installPreexisted: false })).toBe(false);
  });

  it("an explicit `false` restricts nothing — only `true` filters", () => {
    // A field set to false says « I express no opinion », not « the opposite ».
    expect(audienceMatches({ iosStandalone: false }, navigateur)).toBe(true);
  });

  it("the REAL notice in public/notice.json does target this audience (non-vacuity)", () => {
    // Without this, the guard above would check a function the shipped file
    // does not use.
    const n = JSON.parse(readFileSync("public/notice.json", "utf8"));
    expect(n.audience, "the shipped notice must target").toBeTruthy();
    // A NOTICE MUST CARRY ITS END. Without `expiresAt` it has none: it shows
    // until someone thinks of emptying the file, and nobody does —
    // `ThemeModeNoticeModal` stayed mounted for MONTHS after its window had
    // closed, as an empty shell, because its date lived in the code and not
    // in the data. Here it lives in the data, so it can be changed without a
    // build; it still has to exist.
    //
    // The guard does NOT require it to be in the future: that would be a time
    // bomb turning the suite red on the due date, for a notice the hook will
    // already have stopped showing on its own (parseNoticeForLang returns
    // null on a past date). What it requires is that an end has been
    // DECIDED.
    expect(n.expiresAt, "the shipped notice must carry an end date").toBeTruthy();
    expect(Number.isFinite(Date.parse(n.expiresAt)),
      "an unreadable date is ignored by the hook — so it amounts to no end").toBe(true);
    expect(audienceMatches(n.audience, ios)).toBe(true);
    expect(audienceMatches(n.audience, neuf)).toBe(false);
    expect(audienceMatches(n.audience, navigateur)).toBe(false);
    // and it speaks all six languages
    for (const code of ["fr", "en", "es", "de", "it", "pt"]) {
      expect(n[code] && n[code].title && n[code].body, `slot ${code}`).toBeTruthy();
    }
    // THE BACKUP INSTRUCTION IS THE FIRST STEP, and the guard bears on THAT
    // line. First version: a `toMatch(/[Ss]auvegard/)` on the whole body —
    // PROBED, it stayed GREEN after replacing « Sauvegardez d'abord » with
    // « Allez-y », because the text mentions the backup a SECOND time further
    // down. A guard satisfied by the surrounding prose guards nothing. What
    // matters is not that the word appears, it is that the FIRST action asked
    // for is to back up: removing the icon is not guaranteed to preserve the
    // data.
    const etape1 = (body: string) =>
      String(body).split("\n").find((l) => l.trim().startsWith("1.")) || "";
    expect(etape1(n.fr.body), "step 1 fr").toMatch(/[Ss]auvegard/);
    expect(etape1(n.en.body), "step 1 en").toMatch(/[Bb]ack up/);
    expect(etape1(n.es.body), "step 1 es").toMatch(/copia de seguridad/i);
    expect(etape1(n.de.body), "step 1 de").toMatch(/[Ss]ichern/);
    expect(etape1(n.it.body), "step 1 it").toMatch(/backup/i);
    expect(etape1(n.pt.body), "step 1 pt").toMatch(/c[óo]pia de seguran/i);
  });

  // A QUOTED PATH MUST EXIST IN THE LANGUAGE IT IS QUOTED IN.
  //
  // The first version of this notice said « Réglages → Données ». MEASURED
  // afterwards: no section is called that — it is « ☁️ Sauvegarde cloud »
  // and « Export & Import ». A user following an urgent instruction was
  // therefore looking for a screen that does not exist, and nothing in the
  // repository could flag it: the text lives in a JSON file, the labels in
  // the dictionaries, and the two did not talk to each other.
  //
  // This guard makes them talk. It does not judge the prose — it checks that
  // the QUOTED labels are the ones the app shows IN THAT LANGUAGE, so it goes
  // red just as well if the notice invents a path as if a section rename
  // leaves the notice behind.
  it("the paths quoted in the notice exist in their language's dictionary", () => {
    const n = JSON.parse(readFileSync("public/notice.json", "utf8"));
    const CITES = [
      // THE TAB, AND IT COMES FIRST BECAUSE IT IS THE ONE THAT WAS MISSING.
      // Settings has four tabs (tab_data / tab_prefs / tab_app / tab_help)
      // and the home gear opens on « prefs » — VERIFIED at line 604 of
      // HomeViewV2. Yet the three sections quoted below all live under
      // `activeTab === "data"` (lines 189, 711, 811 of SettingsModal). A
      // notice saying « tap the gear, then the ☁️ Sauvegarde cloud section »
      // therefore sends the user to a tab where it is not. Naming real
      // sections is not enough: it is the PATH that must be complete.
      "tab_data",
      "sec_cloud", "sec_export_import", "btn_export_json",
      // THE CATALOGUE IS A SEPARATE STORAGE, hence a separate backup.
      // It lives in its OWN IndexedDB database (`cave-catalogue`, see
      // utils/catalogueStore.ts) and its own cloud stream: a JSON export of
      // the cellar does not contain it. A notice saying « back up » without
      // naming it would let the user delete the app believing they had
      // everything.
      "sec_catalogue", "cat_cloud_save", "cat_cloud_restore", "btn_cat_export",
    ];
    let verifies = 0;
    for (const code of ["fr", "en", "es", "de", "it", "pt"]) {
      const dico = readFileSync(`src/i18n/${code}.ts`, "utf8");
      const body = String(n[code].body);
      for (const cle of CITES) {
        const m = dico.match(new RegExp(`\\b${cle}: *"([^"]*)"`));
        expect(m, `${cle} not found in src/i18n/${code}.ts`).toBeTruthy();
        const libelle = m![1]!;
        expect(body, `${code} must quote ${cle} = « ${libelle} »`).toContain(libelle);
        verifies++;
      }
    }
    // Non-vacuity: a loop that does not run is green for nothing.
    expect(verifies).toBe(48);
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
    const bouton = home.slice(i, i + 400);
    expect(bouton, "the cloud must open the backups tab")
      .toContain('setSettingsTab("data")');
    // Non-vacuity: a truncated slice could contain the call by chance without
    // being the button; we require it to carry its label as well.
    expect(bouton, "the slice must really be THIS button").toContain("sec_cloud");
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
