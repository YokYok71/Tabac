// What the « Chiffrer les sauvegardes cloud » switch and its passphrase do to
// STORAGE — kept apart from App.tsx so it can be tested without mounting the
// application (App owns the React state and calls these).
//
// Both functions come from the security audit of 24 Dec 2026.

import { lsGet, lsSet, lsRemove } from "./appStorage.ts";
import { verifyPassphrase } from "./cryptoBackup.ts";

/**
 * Record the switch and everything that must change with it.
 *
 * - The photo pack in the cloud was written under the PREVIOUS setting. Its
 *   fingerprint knows « encrypted or not » but not WHICH passphrase, so
 *   off → on with a new phrase kept naming a pack only the old phrase opens.
 *   Forgetting the record makes the next auto-save upload a fresh one.
 * - Switching ON used to upload nothing: the automatic file already in the
 *   cloud stayed in clear until the next edit of the cellar. The pending-sync
 *   flag asks for an auto-save by the usual path (it does nothing when
 *   auto-save is off or no cloud is connected). The cellar is unchanged, so
 *   the caller stamps no new revision.
 * - Switching OFF drops the verifier: a later re-enable sets a new
 *   passphrase, and a stale verifier would reject it.
 */
export function applyEncryptionSwitch(on: boolean): void {
  lsSet("cave-drive-encryption-enabled", on ? "1" : "0");
  lsRemove("cave-photo-pack-gdrive");
  lsRemove("cave-photo-pack-dropbox");
  if (on) lsSet("cave-pending-sync", "1");
  else lsRemove("cave-drive-enc-verifier");
}

/**
 * Is a passphrase typed OUTSIDE a save or a restore the right one?
 *
 * Settings → « Entrer la phrase » used to cache whatever was typed: a typo
 * was shown as « Phrase secrète en mémoire », and every save of the session —
 * the save path verifies only a passphrase it PROMPTED for, never a cached
 * one — was then encrypted under a phrase the user does not know.
 *
 * An install older than the verifier has nothing to check against and stays
 * lenient ("ok"), exactly like the save path; its first successful restore
 * writes one.
 */
export function checkTypedPassphrase(pw: string): Promise<"ok" | "wrong"> {
  var marker: string | null = null;
  try { marker = lsGet("cave-drive-enc-verifier"); } catch (_e) { /* treated as absent */ }
  if (!marker) return Promise.resolve("ok");
  return verifyPassphrase(marker, pw).then(function (good): "ok" | "wrong" {
    return good ? "ok" : "wrong";
  });
}
