// What a merge must remember about rows that NO LONGER EXIST.
//
// A soft-deleted row carries its own tombstone (`deletedAt`), and the merge
// compares it with the other device's `updatedAt` (see `applyStagedDeletions` in
// useImportConfirm.ts). A PURGED row — trash emptied, a permanent delete, the
// 30-day sweep — leaves nothing behind, so the other device's still-live copy
// used to come straight back in the next merge, reported as « 1 tabac ajouté »,
// its deleted sessions detached and their grams never re-debited.
//
// `purgedUids` is that memory: `uid → deletedAt` of every purged row (entities,
// sessions and lots alike — uids are random, so one map serves all kinds). It
// lives INSIDE the cellar object, so it travels in backups and both devices
// learn each other's purges. The rule is the user's, the same one the merge
// applies to live tombstones: a deletion wins only when it is NEWER than the
// other copy's last modification. A row edited on the other device after the
// purge still comes back — that edit is the more recent decision.
//
// Bounded: entries older than PURGED_KEEP_DAYS are dropped (a device offline
// for over a year re-adding a row is a visible, recoverable duplicate, not a
// loss), and the map never exceeds PURGED_MAX entries (oldest dropped first).

export var PURGED_KEEP_DAYS = 400;
export var PURGED_MAX = 5000;

var DAY_MS = 86400000;

/** Keep only `string uid → ISO string`, null-prototype, bounded. */
export function sanitizePurged(v: any, nowMs?: number): Record<string, string> {
  var out: Record<string, string> = Object.create(null);
  if (!v || typeof v !== "object" || Array.isArray(v)) return out;
  var now = typeof nowMs === "number" ? nowMs : Date.now();
  var floor = now - PURGED_KEEP_DAYS * DAY_MS;
  var pairs: [string, string][] = [];
  Object.keys(v).forEach(function (k) {
    var ts = v[k];
    if (typeof k !== "string" || !k || k.length > 100) return;
    if (typeof ts !== "string") return;
    var t = Date.parse(ts);
    if (!isFinite(t) || t < floor) return;
    pairs.push([k, ts]);
  });
  if (pairs.length > PURGED_MAX) {
    pairs.sort(function (a, b) { return a[1] < b[1] ? 1 : a[1] > b[1] ? -1 : 0; });
    pairs = pairs.slice(0, PURGED_MAX);
  }
  pairs.forEach(function (p) { out[p[0]] = p[1]; });
  return out;
}

/** Union of two maps; on a shared uid the LATER deletion stamp wins. */
export function mergePurged(a: any, b: any): Record<string, string> {
  var out: Record<string, string> = Object.create(null);
  [a, b].forEach(function (m) {
    if (!m || typeof m !== "object") return;
    Object.keys(m).forEach(function (k) {
      var ts = m[k];
      if (typeof ts !== "string") return;
      if (out[k] === undefined || ts > out[k]!) out[k] = ts;
    });
  });
  return sanitizePurged(out);
}

function _uid(r: any): string {
  return r && typeof r.uid === "string" && r.uid ? r.uid : "";
}

/** Every uid → deletedAt of a TRASHED row/lot in `d` (a lot riding along with
 *  a trashed tobacco takes the tobacco's stamp). */
function _trashedUids(d: any): Record<string, string> {
  var out: Record<string, string> = Object.create(null);
  if (!d) return out;
  ["tobaccos", "pipes", "wishlist", "accessories", "sessions"].forEach(function (key) {
    (Array.isArray(d[key]) ? d[key] : []).forEach(function (r: any) {
      if (!r) return;
      var parentDel = typeof r.deletedAt === "string" ? r.deletedAt : "";
      var u = _uid(r);
      if (u && parentDel) out[u] = parentDel;
      if (key === "tobaccos" && Array.isArray(r.lots)) {
        r.lots.forEach(function (l: any) {
          var lu = _uid(l);
          var del = l && typeof l.deletedAt === "string" ? l.deletedAt : parentDel;
          if (lu && del) out[lu] = del;
        });
      }
    });
  });
  return out;
}

/** Every uid present (live or trashed) in `d`. */
function _allUids(d: any): Record<string, true> {
  var out: Record<string, true> = Object.create(null);
  if (!d) return out;
  ["tobaccos", "pipes", "wishlist", "accessories", "sessions"].forEach(function (key) {
    (Array.isArray(d[key]) ? d[key] : []).forEach(function (r: any) {
      var u = _uid(r);
      if (u) out[u] = true;
      if (key === "tobaccos" && r && Array.isArray(r.lots)) {
        r.lots.forEach(function (l: any) { var lu = _uid(l); if (lu) out[lu] = true; });
      }
    });
  });
  return out;
}

/**
 * Called by App's `save` on EVERY persist: a row that was in the TRASH in
 * `prev` and is gone from `next` was purged, so remember it. Keyed on the
 * trash rather than on "any row that vanished" — a live row only disappears by
 * being replaced, which is not a deletion the user made. Returns `next`
 * itself when nothing was purged, else a shallow copy carrying the map.
 */
