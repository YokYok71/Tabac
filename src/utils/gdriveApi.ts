// gdriveApi.ts — pure, React-free Drive wire-level helpers.
//
// Step 1 of the useGdriveSync split (docs/integrations.md "Drive
// refactor" plan). This module hosts everything that needs NO React
// state and NO closure over the hook: backup naming/parsing, the
// fetch-with-timeout wrapper, and the rotation pruner. The OAuth/auth
// family (tkGet/tkSet/tkClear, hint*, pkce*) deliberately stays in
// useGdriveSync.ts — it moves in step 2 (useGdriveAuth) so each step
// stays small and independently verifiable.
//
// Everything here is unit-tested in src/__tests__/gdriveApi.test.ts.

import {
  GDRIVE_FILE_PREFIX,
  GDRIVE_AUTO_FILENAME,
  GDRIVE_AUTO_PREFIX,
  GDRIVE_CATALOGUE_PREFIX,
  GDRIVE_PHOTOS_PREFIX,
  LEGACY_BACKUP_PREFIX,
} from "../constants.ts";

/**
 * A cloud file name in the CURRENT format: an old `cave-tabac-…` name (written
 * before the app became t-cellar.app, or by a device not yet updated) becomes
 * `t-cellar-…`, the rest of the name untouched. Every parser below starts
 * here, so old and new backups are typed, attributed to their device, dated
 * and rotated by one set of rules. Display and API calls keep the REAL name
 * and id — this is only ever a parsing view.
 */
export function canonBackupName(name: string): string {
  var s = String(name || "");
  return s.indexOf(LEGACY_BACKUP_PREFIX) === 0 ? GDRIVE_FILE_PREFIX + s.slice(LEGACY_BACKUP_PREFIX.length) : s;
}

// Encode top-level data counts directly in the filename so the picker
// can show them WITHOUT downloading the file. Format:
//   manual: t-cellar-YYYYMMDD-HHMMSS-t12-p5-w3-a4-j87.json
//   auto:   t-cellar-auto-YYYYMMDD-HHMMSS-t12-p5-w3-a4-j87.json   (legacy, no device id)
//   auto:   t-cellar-auto-<deviceId>-YYYYMMDD-HHMMSS-t12-…-j87.json
// Letters: t=tobaccos, p=pipes, w=wishlist, a=accessories, j=journal/sessions.
//
// The optional `deviceId` (lowercase alphanumeric token,
// no dashes) is woven into AUTO filenames only. It lets each device own
// its single auto file: gdriveSaveQuiet sweeps every auto file carrying
// THIS device's id (plus legacy unstamped ones) except the one it just
// wrote, while NEVER touching another device's stamped auto file. This
// is what fixes the "14 auto saves instead of 1" bug — see
// useGdriveSync.gdriveSaveQuiet. A MANUAL name carries the id too, as
// `-d<id>` before the counts (see the end of makeBackupName); manual backups
// still rotate over GDRIVE_MAX_MANUAL.
// LABEL-CONTRACT:start backup-filename-device-name — see scripts/label-contracts.json
/** The device NAME as it appears at the tail of a file name: accents folded,
 *  [a-z0-9] only, at most 16 characters ("" when nothing is left). Shared by
 *  the backups and the photo pack, so both read the same in the panel. */
export function deviceNameSlug(deviceName?: string | null): string {
  if (!deviceName) return "";
  // Cap the raw string BEFORE normalize() so a tampered
  // multi-MB `cave-device-name` can't force an O(n) NFD pass on every save.
  return String(deviceName).slice(0, 64).toLowerCase().normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "").slice(0, 16);
}

export function makeBackupName(
  data: any,
  type: "manual" | "auto",
  deviceId?: string,
  deviceName?: string,
  rev?: string,
): string {
  var d = new Date();
  function pad(n: number) { return String(n).padStart(2, "0"); }
  // UTC, IN THE SAME SHAPE. The stamp orders ONE device's files against each
  // other (newestStampByDevice / isSuperseded), and in LOCAL time that order
  // broke when the device changed time zone: an iPhone that backed up in
  // Paris at 18:00 and flew to New York stamped its next save « 15:00 », three
  // hours later in real time, and the iPad was not offered it until the
  // phone's local clock passed 18:00 again (sync audit, finding 4; the autumn
  // clock change opens the same gap for an hour). UTC never jumps.
  //   The FORMAT is unchanged on purpose: older builds parse `-YYYYMMDD-HHMMSS-`
  // to find an auto file's device, and one that failed to would take another
  // device's auto file for a legacy unstamped one and sweep it.
  //   One-time cost, disclosed: right after the update, a device EAST of UTC
  // can have its first new stamps sort below its last local-time ones, so
  // those new files read as superseded for at most its UTC offset (1–2 h in
  // France), then order normally. Nothing displays this stamp — the panel
  // shows the server's modifiedTime — so the switch is invisible otherwise.
  var ts = d.getUTCFullYear() + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate()) +
           "-" + pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + pad(d.getUTCSeconds());
  var nT = ((data && data.tobaccos) || []).length;
  var nP = ((data && data.pipes) || []).length;
  var nW = ((data && data.wishlist) || []).length;
  var nA = ((data && data.accessories) || []).length;
  var nJ = ((data && data.sessions) || []).length;
  var counts = "-t" + nT + "-p" + nP + "-w" + nW + "-a" + nA + "-j" + nJ;
  var prefix = type === "auto" ? GDRIVE_AUTO_PREFIX : GDRIVE_FILE_PREFIX;
  // Sanitise the device id to the [0-9a-z] charset autoFileDeviceId
  // parses back, so a tampered value can't smuggle dashes/dots that
  // would corrupt the timestamp/counts parsing.
  var didSeg = "";
  if (type === "auto" && deviceId) {
    var clean = String(deviceId).toLowerCase().replace(/[^0-9a-z]/g, "");
    if (clean) didSeg = clean + "-";
  }
  // Append the user's device NAME as a human-readable slug at the
  // END (after the counts, before `.json`) so a backup is identifiable at a
  // glance in Drive / Dropbox / the "Voir mes sauvegardes" panel. Sanitised to
  // [a-z0-9] (accents folded, everything else dropped) + capped, so it can't
  // smuggle a dash/dot that would corrupt the front-of-name deviceId parse
  // (autoFileDeviceId) — and it's parsed AROUND by parseBackupCounts' optional
  // trailing group. The NAME is display-only; the opaque `deviceId` remains the
  // convergence identity. Placed at the tail (not the prefix) so a device named
  // "auto" can't flip classifyBackup.
  var ns = deviceNameSlug(deviceName);
  var nameSeg = ns ? "-" + ns : "";
  // The cellar REVISION (see backupRev), between the timestamp and the
  // counts: every existing parser tolerates it there — autoFileDeviceId reads
  // only up to the timestamp, the counts and device-name parsers anchor on
  // `-tN-pN-…` — so a device still on an older build reads these names as
  // before. An opaque random id, not user data.
  var revSeg = "";
  if (rev) {
    var rc = String(rev).toLowerCase().replace(/[^0-9a-z]/g, "").slice(0, 16);
    if (rc) revSeg = "-r" + rc;
  }
  // A MANUAL backup carries the device id too, as `-d<id>` before the counts
  // (an auto name already has it after the prefix). Without it a manual file
  // could not be told apart from this device's own, so the guard cut every one
  // by this device's last upload — and another device's manual save, made
  // while this one uploaded, was never offered (two-device simulation, 8b).
  var manDidSeg = "";
  if (type === "manual" && deviceId) {
    var mclean = String(deviceId).toLowerCase().replace(/[^0-9a-z]/g, "");
    if (mclean) manDidSeg = "-d" + mclean;
  }
  return prefix + didSeg + ts + revSeg + manDidSeg + counts + nameSeg + ".json";
}
// LABEL-CONTRACT:end backup-filename-device-name

