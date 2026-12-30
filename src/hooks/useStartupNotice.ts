// On-demand broadcast banner.
//
// The app fetches `public/notice.json` at startup and displays its
// content as an inline Notice on the Home view. Editing the JSON on
// the deployed site (e.g. via a direct GitHub commit) updates the
// message for every user on their next launch — NO build / version
// bump required. The hook only fires once per mount (so the user sees
// the banner at most once per app open) and tracks the displayed id
// in localStorage so a returning user doesn't see the same message
// twice.
//
// Data shape (all fields optional, `id` required to display):
//   {
//     "id": "2026-06-12-maintenance",
//     "tone": "info" | "success" | "warn" | "error",
//     "expiresAt": "2026-06-15T00:00:00Z",
//     "fr": { "title": "...", "body": "..." },
//     "en": { "title": "...", "body": "..." },
//     "es": { … }, "de": { … }, …            // optional per-lang slots
//   }
// One optional slot per LANGUAGES code. A slot may be omitted; the resolver
// falls back requested → en → fr → any present slot, so a broadcast only
// authored in fr/en still shows (in that fallback language) to every other
// reader instead of always French.
//
// Empty file `{}` => no banner. The app gracefully falls back to no
// banner on fetch / parse failure (offline, 404, malformed JSON) so a
// broken notice never breaks the cold-start UX.
//
// Cache busting: the fetch URL appends `?_v=<timestamp>` which the SW
// recognises as a bypass (sw.js fetch handler returns early on
// `?_v=`). Without this, the SW's cache-first behaviour would pin the
// first response for every subsequent launch.

import React from "react";
import type { NoticeTone } from "../components/curator/Notice.tsx";
import { LANGUAGES } from "../i18n/languages.ts";
import { lsGet, lsSet } from "../utils/appStorage.ts";
import { APP_BUILD, APP_VERSION } from "../constants.ts";
import { IS_IOS_STANDALONE } from "../utils/platform.ts";

var useState = React.useState,
  useEffect = React.useEffect;

export interface NoticeSlot { title?: string; body?: string }
/** WHO a notice is addressed to. Absent = everyone, the previous behaviour.
 *
 *  Written for a precise, real case: `apple-mobile-web-app-status-bar-style`
 *  is READ AT THE MOMENT the app is added to the Home Screen, not at load
 *  time. MEASURED on the user's iPad — build 20 displayed, Safari sharp, the
 *  installed app hazy, never reinstalled. An install older than 1.1 build 16
 *  therefore keeps the iOS veil until the icon is removed and added again,
 *  and NO bump can do anything about it (an update is a reload, and that
 *  reload has already happened). Those users must be TOLD, and only them. */
export interface NoticeAudience {
  /** The notice only shows in the app added to the Home Screen on iOS. */
  iosStandalone?: boolean;
  /** …and only if the install ALREADY EXISTED at this build's first launch.
   *  A fresh install gets the right setting from the start: showing it the
   *  notice would be noise. */
  existingInstallOnly?: boolean;
  /** …and, when known, only if it was BORN BEFORE this build.
   *
   *  `existingInstallOnly` alone does not distinguish "old" from "launched
   *  twice" — see `INSTALL_FIRST_BUILD`. This field narrows when the data
   *  exists and changes nothing when it is missing.
   *
   *  WRITTEN `<version>.<build>` — `"1.1.16"`, never a bare `"16"`: build
   *  numbers restart at every minor version, so a bare one names a different
   *  build in each of them. A bare threshold restricts nothing (see
   *  `audienceMatches`). */
  installedBefore?: string;
}

export interface RawNotice {
  id?: string;
  tone?: NoticeTone;
  expiresAt?: string;
  audience?: NoticeAudience;
  // One optional slot per LANGUAGES code. `pt` was once missing here even
  // though the language shipped: the type refused a Portuguese slot
  // outright, so a broadcast could not be authored in it without a cast.
  // KEEP THIS LIST IN STEP WITH `LANGUAGES`.
  fr?: NoticeSlot;
  en?: NoticeSlot;
  es?: NoticeSlot;
  de?: NoticeSlot;
  it?: NoticeSlot;
  pt?: NoticeSlot;
}

export interface ActiveNotice {
  id: string;
  tone: NoticeTone;
  title: string;
  body: string;
}

export var NOTICE_SEEN_KEY = "cave-notice-seen";

/** "Did this install exist before this launch?"
 *
 *  EVALUATED AT IMPORT, and that is the only thing that makes the read
 *  reliable: `useAppUpdate` reads `cave-last-build` then REWRITES it
 *  immediately with `APP_BUILD`, in an effect. React effects run after module
 *  evaluation, so a module constant sees the value from BEFORE the overwrite,
 *  whereas an `lsGet` made from an effect would already see the new one. Do
 *  not turn this into a function called later.
 *
 *  Absent = first run of this install (or data cleared).
 *  Present = the install had already run at least once. */
