// The reminder shown when cloud auto-save is OFF on a device that uses the
// cloud.
//
// WHY. « Sauvegarde auto cloud » is off by default, lives in this device's
// storage only, and does not travel in a backup. So a device whose storage was
// emptied (the icon removed and added again on iOS, a reset) comes back with
// the cellar restored from the cloud and the switch off — and nothing said so.
// Reported from the field: a session logged on the iPhone never reached the
// iPad, because the iPhone had stopped sending for days.
//
// TWO DOORS, ONE CARD (`AutoSaveOffCard`, on the Home):
//   • after a cloud restore, if the switch is off (`AUTOSAVE_OFFER_KEY`, set
//     by `cloudRestoreApplied`). Persisted, not React state: a Replace that
//     brings settings back reloads the page;
//   • whenever this device has used the cloud, the switch is off and a change
//     has not been sent (`cave-pending-sync`).
// The user can close it for good (`AUTOSAVE_REMINDER_DISMISSED_KEY`), and
// that closes both doors: a device kept without auto-save on purpose is a
// legitimate setup, and it restores from the cloud all the time.
import { lsGet, lsSet, lsRemove } from "./appStorage.ts";

export const AUTOSAVE_REMINDER_DISMISSED_KEY = "cave-autosave-reminder-dismissed";
export const AUTOSAVE_OFFER_KEY = "cave-autosave-offer";

// Any one of these means the cloud has been used from this device: a backup
// file it wrote or adopted, a save or a restore it recorded, or a connected
// account. `gdrive-tk` is deliberately absent — it lasts an hour.
export const CLOUD_USED_KEYS = [
  "cave-autosave-ts", "cave-autosave-ts-gdrive", "cave-autosave-ts-dropbox",
  "gdrive-fid", "gdrive-auto-fid", "dropbox-fid", "dropbox-auto-fid",
  "dropbox-rt", "gdrive-account-hint",
  "cave-cloud-newer-restored-gdrive", "cave-cloud-newer-restored-dropbox",
];

export function cloudUsedOnThisDevice(read?: (key: string) => string | null): boolean {
  var get = read || lsGet;
  for (var i = 0; i < CLOUD_USED_KEYS.length; i++) {
    var v: string | null;
    try { v = get(CLOUD_USED_KEYS[i] as string); } catch (_e) { v = null; }
    if (v) return true;
  }
  return false;
}

export interface AutoSaveReminderState {
  autoSaveOn: boolean;
  cloudUsed: boolean;
  pendingSync: boolean;
  /** A cloud restore was applied here while the switch was off. */
  offeredAfterRestore: boolean;
  dismissed: boolean;
}

export function shouldRemindAutoSaveOff(s: AutoSaveReminderState): boolean {
  if (s.autoSaveOn || s.dismissed || !s.cloudUsed) return false;
  return s.pendingSync || s.offeredAfterRestore;
}

/** The reminder's inputs that live in storage, read in one place. */
export function readAutoSaveReminder(read?: (key: string) => string | null): { cloudUsed: boolean; offeredAfterRestore: boolean; dismissed: boolean } {
  var get = read || lsGet;
  function flag(key: string): boolean {
    try { return get(key) === "1"; } catch (_e) { return false; }
  }
  return {
    cloudUsed: cloudUsedOnThisDevice(get),
    offeredAfterRestore: flag(AUTOSAVE_OFFER_KEY),
    dismissed: flag(AUTOSAVE_REMINDER_DISMISSED_KEY),
  };
}

/** Called once a cloud restore has been applied. */
export function noteCloudRestoreForAutoSave(): void {
  var on: boolean;
  try { on = lsGet("cave-autosave") === "1"; } catch (_e) { on = false; }
  if (!on) lsSet(AUTOSAVE_OFFER_KEY, "1");
}

/** The ONE writer of the switch's stored value. Turning it on answers the
 *  offer, so the offer goes; turning it off leaves the reminder free to come
 *  back, which is the « touched by mistake » case it exists for. */
export function writeAutoSavePref(on: boolean): void {
  lsSet("cave-autosave", on ? "1" : "0");
  if (on) lsRemove(AUTOSAVE_OFFER_KEY);
}

export function dismissAutoSaveReminder(): void {
  lsSet(AUTOSAVE_REMINDER_DISMISSED_KEY, "1");
  lsRemove(AUTOSAVE_OFFER_KEY);
}