/** The cellar revision a backup name carries, or null for a name written
 *  before revisions existed. See makeBackupName. */
export function backupRev(name: string): string | null {
  var m = String(name || "").match(/-\d{8}-\d{6}-r([0-9a-z]+)(?:-d[0-9a-z]+)?-t\d+-p\d+-w\d+-a\d+-j\d+/);
  return m && m[1] ? m[1] : null;
}

/** The device that wrote a backup: the auto name's id after the prefix, or a
 *  manual name's `-d<id>` segment; null for a name that carries neither. */
export function backupDeviceId(name: string): string | null {
  var a = autoFileDeviceId(name);
  if (a) return a;
  // The auto-save's photo pack names its device right after the prefix.
  var pk = String(canonBackupName(name)).match(/^t-cellar-photos-([0-9a-z]+)-\d{8}-\d{6}/);
  if (pk && pk[1]) return pk[1];
  var m = String(name || "").match(/-d([0-9a-z]+)-t\d+-p\d+-w\d+-a\d+-j\d+/);
  return m && m[1] ? m[1] : null;
}

/** The `YYYYMMDDHHMMSS` a name was stamped with (the writing device's clock),
 *  or "" if absent. Comparable as a string within one device. */
function nameStamp(name: string): string {
  var m = String(name || "").match(/-(\d{8})-(\d{6})-/);
  return m ? m[1]! + m[2]! : "";
}

/**
 * For each OTHER device, the stamp of its newest file. A device's older files
 * are stragglers — the classic one is an upload that was in flight when that
 * device restored and reloaded: it lands AFTER the new page's upload, carries
 * the cellar the device had just discarded, and has the newest SERVER date, so
 * it was offered as « newer » (two-device simulation, 7b-after). The device's
 * own clock, in the name, orders its files correctly where the server date
 * cannot.
 */
function newestStampByDevice(files: any[] | null | undefined, ownDeviceId?: string | null): Record<string, string> {
  var by: Record<string, string> = Object.create(null);
  (files || []).forEach(function (f: any) {
    if (!f || !f.name || isSideStream(f.name)) return;
    var did = backupDeviceId(f.name);
    if (!did || did === ownDeviceId) return;
    var st = nameStamp(f.name);
    if (st && (!by[did] || st > by[did]!)) by[did] = st;
  });
  return by;
}
function isSuperseded(name: string, newest: Record<string, string>): boolean {
  var did = backupDeviceId(name);
  if (!did || !newest[did]) return false;
  var st = nameStamp(name);
  return !!st && st < newest[did]!;
}

/**
 * The name of a CATALOGUE file in the cloud.
 *
 * `t-cellar-catalogue-YYYYMMDD-HHMMSS[-slug].csv`, and every part of that is
 * a decision:
 *
 *  • the PREFIX is what `classifyBackup` keys on, so the file is excluded from
 *    the manual rotation, the auto sweep, the multi-device guard and the
 *    restore picker. Without it three cellar saves would DELETE
 *    the user's catalogue.
 *  • NO device id. A cellar auto-file is per-device because two devices
 *    converging on one file is the data-loss bug three separate releases were
 *    spent on; a catalogue is the opposite — one reference document for the account,
 *    which is the whole point of putting it in the cloud. It is also why the
 *    slug goes at the TAIL: `autoFileDeviceId` parses the FRONT of a name, and
 *    a slug there could be read as a device id.
 *  • the slug is the user's own file name, sanitised the way the device name
 *    is (accents folded, `[a-z0-9]` only, capped), so a tampered value cannot
 *    smuggle a dash or a dot into the timestamp.
 *  • `.csv`, not `.json`: what travels is the RAW file the user loaded, so a
 *    re-parse on the other device runs the CURRENT parser rather than
 *    replaying a cache built by an older one.
 */
export function makeCatalogueName(fileName?: string): string {
  var d = new Date();
  function pad(n: number) { return String(n).padStart(2, "0"); }
  var ts = d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) +
           "-" + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds());
  var slug = "";
  if (fileName) {
    var ns = String(fileName).slice(0, 64).toLowerCase().normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "").slice(0, 16);
    if (ns) slug = "-" + ns;
  }
  return GDRIVE_CATALOGUE_PREFIX + ts + slug + ".csv";
}

// Extract the device id from an AUTO backup filename.
// Returns the id for a stamped name, or null for a legacy unstamped
// auto file (or any non-auto / malformed name). The launch-time
// multi-device guard and the auto-file sweep both branch on this.
export function autoFileDeviceId(name: string): string | null {
  name = canonBackupName(name);
  if (!name || name.indexOf(GDRIVE_AUTO_PREFIX) !== 0) return null;
  var rest = name.slice(GDRIVE_AUTO_PREFIX.length);
  // Legacy: the timestamp (YYYYMMDD-HHMMSS) follows the prefix directly.
  if (/^\d{8}-\d{6}-/.test(rest)) return null;
  var m = rest.match(/^([0-9a-z]+)-\d{8}-\d{6}-/);
  return m && m[1] ? m[1] : null;
}