export var INSTALL_PREEXISTED: boolean = (function () {
  try { return lsGet("cave-last-build") != null; } catch { return false; }
})();

/** The build at which this install was seen for the FIRST time.
 *
 *  `INSTALL_PREEXISTED` IS NOT ENOUGH, AND AN AUDIT ESTABLISHED IT. It says
 *  "this install has already run at least once", not "it predates the fix" —
 *  `useAppUpdate` writes `cave-last-build` UNCONDITIONALLY on first mount. So
 *  an icon added today, healthy since it read the corrected tag, escaped the
 *  notice at launch 1 and received it at launch 2: it was asked to back up
 *  and reinstall for nothing, until the notice expired.
 *
 *  This key is written ONCE ONLY, on the first run, and never moves again. It
 *  therefore answers the real question.
 *
 *  WHAT IT DOES NOT CATCH, stated up front: installs created BEFORE it was
 *  introduced have nothing recorded, and no data from the past can give it
 *  back to them. They fall back on `INSTALL_PREEXISTED`, i.e. on the previous
 *  behaviour — the filter only tightens going forward. It is the only honest
 *  form: better one notice too many on a closed window than a missing notice
 *  for someone who needs it. */
export var INSTALL_FIRST_BUILD_KEY = "cave-first-build";
export var INSTALL_FIRST_BUILD: string | null = (function () {
  try { return lsGet(INSTALL_FIRST_BUILD_KEY); } catch { return null; }
})();

/** Sets the mark if it is missing AND the install is fresh.
 *
 *  THE `!INSTALL_PREEXISTED` CONDITION IS THE WHOLE POINT: without it, an old
 *  install would get TODAY's build stamped on it at the first launch after
 *  the update, and would pass for fresh — the notice would disappear for
 *  precisely those it is addressed to. An install that has already run
 *  therefore keeps the key absent, and its case stays undecidable, which is
 *  the truth. */
export function markFirstBuild(build: string): void {
  if (INSTALL_PREEXISTED) return;
  if (INSTALL_FIRST_BUILD != null) return;
  try { lsSet(INSTALL_FIRST_BUILD_KEY, build); INSTALL_FIRST_BUILD = build; } catch { /* nothing */ }
}

/** `<version>.<build>` — "1.2.36". What `cave-first-build` holds since 1.2
 *  build 36, and what a notice's `installedBefore` is written in. */
export function buildStamp(version: string, build: string): string {
  return version + "." + build;
}

type Stamp = [number, number, number];

/** Strictly `major.minor.build`; anything else is unreadable (null). */
function parseStamp(v: unknown): Stamp | null {
  var m = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(v == null ? "" : v).trim());
  return m ? [parseInt(m[1]!, 10), parseInt(m[2]!, 10), parseInt(m[3]!, 10)] : null;
}

/** How a RECORDED first build is read.
 *
 *  Since 1.2 build 36 it is a full stamp. Before, the mark was the bare build
 *  number, and it was written by exactly two versions: 1.1 from build 23 (the
 *  build that introduced the key; 1.1 ended at 84) and 1.2 up to build 35. A
 *  bare number is therefore read as the EARLIEST build that can have written
 *  it — below 23 it can only be 1.2; from 23 up it may be either, and 1.1 is
 *  the older reading. Older means « shown » when the two readings disagree,
 *  which is the side to err on: one notice too many, never one missing.
 *
 *  These two numbers are HISTORY, not configuration: no future build writes a
 *  bare mark, so they never need to move. */
export function readFirstBuild(v: unknown): Stamp | null {
  var full = parseStamp(v);
  if (full) return full;
  var s = String(v == null ? "" : v).trim();
  if (!/^\d+$/.test(s)) return null;
  var n = parseInt(s, 10);
  return n >= 23 ? [1, 1, n] : [1, 2, n];
}

function stampAtLeast(a: Stamp, b: Stamp): boolean {
  for (var i = 0; i < 3; i++) {
    if (a[i]! !== b[i]!) return a[i]! > b[i]!;
  }
  return true;
}

/** Pure, hence testable without a browser: is the notice addressed to this
 *  environment? An absent field restricts nothing. */
export function audienceMatches(
  audience: NoticeAudience | undefined,
  env: { iosStandalone: boolean; installPreexisted: boolean; firstBuild?: string | null },
): boolean {
  if (!audience) return true;
  if (audience.iosStandalone === true && !env.iosStandalone) return false;
  if (audience.existingInstallOnly === true) {
    if (!env.installPreexisted) return false;
    // An install that KNOWS it was born at this build or later does not have
    // the defect the notice describes. `installedBefore` stays optional: a
    // notice that does not carry it behaves as before.
    //
    // Compared as (version, build), NOT as two build numbers. It was
    // `parseInt(first) >= parseInt(threshold)` against a notice saying "16"
    // for 1.1 build 16 — and builds restarted at 0 with 1.2, so an icon added
    // at 1.2 build 5, healthy from its first second, read as « older than 16 »
    // and was told at its second launch to back up, remove the icon and add
    // it again. The exact defect this field was written to prevent, reopened
    // by the counter. An unreadable value on either side excludes NOTHING:
    // when in doubt, show.
    var threshold = parseStamp(audience.installedBefore);
    var born = readFirstBuild(env.firstBuild);
    if (threshold && born && stampAtLeast(born, threshold)) return false;
  }
  return true;
}

