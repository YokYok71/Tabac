// « Annuler » after a delete — undo THAT delete, not the whole cellar.
//
// The 8 s undo toast used to restore a JSON snapshot of the entire cellar taken
// at delete time. Correct while nothing else happened in those 8 seconds, and
// silently destructive the moment something did: a cloud merge landing in the
// window, an edit made in another tab and adopted here, a second save of any
// kind — all of it was overwritten by the snapshot. Worse, a merge's ancestry
// claim survived the rollback, so the OTHER device was then told « Remplacer »
// was lossless and lost the same rows (sync audit, finding 1).
//
// App's `withUndo` now keeps the wholesale restore ONLY when the cellar is
// still exactly the one the delete produced, and otherwise calls
// `undoDeleteOn`, which applies the inverse of the one delete to the CURRENT
// cellar. Every kind is a soft delete except maintenance, which is a hard
// filter — its entry is put back from the pre-delete snapshot.
//
// Both paths stamp `updatedAt` on the restored row: a tombstone of this delete
// may already have reached the other device, and the merge lets the MORE
// RECENT decision win (useImportConfirm.applyStagedDeletions). Without the stamp
// the undone row would be trashed again by the next merge.

import { reDeductRestoredSessions } from "./lotUtils.ts";

// Null-prototype: `kind` arrives from call sites, and a plain object would
// resolve "constructor" to Object.prototype's (tabac-local/no-dynamic-index-plain-map).
var KIND_KEY: Record<string, string> = Object.assign(Object.create(null), {
  tobacco: "tobaccos",
  pipe: "pipes",
  accessory: "accessories",
  wish: "wishlist",
  session: "sessions",
});

function _sameId(a: any, b: any): boolean {
  return a !== undefined && a !== null && String(a) === String(b);
}

/** The pre-delete snapshot, with the restored row's `updatedAt` stamped. */
export function stampRestoredRow(before: any, kind: string, args: any[], nowIso: string): any {
  var key = KIND_KEY[kind];
  if (!before || !key || !Array.isArray(before[key])) return before;
  var id = args[0];
  var hit = false;
  var rows = before[key].map(function (r: any) {
    if (!r || !_sameId(r.id, id)) return r;
    hit = true;
    return Object.assign({}, r, { updatedAt: nowIso });
  });
  return hit ? Object.assign({}, before, { [key]: rows }) : before;
}

/**
 * The inverse of ONE delete, applied to `current`. Returns the new cellar, or
 * null when there is nothing left to undo (the row is gone — purged — or no
 * longer trashed). `before` is the pre-delete snapshot; only maintenance reads it.
 */
export function undoDeleteOn(
  current: any,
  before: any,
  kind: string,
  args: any[],
  weightUnit: string,
  nowIso: string,
): any | null {
  if (!current) return null;
  var key = KIND_KEY[kind];
  if (key) {
    var id = args[0];
    var rows = Array.isArray(current[key]) ? current[key] : [];
    var hit = false;
    var next = rows.map(function (r: any) {
      if (!r || !_sameId(r.id, id) || !r.deletedAt) return r;
      hit = true;
      var c: any = Object.assign({}, r, { updatedAt: nowIso });
      delete c.deletedAt;
      return c;
    });
    if (!hit) return null;
    var out: any = Object.assign({}, current, { [key]: next });
    // deleteSession credited the grams back; restoring re-debits them — the
    // Trash's own rule (useTrashOps.restoreFromTrash).
    if (kind === "session") out = reDeductRestoredSessions(out, [String(id)], weightUnit);
    return out;
  }
  if (kind === "lot") {
    var tobId = args[0], lotId = args[1];
    var lotHit = false;
    var tobs = (Array.isArray(current.tobaccos) ? current.tobaccos : []).map(function (t: any) {
      if (!t || !_sameId(t.id, tobId) || !Array.isArray(t.lots)) return t;
      var lots = t.lots.map(function (l: any) {
        if (!l || !_sameId(l.id, lotId) || !l.deletedAt) return l;
        lotHit = true;
        var c: any = Object.assign({}, l);
        delete c.deletedAt;
        return c;
      });
      return lotHit ? Object.assign({}, t, { lots: lots }) : t;
    });
    return lotHit ? Object.assign({}, current, { tobaccos: tobs }) : null;
  }
  if (kind === "maintenance") {
    var pipeId = args[0], entryId = args[1];
    var oldPipe = (Array.isArray(before && before.pipes) ? before.pipes : []).find(function (p: any) { return p && _sameId(p.id, pipeId); });
    var oldList: any[] = (oldPipe && Array.isArray(oldPipe.maintenance)) ? oldPipe.maintenance : [];
    var at = -1;
    for (var i = 0; i < oldList.length; i++) { if (oldList[i] && _sameId(oldList[i].id, entryId)) { at = i; break; } }
    if (at < 0) return null;
    var entry = oldList[at];
    var mHit = false;
    var pipes = (Array.isArray(current.pipes) ? current.pipes : []).map(function (p: any) {
      if (!p || !_sameId(p.id, pipeId)) return p;
      var list: any[] = Array.isArray(p.maintenance) ? p.maintenance.slice() : [];
      if (list.some(function (m: any) { return m && _sameId(m.id, entryId); })) return p;
      list.splice(Math.min(at, list.length), 0, entry);
      mHit = true;
      return Object.assign({}, p, { maintenance: list });
    });
    return mHit ? Object.assign({}, current, { pipes: pipes }) : null;
  }
  return null;
}

/** Put one lot back exactly as it was in `before` — the undo of « Marquer
 *  éliminé », applied to the current cellar. */
export function restoreLotFrom(current: any, before: any, tobId: any, lotId: any): any | null {
  var oldTob = (Array.isArray(before && before.tobaccos) ? before.tobaccos : []).find(function (t: any) { return t && _sameId(t.id, tobId); });
  var oldLot = oldTob && Array.isArray(oldTob.lots) ? oldTob.lots.find(function (l: any) { return l && _sameId(l.id, lotId); }) : null;
  if (!oldLot || !current) return null;
  var hit = false;
  var tobs = (Array.isArray(current.tobaccos) ? current.tobaccos : []).map(function (t: any) {
    if (!t || !_sameId(t.id, tobId) || !Array.isArray(t.lots)) return t;
    var lots = t.lots.map(function (l: any) {
      if (!l || !_sameId(l.id, lotId)) return l;
      hit = true;
      return oldLot;
    });
    return Object.assign({}, t, { lots: lots });
  });
  return hit ? Object.assign({}, current, { tobaccos: tobs }) : null;
}