// The device-scoped convergence
// decisions, extracted from useGdriveSync's gdriveSaveQuiet / gdriveSave
// so the riskiest backup logic is pure + unit-testable in isolation.
// Behaviour-identical to the inline versions they replace.

// The subset of `autoFiles` (already filtered to classifyBackup === "auto")
// that THIS device may reuse or sweep: its own stamped files (matching
// deviceId) plus legacy unstamped files (adopted-and-drained). Foreign
// devices' stamped files are excluded. Input order is preserved, so the
// caller's listing order (newest-first) carries through — `[0]` is newest.
export function ownAutoFiles(autoFiles: any[], deviceId: string): any[] {
  return (autoFiles || []).filter(function (f: any) {
    if (!f) return false;
    var did = autoFileDeviceId(f.name);
    return did === deviceId || did === null;
  });
}

// Pick the auto file id this device should reuse (PATCH/overwrite) on the
// next save: the tracked `storedFid` when it still points at one of THIS
// device's OWN (or legacy-unstamped) auto files, else this device's newest
// own/legacy auto file. null → POST a fresh one.
//
// Hardened (review fix): `storedFid` is matched against `ownAutoFiles`, NOT
// the full listing. Opening the restore/manage picker can leave AUTO_FID_KEY
// pointing at a FOREIGN device's auto file (the picker sorts device-agnostic
// and used to stamp the newest); trusting that here would make the next quiet
// save overwrite another device's backup — the exact multi-device-safety
// invariant this must never break.
export function chooseAutoSaveTarget(
  autoFiles: any[], storedFid: string | null, deviceId: string,
): string | null {
  var own = ownAutoFiles(autoFiles || [], deviceId);
  var matched = storedFid && own.find(function (f: any) { return f && f.id === storedFid; });
  if (matched) return storedFid;
  return (own[0] && own[0].id) || null;
}

// Pick the single auto file id this device keeps when tidying (manual save
// + the quiet sweep's keepId): its newest own/legacy auto file, or null.
export function pickKeepAuto(autoFiles: any[], deviceId: string): string | null {
  var own = ownAutoFiles(autoFiles, deviceId);
  return (own[0] && own[0].id) || null;
}

// Extract counts encoded in a backup filename. Returns null if the name
// has no count suffix (legacy files written before this format).
// The human-readable device-name slug `makeBackupName` appends
// at the TAIL of every backup filename. It is the ONLY way another
// device's name can reach this one — the name itself is device-local
// (`cave-device-name`, never in the payload) — so the sync diagnostic and the
// backups list read it from here to label a foreign device instead of showing
// an opaque id. Display-only: the id stays the convergence identity.
//
// Deliberately mirrors parseBackupCounts' trailing group so the two can't
// disagree about where the counts end and the name begins. Returns "" when the
// file carries no slug (a legacy backup, or one written before the device was
// named) — never a guess.
/**
 * THE ECHO, RECOGNISED BY THE DEVICE IT CAME FROM.
 *
 * Builds 41 and 42 tried to stop the restoring device from sending the
 * restored cellar back. Each closed one door and the echo came through
 * another — and holding the upload back left that device's cloud file on the
 * state it had just DISCARDED, which the other device was then offered.
 * Proposed by the user: let the receiver recognise its own data. Every save
 * stamps a fresh revision; a REPLACE adopts the restored file's revision; and
 * a file whose revision this device has held is its own cellar, whichever
 * device uploaded it. No guess about which path uploaded, and no trust in the
 * sender's build.
 */
function isOwnRev(name: string, ownRevs: readonly string[] | null | undefined): boolean {
  if (!ownRevs || !ownRevs.length) return false;
  var r = backupRev(name);
  return r !== null && ownRevs.indexOf(r) >= 0;
}

/** One acknowledged name, or several (dismissed + restored — see
 *  readCloudAcks in useGdriveSync). */
function ackedName(acked: string | readonly string[] | null | undefined, name: string): boolean {
  if (!acked) return false;
  if (typeof acked === "string") return acked === name;
  return acked.indexOf(name) >= 0;
}

/** An auto file stamped with a device id that is not ours. Without our own
 *  id nothing can be called foreign. See findNewerCloudBackup. */
export function isForeignStamped(name: string, ownDeviceId?: string | null): boolean {
  if (!ownDeviceId) return false;
  var did = backupDeviceId(name);
  return did !== null && did !== ownDeviceId;
}

export function backupDeviceName(name: string): string {
  if (!name) return "";
  // The photo pack carries the same name slug after its timestamp (build 54).
  var pk = String(canonBackupName(name)).match(/^t-cellar-photos-[0-9a-z]+-\d{8}-\d{6}-([a-z0-9]+)(?: \(\d+\))?\.json$/);
  if (pk && pk[1]) return pk[1];
  var m = String(name).match(/-t\d+-p\d+-w\d+-a\d+-j\d+-([a-z0-9]+)(?: \(\d+\))?\.json$/);
  return m && m[1] ? m[1] : "";
}

export function parseBackupCounts(name: string): null | {
  tobaccos: number; pipes: number; wishlist: number;
  accessories: number; sessions: number;
} {
  if (!name) return null;
  // Tolerate an optional trailing device-name slug (`-<a-z0-9…>`)
  // between the `-jN` counts and `.json` (see makeBackupName). `-j(\d+)` still
  // stops at the first non-digit, so the counts parse is unchanged.
  //
  // AND an optional ` (N)` after it, which is DROPBOX renaming the file.
  // `dbxUpload` sends `autorename: true` so a double-tap on Save survives a
  // same-second name collision — and the file then arrives as `… (1).json`,
  // exactly where both regexes anchored `\.json$`. So the backup that
  // autorename had just rescued was the one the picker could not read: no
  // counts line, no device name in the sync panel. The tolerance is
  // deliberately NARROW (a literal space, parens, digits only) — a wider one
  // would let a forged name pass for a backup.
  var m = String(name).match(/-t(\d+)-p(\d+)-w(\d+)-a(\d+)-j(\d+)(?:-[a-z0-9]+)?(?: \(\d+\))?\.json$/);
  if (!m) return null;
  // Cap each count at 1M. A forged filename like
  // `t-cellar-t99999999999999999999-p0-…` would otherwise round
  // through Number → `Infinity` and break the picker UI. The cap
  // is well above any realistic inventory (a maxed-out user has
  // ≤ a few thousand of any kind).
  function cap(s: string): number {
    var n = parseInt(s, 10);
    return Number.isFinite(n) && n >= 0 ? Math.min(n, 1_000_000) : 0;
  }
  return {
    tobaccos: cap(m[1] || ""), pipes: cap(m[2] || ""), wishlist: cap(m[3] || ""),
    accessories: cap(m[4] || ""), sessions: cap(m[5] || ""),
  };
}