export function recordPurged(prev: any, next: any, nowMs?: number): any {
  if (!next || typeof next !== "object") return next;
  var trashed = _trashedUids(prev);
  var keys = Object.keys(trashed);
  if (!keys.length) return next;
  var still = _allUids(next);
  var added: Record<string, string> = Object.create(null);
  var any = false;
  keys.forEach(function (u) {
    if (still[u]) return;
    added[u] = trashed[u]!;
    any = true;
  });
  if (!any) return next;
  var merged = mergePurged(next.purgedUids, added);
  if (typeof nowMs === "number") merged = sanitizePurged(merged, nowMs);
  return Object.assign({}, next, { purgedUids: merged });
}

/** True when `row` was purged here and is NOT newer than that purge — i.e. a
 *  stale copy the merge must not re-add. */
export function isPurgedStale(row: any, purged: Record<string, string> | null | undefined): boolean {
  var u = _uid(row);
  if (!u || !purged) return false;
  var ts = purged[u];
  if (typeof ts !== "string") return false;
  var upd = row && typeof row.updatedAt === "string" ? row.updatedAt : "";
  return !(upd > ts);
}

// ── Stamps from an IMPORTED file are claims, not facts ──────────────────────
//
// The merge decides everything by comparing `updatedAt` / `deletedAt` STRINGS
// (`entityLwwNewer`, `restoreNewerFromStaged`, `applyStagedDeletions`), and it
// took whatever the file said. A file carrying `"updatedAt": "9999-12-31…"` —
// or `"zzzz"`, which sorts after every date — won last-write-wins against
// everything, un-deleted rows the user had deleted, and went on beating every
// later genuine correction (security audit, 24 Dec 2026). No honest file holds
// such a stamp: every one the app writes is `new Date().toISOString()`.
//
// So, on the STAGED side of a merge only:
//   • a stamp later than now + STAMP_SKEW_MS becomes « now » — the row still
//     counts as fresh, but a later real edit beats it;
//   • a stamp that parses but is not in the canonical form is rewritten in it,
//     so the string comparison means what it says;
//   • an `updatedAt` that does not parse is removed (the row falls back to the
//     no-stamp rule: add-only, never overwriting);
//   • a `deletedAt` that does not parse becomes « now »: the row stays in the
//     trash, where the user can see and restore it, and leaves it in 30 days.
//
// NEVER on this device's own cellar, and never in migrateData: a device whose
// clock was once ahead would have its stamps rewritten at every launch, each
// time a new revision to upload.
//
// The skew: another device whose clock runs a few minutes ahead is ordinary.
export var STAMP_SKEW_MS = 10 * 60 * 1000;

var CANONICAL_STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/** The stamp to keep, or null when it cannot be read as a date. */
function _clampStamp(v: any, now: number): string | null {
  if (typeof v !== "string" || !v) return null;
  var t = Date.parse(v);
  if (!isFinite(t)) return null;
  if (t > now + STAMP_SKEW_MS) return new Date(now).toISOString();
  return CANONICAL_STAMP.test(v) ? v : new Date(t).toISOString();
}

function _clampRowStamps(row: any, now: number, nowIso: string): number {
  if (!row || typeof row !== "object") return 0;
  var changed = 0;
  if (row.updatedAt !== undefined) {
    var u = _clampStamp(row.updatedAt, now);
    if (u === null) { delete row.updatedAt; changed++; }
    else if (u !== row.updatedAt) { row.updatedAt = u; changed++; }
  }
  if (row.deletedAt !== undefined && row.deletedAt !== null && row.deletedAt !== "") {
    var d = _clampStamp(row.deletedAt, now);
    if (d === null) d = nowIso;
    if (d !== row.deletedAt) { row.deletedAt = d; changed++; }
  }
  return changed;
}

/** Bring every stamp of a STAGED cellar back to what a clock could have
 *  written (see above). In place; returns how many stamps were changed. */
export function clampStagedStamps(staged: any, nowMs?: number): number {
  if (!staged || typeof staged !== "object") return 0;
  var now = typeof nowMs === "number" ? nowMs : Date.now();
  var nowIso = new Date(now).toISOString();
  var changed = 0;
  ["tobaccos", "pipes", "wishlist", "accessories", "sessions"].forEach(function (key) {
    var rows = staged[key];
    if (!Array.isArray(rows)) return;
    rows.forEach(function (row: any) {
      changed += _clampRowStamps(row, now, nowIso);
      if (key === "tobaccos" && row && Array.isArray(row.lots)) {
        row.lots.forEach(function (lot: any) { changed += _clampRowStamps(lot, now, nowIso); });
      }
    });
  });
  return changed;
}

/** The same rule for a staged purge map: a purge dated in the future would
 *  delete the matching local row whatever its last edit. */
export function clampPurgedStamps(purged: Record<string, string>, nowMs?: number): Record<string, string> {
  var now = typeof nowMs === "number" ? nowMs : Date.now();
  var out: Record<string, string> = Object.create(null);
  Object.keys(purged || {}).forEach(function (uid) {
    var s = _clampStamp(purged[uid], now);
    if (s !== null) out[uid] = s;
  });
  return out;
}
