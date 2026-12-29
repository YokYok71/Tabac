// Taste profile.
//
// Synthesises two signals the user already records — star ratings by tobacco
// family (category) and the aroma wheel — into a compact "who you are as a
// smoker" profile. Pure derivation from existing data; no new stored field,
// no network. Rendered as a "Votre profil" section on the Home screen.
//
// It also returned, until 29 Dec 2026, a `top` list (the tobaccos best
// matching the profile, with its scoring) and two counters, `ratedCount` and
// `aromaSessions`. No view ever read them, only this module's tests — the
// "dead but tested" shape knip cannot see. Removed on the user's decision:
// a computed field nothing displays is deleted.

import { sanitizeAromas } from "./aromas.ts";

export interface FamilyPref { category: string; avg: number; count: number; }
export interface AromaPref { key: string; count: number; }
export interface TasteProfile {
  families: FamilyPref[];    // categories ranked by average rating, desc
  aromas: AromaPref[];       // signature aromas (top 5), desc by frequency
}

// Sessions rated at least this high define the user's PREFERRED aromas
// (what they enjoy), falling back to all sessions when there are too few.
var FAV_RATING = 4;

export function computeTasteProfile(
  tobaccos: any[] | null | undefined,
  sessions: any[] | null | undefined,
): TasteProfile {
  var empty: TasteProfile = { families: [], aromas: [] };
  if (!Array.isArray(tobaccos)) return empty;
  var sess = Array.isArray(sessions) ? sessions : [];

  // ── families ranked by average tobacco rating ────────────────────────────
  var famSum: Record<string, number> = Object.create(null);
  var famCnt: Record<string, number> = Object.create(null);
  tobaccos.forEach(function (t: any) {
    if (!t || t.deletedAt) return;
    var cat = String(t.category || "");
    if (!cat) return;
    var r = Number(t.rating);
    if (!(r > 0)) return;
    famSum[cat] = (famSum[cat] || 0) + r;
    famCnt[cat] = (famCnt[cat] || 0) + 1;
  });
  var families: FamilyPref[] = Object.keys(famCnt).map(function (c) {
    var cnt = famCnt[c] as number;
    return { category: c, avg: Math.round(((famSum[c] as number) / cnt) * 10) / 10, count: cnt };
  }).sort(function (a, b) {
    if (b.avg !== a.avg) return b.avg - a.avg;
    if (b.count !== a.count) return b.count - a.count;
    return a.category < b.category ? -1 : a.category > b.category ? 1 : 0;
  });

  // ── signature aromas (prefer favourite sessions) ─────────────────────────
  function tally(rows: any[]): { items: AromaPref[]; tagged: number } {
    var counts: Record<string, number> = Object.create(null);
    var tagged = 0;
    rows.forEach(function (s: any) {
      var a = sanitizeAromas(s && s.aromas);
      if (a.length === 0) return;
      tagged += 1;
      a.forEach(function (k) { counts[k] = (counts[k] || 0) + 1; });
    });
    var items = Object.keys(counts).map(function (k) {
      return { key: k, count: counts[k] as number };
    }).sort(function (a, b) {
      if (b.count !== a.count) return b.count - a.count;
      return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
    });
    return { items: items, tagged: tagged };
  }
  var favTally = tally(sess.filter(function (s: any) { return s && Number(s.rating) >= FAV_RATING; }));
  var allTally = tally(sess);
  // Prefer the aromas of your favourite (>=4★) sessions; fall back to all
  // sessions only when there aren't enough favourites to be representative.
  var aromas = (favTally.tagged >= 3 ? favTally.items : allTally.items).slice(0, 5);

  return { families: families, aromas: aromas };
}