// Classify a backup filename. Drives the per-type rotation caps and the
// picker's 🔄 / 💾 badging.
/**
 * Which STREAM a cloud file belongs to.
 *
 * The `"catalogue"` case is load-bearing rather
 * than descriptive. Before it, this function returned `"manual"` for anything
 * not starting with the auto prefix — so a catalogue file would have been
 * swept by `pruneByType(files, "manual", …)`, i.e. **the user's catalogue
 * would have been deleted from the cloud by their own cellar saves**, silently,
 * after three. Order matters: the catalogue test comes FIRST, because its
 * prefix must never fall through to the manual default.
 */
/** A file of the cloud folder that is NOT a cellar backup: the catalogue
 *  stream, or the auto-save's photo pack. */
export function isSideStream(name: string): boolean {
  var k = classifyBackup(name);
  return k === "catalogue" || k === "photos";
}

/**
 * THE AUTO-SAVE'S PHOTO PACK (build 54) — the pure half.
 *
 * NAMED WITH A TIMESTAMP, never overwritten in place: Dropbox uploads in « add »
 * mode with autorename, so re-sending a fixed name would create « … (1).json »
 * beside the old one. A new pack is uploaded under a new name, the auto file
 * names exactly that one, and this device's older packs are deleted only once
 * that auto file has landed — so the auto file in the cloud always points at a
 * pack that exists.
 */
export function photoPackName(deviceId: string, nowMs: number, deviceName?: string | null): string {
  var d = new Date(nowMs);
  var p2 = function (n: number) { return (n < 10 ? "0" : "") + n; };
  var st = d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate())
    + "-" + p2(d.getHours()) + p2(d.getMinutes()) + p2(d.getSeconds());
  // The device's NAME at the tail, like every backup — reported: the panel
  // listed the pack with only the opaque id, where the auto file beside it
  // read « …-iphone.json ».
  var slug = deviceNameSlug(deviceName);
  return GDRIVE_PHOTOS_PREFIX + deviceId + "-" + st + (slug ? "-" + slug : "") + ".json";
}
/** Is `name` a photo pack written by `deviceId`? */
export function isOwnPhotoPack(name: string, deviceId: string | null | undefined): boolean {
  return !!deviceId && typeof name === "string"
    && canonBackupName(name).indexOf(GDRIVE_PHOTOS_PREFIX + deviceId + "-") === 0;
}
/** Every `local-photo-*` key a cellar references — entity photos, extra pipe
 *  photos and session snapshots. The SAME walk the backup has always used to
 *  decide which photos to carry (`gatherLocalImages`), extracted so the pack
 *  and the auto file agree on it. Sorted, deduplicated. */
export function collectPhotoKeys(dat: any): string[] {
  var seen: Record<string, true> = Object.create(null);
  var keys: string[] = [];
  function addK(k: any) {
    if (typeof k === "string" && k.indexOf("local-photo-") === 0 && !seen[k]) { seen[k] = true; keys.push(k); }
  }
  ((dat && dat.tobaccos) || []).forEach(function (t: any) { if (t) addK(t.imageUrl); });
  ((dat && dat.pipes) || []).forEach(function (p: any) {
    if (!p) return;
    addK(p.imageUrl);
    if (Array.isArray(p.photos)) p.photos.forEach(addK);
  });
  ((dat && dat.wishlist) || []).forEach(function (w: any) { if (w) addK(w.imageUrl); });
  ((dat && dat.accessories) || []).forEach(function (a: any) { if (a) addK(a.imageUrl); });
  ((dat && dat.sessions) || []).forEach(function (s: any) {
    if (s && s.tobaccoSnapshot) addK(s.tobaccoSnapshot.imageUrl);
    if (s && s.pipeSnapshot) addK(s.pipeSnapshot.imageUrl);
  });
  return keys.sort();
}

/**
 * SERVER TIME, NOT THE DEVICE'S, for the two « already there » cut-offs.
 *
 * Both were stamped with `Date.now()` and then compared with the files'
 * `modifiedTime`, which is the SERVER's clock. A device whose clock ran two
 * hours ahead therefore hid every file written in the two hours after it
 * switched destination (sync audit, finding 6). The listing is the one place
 * where both clocks meet, so:
 *   • `seenStampFromListing` — the « everything here has been seen » marker
 *     is the newest `modifiedTime` the listing held (1 when it held nothing:
 *     checked, and empty);
 *   • `resolveSwitchCutoff` — a cut-off still in DEVICE time (pending) is
 *     brought onto the server's clock at the first check after the switch: no
 *     later than the newest file present then. If the device clock ran ahead
 *     that pulls it back to what really existed; if it ran behind, the device
 *     value is already the smaller and is kept (the cost of that is an extra
 *     offer, never a hidden file).
 */
export function seenStampFromListing(files: any[] | null | undefined): number {
  var max = 0;
  (files || []).forEach(function (f: any) {
    var t = f && f.modifiedTime ? new Date(f.modifiedTime).getTime() : NaN;
    if (isFinite(t) && t > max) max = t;
  });
  // +1: the guard keeps files STRICTLY before the cut-off out (`ts < cut`), and
  // the newest file listed was itself already there.
  return max > 0 ? max + 1 : 1;
}
export function resolveSwitchCutoff(deviceCutoff: number, files: any[] | null | undefined): number {
  var newest = seenStampFromListing(files);
  if (!(deviceCutoff > 0)) return newest;
  return Math.min(deviceCutoff, newest);
}

/** What decides whether the pack must be re-sent: the photos it would carry
 *  (key + length — a new or replaced photo always gets a NEW key, so a key
 *  set is a faithful identity, and the length guards the rare reused key),
 *  and whether it is encrypted (turning encryption on must re-send it). */
export function photoPackFingerprint(images: Record<string, any>, encrypted: boolean): string {
  var ks = Object.keys(images || {}).sort();
  var parts = ks.map(function (k) {
    var v = images[k];
    return k + ":" + (typeof v === "string" ? v.length : 0);
  });
  return (encrypted ? "e1|" : "e0|") + parts.join("|");
}