function pickContent(
  raw: RawNotice,
  lang: string,
): { title: string; body: string } | null {
  // Resolve the requested language, then fall back en → fr → any
  // present slot (so a non-French reader no longer always gets the French text;
  // a fr/en-only broadcast still shows in that fallback language).
  //
  // The "any present slot" tail used to be a hardcoded list of the
  // three non-fallback languages that existed when it was written, so it froze
  // the moment a sixth shipped — a notice authored ONLY in Portuguese was
  // invisible to every other reader, while an fr-only one reached everyone.
  // Gate 15 could not see it: the array mixes a variable with codes,
  // and the gate only reads lists that are codes and nothing else.
  // Derived now, so the tail can never fall behind the registry again.
  // Duplicates are harmless — the loop stops at the first slot with content.
  var slots = raw as Record<string, NoticeSlot | undefined>;
  var order = [lang, "en", "fr"].concat(LANGUAGES.map(function (l) { return l.code; }));
  var pick: NoticeSlot | undefined;
  for (var i = 0; i < order.length; i++) {
    var s = slots[order[i]!];
    if (s && (s.title || s.body)) { pick = s; break; }
  }
  if (!pick) return null;
  var title = String(pick.title || "").trim();
  var body = String(pick.body || "").trim();
  if (!title && !body) return null;
  return { title: title, body: body };
}

function isExpired(raw: RawNotice): boolean {
  if (!raw.expiresAt) return false;
  var t = Date.parse(raw.expiresAt);
  if (isNaN(t)) return false;
  return t <= Date.now();
}

function readSeen(): string {
  try {
    return lsGet(NOTICE_SEEN_KEY) || "";
  } catch (_) {
    return "";
  }
}

function writeSeen(id: string): void {
  try {
    lsSet(NOTICE_SEEN_KEY, id);
  } catch (_) {
    /* swallow — quota / sandboxed contexts */
  }
}

// Exported for tests so the parse pipeline can be exercised without a
// mocked fetch + render harness.
export function parseNoticeForLang(
  raw: any,
  lang: string,
  now: number = Date.now(),
): ActiveNotice | null {
  if (!raw || typeof raw !== "object") return null;
  var id = String((raw as RawNotice).id || "").trim();
  if (!id) return null;
  if (isExpired(raw as RawNotice) && Date.parse((raw as RawNotice).expiresAt || "") <= now) {
    return null;
  }
  var content = pickContent(raw as RawNotice, lang);
  if (!content) return null;
  var t = (raw as RawNotice).tone;
  var tone: NoticeTone =
    t === "success" || t === "warn" || t === "error" ? t : "info";
  return { id: id, tone: tone, title: content.title, body: content.body };
}

export function useStartupNotice(lang: string) {
  var _n = useState<ActiveNotice | null>(null),
    notice = _n[0],
    setNotice = _n[1];

  useEffect(
    function () {
      var cancelled = false;
      // SET BEFORE THE FETCH, not in its response: the mark must exist even
      // when there is no notice to show, otherwise an install born during a
      // quiet period would stay undecidable for the NEXT notice. It is a no-op
      // on any install that has already run.
      // The VERSION travels with the build: the counter restarts at every
      // minor version, so a bare build cannot be compared across them.
      markFirstBuild(buildStamp(APP_VERSION, APP_BUILD));
      var url = "./notice.json?_v=" + Date.now();
      fetch(url, { cache: "no-store" })
        .then(function (r) {
          if (!r.ok) throw new Error("not ok");
          return r.json();
        })
        .then(function (raw: any) {
          if (cancelled) return;
          // The AUDIENCE before the language and before the dismissal: a
          // notice not addressed to this device must neither display nor
          // consume its dismissal id.
          if (!audienceMatches(raw && raw.audience, {
            iosStandalone: IS_IOS_STANDALONE,
            installPreexisted: INSTALL_PREEXISTED,
            firstBuild: INSTALL_FIRST_BUILD,
          })) return;
          var parsed = parseNoticeForLang(raw, lang);
          if (!parsed) return;
          if (readSeen() === parsed.id) return;
          setNotice(parsed);
        })
        .catch(function () {
          /* silent — no banner is the correct fallback */
        });
      return function () {
        cancelled = true;
      };
    },
    [lang],
  );

  function dismiss() {
    if (!notice) return;
    writeSeen(notice.id);
    setNotice(null);
  }

  return { notice: notice, dismiss: dismiss };
}
