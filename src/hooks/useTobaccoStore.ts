import React from "react";
import { BT, BL } from "../constants.ts";
import { today, refreshSnapshotsForRemoval, readDefaultGrouped, toggleCollapseKey, monotonicId, newUid, nextBoxNumber } from "../utils.ts";
import { applyLifecycleDates } from "../utils/lotUtils.ts";
import { findDuplicateEntries } from "./useImportConfirm.ts";

var useState = React.useState;
var useRef = React.useRef;

export function useTobaccoStore({
  data,
  save,
  latestData,
  nav,
  fromWishRef,
}: {
  data: any;
  save: (d: any) => void;
  /** The FRESHEST committed cellar (App's `latestDataRef`), optional so every
   *  existing caller and test keeps working. A mutation that can run as the
   *  SECOND write inside one synchronous handler MUST build on this rather than
   *  on the render's `data`: React has not re-rendered in between, so a payload
   *  built from `data` silently overwrites the first write. See App.tsx. */
  latestData?: () => any;
  nav: (v: string, opts?: { restoreScroll?: boolean }) => void;
  fromWishRef: React.MutableRefObject<any>;
}) {
  // The base every mutation below builds on. Falls back to the render snapshot
  // when App did not hand a ref down (tests, and any future caller).
  function fresh(): any {
    return latestData ? latestData() : data;
  }
  var _f = useState(Object.assign({}, BT)),
    form = _f[0],
    setForm = _f[1];
  var _ei = useState<any>(null),
    editId = _ei[0],
    setEditId = _ei[1];
  var _d = useState<any>(null),
    detail = _d[0],
    setDetail = _d[1];
  var _lf = useState(Object.assign({}, BL)),
    lotForm = _lf[0],
    setLotForm = _lf[1];
  // « Acquérir » an envie you ALREADY own → open that tabac's fiche with the
  // add-a-lot form up, carrying the wish id so saving the lot retires it.
  // Set by InventoryListView, consumed (and cleared) by InventoryDetailView.
  var _lfr = useState<{ tobId: any; fromWishId: any } | null>(null),
    lotFormRequest = _lfr[0],
    setLotFormRequest = _lfr[1];
  // « Tu dois demander le poids si je ne le mets pas » (user, 29 Dec 2026).
  // A tobacco created without a lot gets an UNWEIGHED starter lot (see
  // `addTobacco`), and nothing asked for its weight: the user found a lot with
  // neither an initial nor a current weight. `addTobacco` now leaves this
  // request, and `CuratorStarterLotAsk` (LotFormModal.tsx, mounted once in
  // CuratorApp) opens the lot form on that lot — over the list after the
  // form, over the catalogue after a one-tap add. It carries the two OBJECTS,
  // not ids: the modal opens in the same commit as the save, and a lookup in
  // `data` would depend on which of the two renders first.
  var _sla = useState<{ tobacco: any; lot: any } | null>(null),
    starterLotAsk = _sla[0],
    setStarterLotAskState = _sla[1];
  // The request is ALSO held in a ref, readable in the same tick it is made.
  // On the iPhone home-screen app a save can redirect the whole page to Google
  // to renew the Drive sign-in (`triggerIosAutosaveReauth`); the page that
  // comes back has lost this state, so the question was never asked. App asks
  // `isStarterLotAskPending()` before that redirect and waits for the answer.
  // A state cannot serve: it is not set yet when `save()` runs.
  var starterLotAskRef = useRef<{ tobacco: any; lot: any } | null>(null);
  function setStarterLotAsk(v: { tobacco: any; lot: any } | null) {
    starterLotAskRef.current = v;
    setStarterLotAskState(v);
  }
  function isStarterLotAskPending(): boolean {
    return !!starterLotAskRef.current;
  }
  var _tg = useState(readDefaultGrouped),
    tobGrouped = _tg[0],
    setTobGrouped = _tg[1];
  var _ctg = useState<Record<string, any>>({}),
    collapsedTobGroups = _ctg[0],
    setCollapsedTobGroups = _ctg[1];

  function addTobacco(override?: any) {
    // Build on the FRESHEST committed cellar, not this render's snapshot
    // (see `fresh` above). Deliberately SHADOWS the hook-scope `data` for the
    // whole function, so every read below uses the fresh base — a partial
    // conversion is exactly how a second mutation in one handler loses the first.
    var data = fresh();
    // Optional `override` lets callers (CatalogView one-tap
    // add) inject a fully-shaped tobacco entry without staging the
    // internal `form` state first. When given, we skip `setForm(BT)`
    // (the caller isn't using the form) and skip `nav("inv")` (the
    // caller stays on the catalog).
    var source = override || form;
    if (!source.name || !source.brand) return;
    // No lot handed in: the starter lot below is created WITHOUT a weight, so
    // the user is asked for it once the tobacco is saved (`starterLotAsk`).
    var autoStarter = !(source.lots && source.lots.length);
    // Every lot must carry an `id` — the session form's lot picker uses
    // `String(l.id)` as the <option value>, and iOS Safari cannot
    // distinguish two options with the same value (e.g. "undefined") so
    // the selection silently fails. Stamp an id on the auto-created
    // starter lot, and back-fill any pre-imported lots that lack one.
    var lots = source.lots && source.lots.length
      ? source.lots.map(function (l: any) {
          var upd: any = {};
          if (!l || !l.id) upd.id = monotonicId();
          // Stamp the stable cross-device uid on a pre-imported /
          // wish-derived lot that lacks one.
          if (!l || !(typeof l.uid === "string" && l.uid)) upd.uid = newUid();
          if (!l || !l.weightInitial) upd.weightInitial = String((l && l.weightG) || "");
          // Stamp originalStatus from the lot's creation status if
          // missing — needed so the revert-to-cellar rule respects
          // jar-from-start lots. "finished" can't be an origin; we
          // assume cellar in that defensive corner.
          if (!l || !l.originalStatus) {
            upd.originalStatus = (l && l.status === "jar") ? "jar" : "cellar";
          }
          return Object.keys(upd).length ? Object.assign({}, l, upd) : l;
        })
      : [
          // A brand-new tabac (manual form, AI auto-fill, catalogue QuickAdd,
          // wishlist → inventory) gets ONE empty starter lot so it lands as an
          // ACTIVE tabac (a lot-less tabac is now classed inactive — see the
          // "active" filter). The user then edits/adds real tins on the fiche.
          //
          // The starter lot carries NO WEIGHT, and the comment
          // above finally describes what the code does. It inherited `BL`'s
          // `weightG: "50"`, so every first tobacco was created with **50 g of
          // stock the user never entered**: saving brand + name alone produced
          // `1 BOÎTES · 0,1 kg` on the Home and `50g · 1 CAVE` on the card. That
          // invented number then feeds the total weight, the maturity bar, the
          // low-stock threshold, the shopping list, the collection report's
          // weight AND value columns, and the cost per bowl. A user's very
          // first data point was false, with nothing marking it as a guess.
          //
          // WHY EMPTY AND NOT ZERO — the objection is right and the answer is
          // that they are different states. An explicit `"0"` IS an empty tin:
          // `stepAutoFinish` would close the lot on the first session and the
          // session pickers refuse it. An EMPTY value means
          // "never weighed", which the app models explicitly:
          // `isUntrackedWeight` short-circuits `stepApplyDelta` AND
          // `stepAutoFinish`, `isUsableLot` still offers the lot, and
          // `checkLotInvariants` skips its balance. Verified for this change:
          // `countActive` counts on `status !== "finished"` and never reads the
          // weight, so the tabac still lands ACTIVE — which is the whole reason
          // the starter lot exists.
          //
          // `BL` itself is deliberately UNTOUCHED: its `50` is the prefill of
          // the "add a lot" form, a field the user is looking at and can edit.
          // The defect was inheriting it where there is no field and no user.
          Object.assign({}, BL, {
            id: monotonicId(),
            uid: newUid(),
            weightG: "",
            weightInitial: "",
            datePurchased: today(),
            boxNumber: nextBoxNumber(data.tobaccos),
          }),
        ];
    var it = Object.assign({}, source, { id: data.nxT, uid: source.uid || newUid(), lots: lots, updatedAt: new Date().toISOString() });
    var nd = Object.assign({}, data, {
      tobaccos: data.tobaccos.concat([it]),
      nxT: data.nxT + 1,
    });
    if (fromWishRef.current) {
      nd = Object.assign({}, nd, {
        wishlist: (nd.wishlist || []).filter(function (w: any) {
          return w.id !== fromWishRef.current;
        }),
      });
      fromWishRef.current = null;
    }
    // A TABAC ADDED ANY OTHER WAY RETIRES ITS WISH TOO — the user's ruling,
    // 29 Dec 2026: « Je ne suis pas passé par la liste d'envie pour le
    // rajouter mais il devrait tout de même disparaître ». The form only TOLD
    // the user the tabac was on the wishlist and sent them to « Acquérir »;
    // saving anyway left a wish for something now owned. Matched by the same
    // rule as the form's banner (`findDuplicateEntries`: literal brand + name,
    // or the catalogue's canonical key), so what the banner announces is what
    // is removed. SOFT-deleted into the 30-day trash, like the wish retired by
    // `addLotToTobacco`: nothing of it travels into the new tabac here, so
    // its notes, priority and photo must stay recoverable.
    var grantedWishes = findDuplicateEntries(nd.wishlist, it.brand, it.name);
    if (grantedWishes.length) {
      var grantedIso = new Date().toISOString();
      nd = Object.assign({}, nd, {
        wishlist: (nd.wishlist || []).map(function (w: any) {
          return grantedWishes.indexOf(w) !== -1 ? Object.assign({}, w, { deletedAt: grantedIso }) : w;
        }),
      });
    }
    // BEFORE the save, not after: `save()` is what may start the redirect.
    if (autoStarter) setStarterLotAsk({ tobacco: it, lot: lots[0] });
    save(nd);
    if (!override) {
      setForm(Object.assign({}, BT));
      // The inventory list groups by brand with
      // groups COLLAPSED by default, so a just-added tobacco of a brand the
      // user hasn't expanded lands hidden inside its group. Expand it so the
      // new entry is visible on return (mirrors the catalog path).
      setCollapsedTobGroups(function (p: any) { return Object.assign({}, p, { [source.brand]: false }); });
      // Closing a sub-form: keep the user's previous list position.
      nav("inv", { restoreScroll: true });
    }
  }

  function updateTobacco() {
    // Build on the FRESHEST committed cellar, not this render's snapshot
    // (see `fresh` above). Deliberately SHADOWS the hook-scope `data` for the
    // whole function, so every read below uses the fresh base — a partial
    // conversion is exactly how a second mutation in one handler loses the first.
    var data = fresh();
    // Mirror addTobacco's required-field guard. The
    // unsaved-changes "Enregistrer" button (useUnsavedFormGuard.onSave → submit)
    // calls this directly and NEVER re-checks canSave, so without this a user
    // who cleared the name/brand then tapped Enregistrer on the back-guard would
    // silently persist an identity-broken (nameless) tobacco and navigate away.
    if (!form.name || !form.brand) return;
    save(
      Object.assign({}, data, {
        tobaccos: data.tobaccos.map(function (t: any) {
          // `lots` MUST come from the store copy, never from the
          // form. `liveData` hands the fiche a tobacco with soft-deleted lots
          // STRIPPED, the edit button seeds the form from that object, and this
          // line replaces the whole raw row — so editing a tobacco after
          // trashing one of its lots destroyed that lot permanently, silently,
          // and broke the documented 30-day restore promise. The tobacco form
          // never edits lots (they have their own modal), exactly as the pipe
          // form never edits `maintenance` — and usePipeStore has defended that
          // field this way from the start. This is the missing twin.
          return t.id === editId
            ? Object.assign({}, form, {
                id: editId,
                lots: Array.isArray(t.lots) ? t.lots : (form.lots || []),
                updatedAt: new Date().toISOString(),
              })
            : t;
        }),
      }),
    );
    setEditId(null);
    setForm(Object.assign({}, BT));
    setDetail(null);
    // Closing a sub-form: keep the user's previous list position.
    nav("inv", { restoreScroll: true });
  }

  function updateTobaccoTastingNotes(tobId: any, notes: string) {
    // Build on the FRESHEST committed cellar, not this render's snapshot
    // (see `fresh` above). Deliberately SHADOWS the hook-scope `data` for the
    // whole function, so every read below uses the fresh base — a partial
    // conversion is exactly how a second mutation in one handler loses the first.
    var data = fresh();
    var nd = Object.assign({}, data, {
      tobaccos: (data.tobaccos || []).map(function (t: any) {
        if (String(t.id) !== String(tobId)) return t;
        // Stamped like every other edit: without it a note written from the
        // session form never looked « newer » to a merge, and the other device
        // kept its blank (sync audit, finding 5).
        return Object.assign({}, t, { tastingNotes: notes, updatedAt: new Date().toISOString() });
      }),
    });
    save(nd);
  }

  /** « Ajouter à / Retirer de la liste de courses » on the fiche. Stamps
   *  `updatedAt`: a deliberate act, so last-write-wins is the right reading
   *  across devices.
   *
   *  OFF WRITES `false`, IT DOES NOT DELETE THE KEY — and deleting it was the
   *  first version. The import merge builds the row as
   *  `Object.assign({}, local, imported)`, so a key ABSENT from the newer
   *  imported row leaves the local `true` standing: a « Retirer » made on the
   *  phone would never reach the tablet, and the tabac would sit on its list
   *  for ever. An explicit `false` is carried by the same assign. */
  function setTobaccoToBuy(tobId: any, on: boolean) {
    patchTobaccoFlags(tobId, { toBuy: !!on });
  }

  /** « Plus disponible à l'achat ». Same write rules as `setTobaccoToBuy`:
   *  stamped, and OFF is an explicit `false`. */
  function setTobaccoDiscontinued(tobId: any, on: boolean) {
    // ON also clears a hand-added `toBuy`: « plus disponible » means there is
    // nothing to go and buy, and the form's hint promises the tabac leaves
    // the list. Before, a manual entry won over it (`shoppingReason` checks
    // `toBuy` first) and the tabac stayed listed under a hint that said
    // otherwise. Adding it back by hand afterwards is still possible.
    patchTobaccoFlags(tobId, on ? { discontinued: true, toBuy: false } : { discontinued: false });
  }

  /** The tri-state « À reprendre ? » (true / false / null), set from outside
   *  the form — the shopping list's « Je ne veux pas le racheter ». */
  function setTobaccoRebuy(tobId: any, value: boolean | null) {
    // « Je ne veux pas le racheter » takes a hand-added entry off too, for the
    // same reason as `setTobaccoDiscontinued`.
    if (value === false) patchTobaccoFlags(tobId, { rebuy: false, toBuy: false });
    else patchTobaccoFlags(tobId, { rebuy: value === true ? true : null });
  }

  /** The shared write behind the three flag setters above. Two things it must
   *  get right, both learned on the way here:
   *  - it REFRESHES the open fiche but never OPENS one. These setters are now
   *    called from the shopping list too, which can be open over the inventory
   *    list with no fiche at all: an unconditional `setDetail(updated)` would
   *    pop the tabac's fiche open behind the modal.
   *  - it builds on `fresh()`, like every other mutation in this store. */
  function patchTobaccoFlags(tobId: any, patch: Record<string, any>) {
    var data = fresh();
    var updated: any = null;
    var tobs = (data.tobaccos || []).map(function (t: any) {
      if (String(t.id) !== String(tobId)) return t;
      var next = Object.assign({}, t, patch, { updatedAt: new Date().toISOString() });
      updated = next;
      return next;
    });
    if (!updated) return;
    save(Object.assign({}, data, { tobaccos: tobs }));
    setDetail(function (prev: any) {
      return prev && String(prev.id) === String(tobId) ? updated : prev;
    });
  }

  function deleteTobacco(id: any) {
    // Build on the FRESHEST committed cellar, not this render's snapshot
    // (see `fresh` above). Deliberately SHADOWS the hook-scope `data` for the
    // whole function, so every read below uses the fresh base — a partial
    // conversion is exactly how a second mutation in one handler loses the first.
    var data = fresh();
    // Soft-delete. Stamps `deletedAt` so the row stays in
    // the array (and in Drive backups) but is filtered out of the
    // live ctx view. The Trash section in Settings lists deleted
    // rows for 30 days, after which the startup cleanup removes them
    // permanently. Existing undo-toast snapshot path still
    // works — undo restores the pre-delete data wholesale.
    //
    // Refresh `tobaccoSnapshot` on every session that
    // references this tabac BEFORE stamping deletedAt. Reason: as
    // soon as the row carries deletedAt, `liveData` filters it out
    // and the journal's `tobOf(id)` lookup returns undefined → the
    // entry falls back to the snapshot. If the user had renamed or
    // re-imaged the tabac after the session was logged, the snapshot
    // built at session save time is stale. Refreshing here locks in
    // the latest state the user actually saw.
    var now = new Date().toISOString();
    var target = data.tobaccos.find(function (t: any) { return t && t.id === id; });
    var nextSessions = target
      ? refreshSnapshotsForRemoval(data.sessions || [], [target], [])
      : (data.sessions || []);
    save(
      Object.assign({}, data, {
        tobaccos: data.tobaccos.map(function (t: any) {
          if (t.id !== id) return t;
          return Object.assign({}, t, { deletedAt: now });
        }),
        sessions: nextSessions,
      }),
    );
    if (detail && detail.id === id) setDetail(null);
  }

  function addLotToTobacco(tobId: any, lotOverride?: any, count?: any, opts?: { fromWishId?: any }) {
    // Build on the FRESHEST committed cellar, not this render's snapshot
    // (see `fresh` above). Deliberately SHADOWS the hook-scope `data` for the
    // whole function, so every read below uses the fresh base — a partial
    // conversion is exactly how a second mutation in one handler loses the first.
    var data = fresh();
    // `count` lets the user create several identical lots in ONE
    // save ("j'achète en une fois plusieurs lots"). Normalise the base once,
    // then clone it `n` times, each with its own monotonic id. Clamped to
    // 1..50. Backward-compatible: an omitted count means a single lot.
    var n = Math.max(1, Math.min(50, parseInt(String(count), 10) || 1));
    var base = Object.assign({}, lotOverride || lotForm);
    if (!base.datePurchased) base.datePurchased = today();
    // A lot cannot enter the inventory already finished — finished is an
    // end state reached via consumption, not a valid origin. The UI form
    // hides "finished" from the creation status picker; this clamp is a
    // defence-in-depth for programmatic callers (imports, test fixtures,
    // future helpers) so the rest of the pipeline can rely on the
    // invariant `created lot.status ∈ {"cellar", "jar"}`.
    if (base.status === "finished") base.status = "cellar";
    // Initial weight ↔ current weight mirror at creation. The lot form
    // hides the current-weight input at creation; we cross-
    // seed here so either entry path lands a coherent lot regardless of
    // which side the user / AI / import filled.
    if (!base.weightInitial && base.weightG)
      base.weightInitial = String(base.weightG);
    if (!base.weightG && base.weightInitial)
      base.weightG = String(base.weightInitial);
    // Stamp the lot's origin status at creation. Used to anchor the
    // now-removed auto-revert rule; informational only
    // (displayed in the lot edit modal, kept for future migrations /
    // analytics — see CLAUDE.md §13). Anything other than "jar" maps
    // to "cellar".
    if (!base.originalStatus) {
      base.originalStatus = base.status === "jar" ? "jar" : "cellar";
    }
    if (base.status === "jar" && !base.dateOpened) base.dateOpened = today();
    // When duplicating with a NUMERIC box number, increment it across the
    // clones (5, 6, 7…) so the physical boxes stay uniquely numbered; a
    // non-numeric or empty box number is copied verbatim.
    var boxBase = parseInt(String(base.boxNumber), 10);
    var boxIsNumeric = !isNaN(boxBase) && String(base.boxNumber).trim() === String(boxBase);
    var newLots: any[] = [];
    for (var i = 0; i < n; i++) {
      // Each clone is a DISTINCT physical tin → its OWN fresh uid
      // (never inherit base.uid, e.g. from a duplicated lot). monotonicId is the
      // per-device numeric id; uid is the stable cross-device identity.
      var clone = Object.assign({}, base, { id: monotonicId(), uid: newUid() });
      if (n > 1 && boxIsNumeric) clone.boxNumber = String(boxBase + i);
      newLots.push(clone);
    }
    var tobs = data.tobaccos.map(function (t: any) {
      if (t.id !== tobId) return t;
      var next = Object.assign({}, t, { lots: (t.lots || []).concat(newLots) });
      // Recording a new tin IS the purchase: a tabac put on the shopping list
      // by hand leaves it here. Written as an explicit `false` and stamped
      // ALWAYS — not only when this device sees the flag. It used to be
      // conditional, and the review of 26 Nov showed the gap: the phone adds
      // the tabac to the list at 10:00, the tablet (still on its 09:00 copy,
      // no flag) records the tin at 11:00 and stamps nothing, so merging the
      // phone's backup put the tabac BACK on the list. A purchase is a change
      // to the row; the merge must see it as the newer one.
      next.toBuy = false;
      next.updatedAt = new Date().toISOString();
      return next;
    });
    var nd = Object.assign({}, data, { tobaccos: tobs });
    // The lot was bought FROM a wish (« Acquérir » on a tabac already owned):
    // retire that wish in the SAME save. SOFT-deleted (`deletedAt`), into the
    // 30-day trash — the first version removed it outright, like `addTobacco`'s
    // `fromWishRef` path, but there the wish's fields travel into the new
    // tabac's form; here NOTHING from it is carried over, so its notes,
    // priority and photo were simply destroyed, beyond the reach of undo or
    // the trash. Matched by String: the id came through UI state. A cancelled
    // lot form never reaches here, so the wish survives it.
    if (opts && opts.fromWishId !== undefined && opts.fromWishId !== null) {
      var wid = String(opts.fromWishId);
      var nowIso = new Date().toISOString();
      nd = Object.assign({}, nd, {
        wishlist: (nd.wishlist || []).map(function (w: any) {
          return w && String(w.id) === wid && !w.deletedAt ? Object.assign({}, w, { deletedAt: nowIso }) : w;
        }),
      });
    }
    save(nd);
    setDetail(
      tobs.find(function (t: any) {
        return t.id === tobId;
      }),
    );
    setLotForm(Object.assign({}, BL));
  }

  function updateLotInTobacco(tobId: any, lotId: any, lotOverride?: any) {
    // Build on the FRESHEST committed cellar, not this render's snapshot
    // (see `fresh` above). Deliberately SHADOWS the hook-scope `data` for the
    // whole function, so every read below uses the fresh base — a partial
    // conversion is exactly how a second mutation in one handler loses the first.
    var data = fresh();
    // Integrity fix: locate the lot by its stable `id`, NEVER by a
    // positional index. Views hold the trash-STRIPPED lots (liveData) while
    // `data.tobaccos[].lots` is the RAW trash-inclusive array — an index
    // computed by the view points at the WRONG lot when a soft-deleted lot
    // precedes a live one (silent corruption + duplicate ids). Matching by id
    // is the documented primary-key invariant.
    var tobs = data.tobaccos.map(function (t: any) {
      if (t.id !== tobId) return t;
      // "à ne pas reprendre" (rebuy=false) is a MANUAL, per-TABAC
      // judgement — a blend you didn't like and won't buy again. Eliminating a
      // lot is a PHYSICAL act (you might toss a moldy tin of a blend you love),
      // so it no longer auto-sets rebuy. The disposed flag still marks the lot
      // (Éliminés filter, FINI pill); only the rebuy link was removed
      // (the earlier auto-behaviour was reverted — do NOT restore it).
      var newLots = t.lots.map(function (l: any) {
        if (String(l.id) !== String(lotId)) return l;
        var updated = Object.assign({}, lotOverride || lotForm);
        // Force-stamp the lot's stable id LAST — every sibling
        // update fn (updatePipe/updateTobacco/updateSession/updateMaintenance)
        // does this. The override / lotForm (default BL) carries no `id`, so
        // without this a future caller passing a partial override would drop
        // the id → an unmatchable, orphaned lot (id-present violation). No
        // behavioural change today (the sole caller carries l.id through).
        updated.id = l.id;
        // A user edit of THIS lot — the stamp the merge's per-lot
        // last-write-wins reads (useImportConfirm, lot dedup). Lots had none,
        // so opening a tin or fixing its box number on one device never
        // reached the other (sync audit, finding 5).
        updated.updatedAt = new Date().toISOString();
        // Preserve / seed the initial weight. If the user
        // never filled the field, fall back to the existing recorded
        // value, else the current weightG so the lot always carries an
        // initial-weight reference.
        if (!updated.weightInitial) {
          updated.weightInitial = String(l.weightInitial || updated.weightG || "");
        }
        // Preserve `originalStatus` across edits. The user can still
        // override it explicitly through the lot form (see
        // LotFormModal) — only that field carries the new value
        // through `updated`. Otherwise the previously-recorded value
        // is kept verbatim.
        if (!updated.originalStatus) {
          updated.originalStatus = l.originalStatus
            || (l.status === "jar" ? "jar" : "cellar");
        }
        if (updated.status === "jar" && !updated.dateOpened)
          updated.dateOpened = today();
        if (updated.status === "finished" && !updated.dateFinished)
          updated.dateFinished = today();
        // Defence in depth: leaving "finished" must always clear dateFinished + disposed.
        if (updated.status !== "finished") {
          updated.dateFinished = "";
          updated.disposed = false;
        }
        // Clear dateOpened ONLY on an actual jar/finished → cellar
        // transition. Editing a lot that was already
        // cellar (e.g. one reverted via the auto-revert rule, which
        // preserves dateOpened as historical memory per fix #23) must
        // not silently wipe that history just because the user saved
        // the form without changing the status.
        if (updated.status === "cellar" && l.status !== "cellar") {
          updated.dateOpened = "";
        }
        return updated;
      });
      return Object.assign({}, t, { lots: newLots });
    });
    save(Object.assign({}, data, { tobaccos: tobs }));
    setDetail(
      tobs.find(function (t: any) {
        return t.id === tobId;
      }),
    );
    setLotForm(Object.assign({}, BL));
  }

  function removeLot(tobId: any, lotId: any) {
    // Build on the FRESHEST committed cellar, not this render's snapshot
    // (see `fresh` above). Deliberately SHADOWS the hook-scope `data` for the
    // whole function, so every read below uses the fresh base — a partial
    // conversion is exactly how a second mutation in one handler loses the first.
    var data = fresh();
    // Soft-delete. The lot stays inside `tobacco.lots` with
    // a `deletedAt` ISO stamp; the live ctx view strips it, the Trash
    // section in Settings surfaces it for 30 days. Sessions referencing
    // the lot keep their `lotId` intact — restoring the lot re-attaches
    // them cleanly. Permanent deletion (via the Trash UI or the 30-day
    // startup cleanup) orphanises those sessions the way the old
    // hard-delete used to (lotId → "").
    var nowStr = new Date().toISOString();
    var tobs = data.tobaccos.map(function (t: any) {
      if (t.id !== tobId) return t;
      return Object.assign({}, t, {
        // Match by stable id, not positional index (see updateLotInTobacco).
        lots: (t.lots || []).map(function (l: any) {
          if (String(l.id) !== String(lotId)) return l;
          return Object.assign({}, l, { deletedAt: nowStr });
        }),
      });
    });
    save(Object.assign({}, data, { tobaccos: tobs }));
    // Mirror the liveData stripping rule when refreshing the detail
    // state so the just-soft-deleted lot disappears from the detail
    // view immediately.
    var refreshed = tobs.find(function (t: any) { return t.id === tobId; });
    if (refreshed) {
      setDetail(Object.assign({}, refreshed, {
        lots: (refreshed.lots || []).filter(function (l: any) {
          return !l || !l.deletedAt;
        }),
      }));
    }
  }

  function changeLotStatus(tobId: any, lotId: any, ns: any) {
    // Build on the FRESHEST committed cellar, not this render's snapshot
    // (see `fresh` above). Deliberately SHADOWS the hook-scope `data` for the
    // whole function, so every read below uses the fresh base — a partial
    // conversion is exactly how a second mutation in one handler loses the first.
    var data = fresh();
    var tobs = data.tobaccos.map(function (t: any) {
      if (t.id !== tobId) return t;
      // Match by stable id, not positional index (see updateLotInTobacco).
      var newLots = t.lots.map(function (l: any) {
        if (String(l.id) !== String(lotId)) return l;
        // Single source of truth: applyLifecycleDates in
        // "manual" mode clears dateOpened on cellar transitions and
        // ensures dateOpened/dateFinished are filled as appropriate.
        // Stamped: see updateLotInTobacco — a deliberate status change.
        return Object.assign(applyLifecycleDates(l, ns, "manual"), { updatedAt: new Date().toISOString() });
      });
      return Object.assign({}, t, { lots: newLots });
    });
    save(Object.assign({}, data, { tobaccos: tobs }));
    setDetail(
      tobs.find(function (t: any) {
        return t.id === tobId;
      }),
    );
  }

  function toggleTobGroup(key: any) {
    setCollapsedTobGroups(function (prev: any) {
      return toggleCollapseKey(prev, key);
    });
  }

  return {
    form,
    setForm,
    editId,
    setEditId,
    detail,
    setDetail,
    lotForm,
    setLotForm,
    tobGrouped,
    setTobGrouped,
    collapsedTobGroups,
    setCollapsedTobGroups,
    addTobacco,
    updateTobacco,
    updateTobaccoTastingNotes,
    lotFormRequest,
    setLotFormRequest,
    starterLotAsk,
    setStarterLotAsk,
    isStarterLotAskPending,
    setTobaccoToBuy,
    setTobaccoDiscontinued,
    setTobaccoRebuy,
    deleteTobacco,
    addLotToTobacco,
    updateLotInTobacco,
    removeLot,
    changeLotStatus,
    toggleTobGroup,
  };
}