export function classifyBackup(name: string): "auto" | "manual" | "catalogue" | "photos" {
  if (!name) return "manual";
  name = canonBackupName(name);
  if (name.indexOf(GDRIVE_CATALOGUE_PREFIX) === 0) return "catalogue";
  if (name.indexOf(GDRIVE_PHOTOS_PREFIX) === 0) return "photos";
  if (name === GDRIVE_AUTO_FILENAME) return "auto";
  if (name.indexOf(GDRIVE_AUTO_PREFIX) === 0) return "auto";
  return "manual";
}

// Wrap fetch with an AbortController that aborts after
// `timeoutMs` (default 20s). Without this, a fetch on a slow or
// captive network can hang for 60+ seconds, blocking the PWA main
// thread. Returns a promise that rejects with an AbortError when
// the timeout fires. Use everywhere except the two long-running
// download paths (180s / 30s explicit timeouts) which already have
// their own AbortController. Falls back to bare fetch if
// AbortController is unavailable (vanishingly rare).
export function fetchWithTimeout(url: any, opts: any, timeoutMs: number = 20000): Promise<Response> {
  var ctrl: AbortController | null = null;
  try { ctrl = new AbortController(); } catch (_e) {}
  if (!ctrl) return fetch(url, opts || {});
  var timer: ReturnType<typeof setTimeout> | null = setTimeout(function () {
    try { ctrl!.abort(); } catch (_e) {}
    timer = null;
  }, timeoutMs);
  var merged = Object.assign({}, opts || {}, { signal: ctrl.signal });
  return fetch(url, merged).finally(function () {
    if (timer) { clearTimeout(timer); timer = null; }
  });
}

// Network retry wrapper: re-attempts a failed fetch up to `n` times
// with a 1.5s pause. Rationale: it uses fetchWithTimeout
// so retried fetches inherit the 20s guard — without it a network that's
// both lossy AND slow would loop through retry x hanging-fetch for
// minutes. (Moved here from useGdriveSync.ts.)
export function fetchRetry(url: any, opts: any, n: any): any {
  return fetchWithTimeout(url, opts).catch(function (e) {
    if ((n || 0) > 0)
      return new Promise(function (r) {
        setTimeout(r, 1500);
      }).then(function () {
        return fetchRetry(url, opts, (n || 0) - 1);
      });
    throw e;
  });
}

// Multi-device guard. Given the provider's file listing,
// decide whether a cloud backup exists that is meaningfully NEWER than
// anything this device has saved or acknowledged. Pure so the decision
// table is unit-testable:
//   - localRefTs   = max(last auto-save ts, last manual export ts) on
//                    THIS device — 0 when the device never saved.
//   - dismissedTs  = the backup ts the user last dismissed (or the ts
//                    written after a successful restore). A backup must
//                    be strictly newer than this to resurface.
//   - marginMs     = clock-skew / same-save tolerance. A backup written
//                    by this very device lands within seconds of
//                    localRefTs; the margin keeps it from self-flagging.
//   - ownDeviceId  = THIS device's id. Auto files stamped
//                    with it are this device's OWN backups and must never
//                    be flagged as "newer cloud backup" — even when the
//                    local last-save timestamp failed to advance (e.g. an
//                    auto-save whose upload succeeded but whose success
//                    path was interrupted). Without this, a device's own
//                    auto file appeared "newer than my last save" and the
//                    multi-device banner fired on a single-device setup.
//                    Foreign-stamped files always qualify normally.
//   - ownStampedSince = this WAS a boolean `ownStamped`, and that
//                    made the guard SILENT FOR EVER on a whole class of live
//                    device. The predicate "unstamped AUTO file" cannot tell
//                    OUR OWN legacy file from ANOTHER device that has lost its
//                    `cave-device-id` (ITP eviction, site-data clear, a storage
//                    error) and is therefore writing legacy-shaped names TODAY.
//                    Once this device had stamped even once, every such file was
//                    dropped — so a second device that lost its id could save
//                    all week and never be announced. The header below framed it
//                    as self-correcting "when the foreign device updates"; a
//                    live device that simply lost its id never corrects.
//                    Now a TIMESTAMP: the moment this device started stamping.
//                    An unstamped auto file OLDER than that moment can be our
//                    own pre-stamping leftover, so it is still skipped; one
//                    NEWER than it cannot be — we have been stamping since —
//                    so it is a foreign device and must be surfaced. 0 /
//                    undefined = never stamped, skip nothing.
//   - (historical)  = when true (this device has
//                    written at least one device-stamped auto file —
//                    `cave-auto-stamped`), ALSO skip this device's own
//                    LEGACY (unstamped) AUTO files. A stamped device drains
//                    its own legacy autos on every save, so a leftover
//                    unstamped auto file it sees at launch is almost always
//                    its own not-yet-drained file after a clock skew —
//                    skipping it stops a single-device user being nagged to
//                    "restore" their own data. MANUAL backups (also
//                    deviceId-less) are NEVER skipped — only files that
//                    classify as `auto`. The small cost is that a foreign
//                    device still on a pre-device-id release won't trip the
//                    banner until it updates and re-saves a stamped file
//                    (self-correcting, no data loss).
//   - FOREIGN FILES ARE NOT CUT BY localRefTs. That rung compared another
//                    device's backup with THIS device's last upload, so any
//                    save here — an auto-save fired 1.2 s after launch, before
//                    the 4.5 s check had even looked — hid every earlier
//                    backup from the other device for ever, though none of its
//                    data had arrived. The iPhone saved a session, the iPad
//                    saved on launch, and the iPad was never told. A file
//                    stamped with ANOTHER device's id cannot be this device's
//                    own upload, which is all the cut was for, so for it only
//                    the acknowledgement counts (dismissedTs / dismissedName,
//                    written by a dismiss or an APPLIED restore). Safe to
//                    surface: the banner opens the Merge / Replace picker.
//                    Unstamped files keep the cut — a manual backup carries no
//                    device id and may be this device's own.
// Returns the newest qualifying file ({name, modifiedTime, ts}) or null.
export function findNewerCloudBackup(
  files: any[] | null | undefined,
  localRefTs: number,
  dismissedTs: number,
  marginMs: number = 120000,
  dismissedName?: string | readonly string[] | null,
  ownDeviceId?: string | null,
  ownStampedSince?: number,
  ownRevs?: readonly string[] | null,
  notBeforeTs?: number,
): { id: string; name: string; modifiedTime: string; ts: number } | null {
  // `id` is the provider file handle so the caller can
  // fetch the payload directly when the user accepts the Home banner
  // (one-tap auto-restore — see `restoreCloudNewerBackup`).
  // `dismissedName` is the SKEW-PROOF dedup key. A file
  // whose name matches the last dismissed one is skipped regardless of
  // ts — protects against clock-skew banner spam on multi-device setups.
  var best: { id: string; name: string; modifiedTime: string; ts: number } | null = null;
  var newest = newestStampByDevice(files, ownDeviceId);
  (files || []).forEach(function (f: any) {
    if (!f || !f.name || !f.modifiedTime) return;
    if (ackedName(dismissedName, String(f.name))) return;
    // The CATALOGUE stream is not a cellar backup and must
    // never be offered as one. Without this the launch banner would propose
    // restoring a CSV, and its « Restaurer » button stages an import of the
    // whole cellar. `stageImport` would refuse the payload, so the
    // user would get a banner that cannot do what it says — which is why this
    // is an exclusion here rather than a rejection downstream.
    if (classifyBackup(f.name) === "catalogue") return;
    // Nor the auto-save's photo pack (build 54): photos, not a cellar.
    if (classifyBackup(f.name) === "photos") return;
    // Never flag this device's own stamped file (auto, or manual since -d).
    if (ownDeviceId && backupDeviceId(f.name) === ownDeviceId) return;
    // THIS DEVICE'S OWN CELLAR, come back from another device — the echo,
    // recognised by the RECEIVER. See isOwnRev.
    if (isOwnRev(f.name, ownRevs)) return;
    // An older file of another device — a straggler. See newestStampByDevice.
    if (isSuperseded(f.name, newest)) return;
    // Once stamped, also skip our own legacy
    // unstamped AUTO files (not manual backups).
    var ts = new Date(f.modifiedTime).getTime();
    if (isNaN(ts)) return;
    // ALREADY THERE WHEN THIS DEVICE CHOSE THIS DESTINATION (build 49). See
    // the `cave-cloud-switched-*` note in useGdriveSync.
    if (notBeforeTs && ts < notBeforeTs) return;
    // Only a file OLDER than the moment we started stamping can be
    // our own pre-stamping leftover. See the ownStampedSince note above.
    if (ownStampedSince && classifyBackup(f.name) === "auto"
        && autoFileDeviceId(f.name) === null && ts <= ownStampedSince) return;
    if (!isForeignStamped(f.name, ownDeviceId) && ts <= (localRefTs || 0) + marginMs) return;
    if (ts <= (dismissedTs || 0)) return;
    if (!best || ts > best.ts) {
      best = {
        id: String(f.id || ""),
        name: String(f.name),
        modifiedTime: String(f.modifiedTime),
        ts: ts,
      };
    }
  });
  return best;
}

// Read-only diagnostic. Explains, for EVERY cloud file, why
// the multi-device launch banner would propose or ignore it — mirroring
// findNewerCloudBackup's filter ladder exactly so the two stay in lock-step
// (locked by a consistency test: the `proposed` row === findNewerCloudBackup's
// hit for the same inputs). Powers the Settings → Diagnostic sync panel so a
// multi-device banner mystery is self-diagnosable on-device instead of by
// guesswork. Reason codes are stable identifiers the view maps to i18n.
export interface CloudBackupDiag {
  id: string;
  name: string;
  modifiedTime: string;
  ts: number;                 // 0 when the date is unparseable
  deviceId: string | null;    // autoFileDeviceId(name)
  // The human-readable slug from the filename tail, "" when absent.
  deviceName: string;
  // "catalogue" is the user's own reference catalogue,
  // a separate stream that the cellar guard must ignore.
  kind: "auto" | "manual" | "catalogue" | "photos";
  /** Byte count as the provider reported it, "" when it reported none. */
  size: string;
  counts: ReturnType<typeof parseBackupCounts>;
  status: "proposed" | "candidate" | "ignored";
  // proposed | candidate | own_device | own_rev | superseded | before_switch | own_legacy | dismissed_name
  //  | photos
  //  | dismissed_ts | older | bad_date | catalogue
  reason: string;
}

// Per-DEVICE roll-up of the diagnostic rows. Instead of a raw
// file-by-file list, group the cloud backups by the device that wrote them
// (`autoFileDeviceId`) and report each device's newest save + file count — so
// "appareil A a sauvegardé le …" reads at a glance. Unstamped files (manual
// backups written before they carried `-d<id>` + legacy pre-device-id auto files) are grouped by KIND under the
// null bucket so a manual pile doesn't merge with legacy auto files. Sorted
// newest-first. Pure — derived from the same rows the panel already has.
export interface CloudDeviceSummary {
  deviceId: string | null;   // null = unstamped (older manual / legacy auto)
  // The name that device wrote into its filenames, "" when it has
  // never named itself. This is the ONLY channel by which a foreign device's
  // name reaches this one — the name is device-local and never in the payload.
  deviceName: string;
  isOwn: boolean;
  kind: "auto" | "manual" | "catalogue" | "photos" | "mixed";
  count: number;
  latestTs: number;          // 0 when no parseable date
}
export function summariseCloudDevices(
  rows: CloudBackupDiag[] | null | undefined,
  ownDeviceId?: string | null,
): CloudDeviceSummary[] {
  var by: Record<string, CloudDeviceSummary> = Object.create(null);
  (rows || []).forEach(function (r) {
    if (!r) return;
    var dev = r.deviceId != null ? r.deviceId : null;
    var nm = r.deviceName || "";
    // An UNSTAMPED file (a manual backup from before manual names carried
    // `-d<id>`, or a legacy auto file) still says which device wrote it, in
    // the name slug.
    // Bucket those by name so "3 sauvegardes manuelles" stops hiding that two
    // of them are the iPhone's and one is the iPad's — precisely the question
    // this panel exists to answer. Nameless unstamped files keep the old
    // group-by-kind bucket. The NUL prefix keeps that bucket in a namespace no
    // user string can collide with.
    // A PHOTO PACK keeps a line of its own, per device — folded into the
    // device's line it would turn « 1 fichier » into « 2 fichiers » and hide
    // what the second one is.
    var key = r.kind === "photos" ? "ph:" + (dev != null ? dev : nm)
      : dev != null ? "dev:" + dev
      : nm ? "nm:" + nm
      : "\0" + (r.kind || "unknown");
    var e = by[key];
    if (!e) {
      e = by[key] = {
        deviceId: dev,
        deviceName: nm,
        isOwn: dev != null && !!ownDeviceId && dev === ownDeviceId,
        kind: r.kind || "auto",
        count: 0,
        latestTs: 0,
      };
    } else if (e.kind !== r.kind) {
      e.kind = "mixed";
    }
    e.count++;
    // Prefer the name from the NEWEST file — a renamed device should read under
    // its current name, not the one it had a year ago.
    if (nm && r.ts >= e.latestTs) e.deviceName = nm;
    if (r.ts > e.latestTs) e.latestTs = r.ts;
  });
  var sorted = Object.keys(by).map(function (k) { return by[k]!; })
    .sort(function (a, b) { return b.latestTs - a.latestTs; });
  return packsUnderTheirBackup(
    sorted,
    function (d) { return d.kind === "photos"; },
    function (d) { return d.deviceId; },
    function (d) { return d.kind !== "photos"; },
  );
}

/**
 * A PHOTO PACK SITS RIGHT UNDER ITS DEVICE'S BACKUP — asked by the user, in
 * both lists of the multi-device panel (the roll-up and the files). Sorted by
 * date alone, the pack drifted away from the auto file it serves: it is older
 * whenever only the cellar changed, and an « ignored » row besides. Each pack
 * whose device HAS a backup line (`isData`) is lifted out and placed right
 * after that device's first such line; a pack with none keeps its own place.
 * Pure and order-preserving otherwise.
 */
export function packsUnderTheirBackup<T>(
  items: T[],
  isPack: (x: T) => boolean,
  deviceOf: (x: T) => string | null | undefined,
  isData: (x: T) => boolean,
): T[] {
  var hasData: Record<string, true> = Object.create(null);
  items.forEach(function (x) {
    var d = deviceOf(x);
    if (!isPack(x) && isData(x) && d) hasData[d] = true;
  });
  var out: T[] = [];
  var done: Record<string, true> = Object.create(null);
  items.forEach(function (x) {
    var d = deviceOf(x);
    if (isPack(x)) {
      if (!d || !hasData[d]) out.push(x);      // no backup line: stays put
      return;
    }
    out.push(x);
    if (d && isData(x) && !done[d]) {
      done[d] = true;
      items.forEach(function (p) { if (isPack(p) && deviceOf(p) === d) out.push(p); });
    }
  });
  return out;
}

export function explainCloudBackups(
  files: any[] | null | undefined,
  localRefTs: number,
  dismissedTs: number,
  marginMs: number = 120000,
  dismissedName?: string | readonly string[] | null,
  ownDeviceId?: string | null,
  ownStampedSince?: number,
  ownRevs?: readonly string[] | null,
  notBeforeTs?: number,
): CloudBackupDiag[] {
  var rows: CloudBackupDiag[] = [];
  var newest = newestStampByDevice(files, ownDeviceId);
  (files || []).forEach(function (f: any) {
    if (!f || !f.name) return;
    var name = String(f.name);
    var mt = f.modifiedTime ? String(f.modifiedTime) : "";
    var parsed = mt ? new Date(mt).getTime() : NaN;
    var did = backupDeviceId(name);
    var kind = classifyBackup(name);
    function mk(status: CloudBackupDiag["status"], reason: string): CloudBackupDiag {
      return {
        id: String(f.id || ""), name: name, modifiedTime: mt,
        ts: isNaN(parsed) ? 0 : parsed, deviceId: did,
        deviceName: backupDeviceName(name), kind: kind,
        // Carried so ONE panel can both explain a verdict and manage the
        // files.
        //
        // The sentence that stood here — "the listing has always had it; this
        // row simply dropped it" — was FALSE, and corrected in place because
        // it sent the next reader looking in the wrong file. Drive applies the
        // `fields` mask VERBATIM, and the three listings that feed this
        // function asked for `files(id,name,modifiedTime)`: the size was never
        // requested, so `f.size` was `undefined` and every Drive row rendered
        // sizeless with a "—" total. Dropbox worked throughout, its adapter
        // ignoring the mask — which is exactly how a wiring gap survives a
        // reading. The masks now ask for `size`; the fixtures that build rows
        // by hand could never have caught this.
        // "" when the provider omits it (Drive does on some folder entries).
        size: f.size === undefined || f.size === null ? "" : String(f.size),
        counts: parseBackupCounts(name), status: status, reason: reason,
      };
    }
    // Same order as findNewerCloudBackup — keep in sync.
    if (!mt || isNaN(parsed)) { rows.push(mk("ignored", "bad_date")); return; }
    if (ackedName(dismissedName, name)) { rows.push(mk("ignored", "dismissed_name")); return; }
    // Mirror findNewerCloudBackup's catalogue exclusion. The whole
    // value of this diagnostic is that it reproduces that ladder exactly; a
    // rung missing here would explain a decision the guard did not make.
    if (kind === "catalogue") { rows.push(mk("ignored", "catalogue")); return; }
    if (kind === "photos") { rows.push(mk("ignored", "photos")); return; }
    if (ownDeviceId && did === ownDeviceId) { rows.push(mk("ignored", "own_device")); return; }
    if (isOwnRev(name, ownRevs)) { rows.push(mk("ignored", "own_rev")); return; }
    if (isSuperseded(name, newest)) { rows.push(mk("ignored", "superseded")); return; }
    if (notBeforeTs && parsed < notBeforeTs) { rows.push(mk("ignored", "before_switch")); return; }
    if (ownStampedSince && kind === "auto" && did === null
        && !isNaN(parsed) && parsed <= ownStampedSince) { rows.push(mk("ignored", "own_legacy")); return; }
    if (!isForeignStamped(name, ownDeviceId) && parsed <= (localRefTs || 0) + marginMs) { rows.push(mk("ignored", "older")); return; }
    if (parsed <= (dismissedTs || 0)) { rows.push(mk("ignored", "dismissed_ts")); return; }
    rows.push(mk("candidate", "candidate"));
  });
  // The newest eligible candidate is what the banner would actually propose.
  var bestIdx = -1, bestTs = -1;
  rows.forEach(function (r, i) {
    if (r.status === "candidate" && r.ts > bestTs) { bestTs = r.ts; bestIdx = i; }
  });
  var winner = bestIdx >= 0 ? rows[bestIdx] : null;
  if (winner) { winner.status = "proposed"; winner.reason = "proposed"; }
  var rank: Record<string, number> = { proposed: 0, candidate: 1, ignored: 2 };
  rows.sort(function (a, b) {
    return ((rank[a.status] ?? 3) - (rank[b.status] ?? 3)) || (b.ts - a.ts);
  });
  // The pack under its device's AUTO file — the one it serves.
  return packsUnderTheirBackup(
    rows,
    function (r) { return r.kind === "photos"; },
    function (r) { return r.deviceId; },
    function (r) { return r.kind === "auto"; },
  );
}

// Rotation pruner: keep the newest `keep` files of `keepType`, fire
// best-effort DELETEs for the rest. Sorting is defensive — Drive
// listings already use orderBy=createdTime desc, but the caller may
// not have requested it. Token is an explicit argument (no closure
// over hook state), which is what makes this function extractable.
// Provider-aware + sequential. This used to hard-code the
// Google Drive DELETE URL and fired all deletes concurrently with
// `.catch()`. Two bugs surfaced on Dropbox: (1) the deletes hit
// `googleapis.com` with a DROPBOX token → always failed → manual files
// never rotated; (2) even on Drive, concurrent deletes are fine but
// Dropbox 429s `too_many_write_operations` on parallel writes. The fix:
// take the provider's `remove(token, id)` (passed in to keep this module
// free of a cloudProvider import / circular dep) and chain the deletes
// one at a time. Returns a promise so the caller can serialise the auto
// sweep after it.
export function pruneByType(
  files: any[],
  keepType: "auto" | "manual" | "catalogue",
  keep: number,
  token: string,
  remove: (token: string, id: string) => Promise<any>,
): Promise<void> {
  var sameType = (files || []).filter(function (f: any) {
    return classifyBackup(f.name) === keepType;
  });
  sameType.sort(function (a: any, b: any) {
    var da = a.createdTime ? new Date(a.createdTime).getTime() : 0;
    var db = b.createdTime ? new Date(b.createdTime).getTime() : 0;
    return db - da;
  });
  var toDelete = sameType.slice(Math.max(0, keep));
  return toDelete.reduce(function (chain: Promise<void>, old: any) {
    return chain.then(function () {
      if (!old || !old.id) return;
      return remove(token, old.id).then(function () {}, function () {});
    });
  }, Promise.resolve());
}

// ── WHO REFUSES, AND WHY ────────────────────────────────────────────────────
//
// « The server refuses » is not « your session has expired », and the code
// looked only at `code`. Yet Google returns **403** for both: a full Drive and
// an insufficient authorisation. MEASURED by driving the real hook, both ended
// up in the same place — token DISCARDED, screen stuck on « Connexion… ».
//
// What the confusion cost: a full Drive made a VALID token get discarded and
// then re-ran an authentication — on iOS standalone a full OAuth redirect — so
// the user went back through Google, in a loop, for a problem unrelated to
// their session, and was never told their Drive was full. It is the failure
// shape most recorded here: sending the user to the wrong remedy. Drive's free
// quota being shared with Gmail and Photos, filling it up is ordinary.
//
// **WE RECLASSIFY ONLY WHAT WE CAN NAME**, and that is what makes the change
// safe: a 401, and a 403 whose reason is not recognised, stay `auth` —
// exactly the old behaviour. Only the explicitly listed reasons leave the
// authentication path.
export type CloudRefusal = "auth" | "quota" | "rate" | "other";

// Google puts the discriminant in `error.errors[].reason`.
var GOOGLE_QUOTA_REASONS = ["storagequotaexceeded", "quotaexceeded"];
var GOOGLE_RATE_REASONS = ["ratelimitexceeded", "userratelimitexceeded"];

export function cloudRefusalKind(err: any): CloudRefusal {
  if (!err || typeof err !== "object") return "other";
  var code = Number((err as any).code);
  var msg = String((err as any).message || "").toLowerCase();

  // Dropbox: `dropboxProvider` normalises to `{code: <HTTP status>, message:
  // "Dropbox: " + error_summary}`, so the marker is in the MESSAGE.
  //
  // THE STATUS IS 409, AND THE ORIGINAL 507 WAS A GUESS. The string
  // `path/insufficient_space/...` came from the real API; the status had been
  // guessed. API v2 documents that EVERY endpoint-specific error returns 409 —
  // Dropbox chose it precisely because it has no defined meaning in the HTTP
  // spec, so proxies and client libraries relay it untouched. Under 409, the
  // screen therefore showed the raw English prose instead of the translated
  // remedy, on the one refusal where the remedy matters.
  //
  // SO THE MARKER CARRIES THE DECISION, NOT THE STATUS: 409 is also the status
  // of `path/conflict`, `path/not_found` and everything else, and a 409
  // without a recognised marker must stay `other`. That guard is what makes
  // the widening safe. 507 is kept — removing it would change behaviour on a
  // case nothing here can measure against the live API, and an
  // `error_summary` that says `insufficient_space` means exactly that.
  //
  // `too_many_write_operations` under 409 is the same oversight, and the
  // repository already knew it: the comment on `dropboxProvider.remove` lists
  // « 429 … or 409 (under the lock_conflict tag) », which the classifier did
  // not see.
  if (code === 409 || code === 507) {
    if (msg.indexOf("insufficient_space") >= 0) return "quota";
    if (msg.indexOf("too_many_write_operations") >= 0) return "rate";
  }
  if (code === 429) return "rate";

  var reasons: string[] = [];
  var raw = (err as any).errors;
  if (Array.isArray(raw)) {
    for (var i = 0; i < raw.length; i++) {
      var r = raw[i];
      if (r && typeof r === "object" && typeof (r as any).reason === "string") {
        reasons.push(String((r as any).reason).toLowerCase());
      }
    }
  }
  for (var j = 0; j < reasons.length; j++) {
    var re = reasons[j] as string;
    if (GOOGLE_QUOTA_REASONS.indexOf(re) >= 0) return "quota";
    if (GOOGLE_RATE_REASONS.indexOf(re) >= 0) return "rate";
  }

  if (code === 401 || code === 403) return "auth";
  return "other";
}

/** Is the refusal a matter of AUTHENTICATION — hence « discard the token and
 *  re-authenticate »? Everything else must keep the token: discarding it sends
 *  the user to repair what is not broken. */
export function isAuthRefusal(err: any): boolean {
  return cloudRefusalKind(err) === "auth";
}
