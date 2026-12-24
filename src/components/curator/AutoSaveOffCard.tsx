// AutoSaveOffCard — the Home's reminder that cloud auto-save is OFF on a
// device that uses the cloud. The rule, the two doors and the storage keys
// are in `utils/autoSaveReminder.ts`; this file is only the card.
//
// In flow, like the Home's cloud-newer block right above it, and it stands
// down while that block is shown: a backup waiting to be restored comes
// first, and one cloud message at a time is enough.
//
// « Activer » does exactly what the switch in Réglages → Données does. With
// a change pending, the auto-save effect in useGdriveSync then sends it.
// The × closes the reminder for good — its label says so.

import React from "react";
import { useAppCtx } from "../../AppContext.tsx";
import { alpha, fs, C } from "../../theme-curator.ts";
import { Ico } from "./icons.tsx";
import {
  readAutoSaveReminder, shouldRemindAutoSaveOff, writeAutoSavePref, dismissAutoSaveReminder,
} from "../../utils/autoSaveReminder.ts";

export function AutoSaveOffCard() {
  const { autoSaveDrive, setAutoSaveDrive, pendingSync, cloudNewerBackup, t } = useAppCtx();
  // The dismissal lives in storage, which does not re-render.
  const [, setTick] = React.useState(0);
  if (cloudNewerBackup) return null;
  const stored = readAutoSaveReminder();
  const show = shouldRemindAutoSaveOff({
    autoSaveOn: !!autoSaveDrive,
    pendingSync: !!pendingSync,
    cloudUsed: stored.cloudUsed,
    offeredAfterRestore: stored.offeredAfterRestore,
    dismissed: stored.dismissed,
  });
  if (!show) return null;
  return (
    <div style={{ padding: "4px 12px 6px" }}>
      <div role="status" data-testid="autosave-off-card"
        style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", borderRadius: 10, background: alpha(C.amber, "14"), border: `1px solid ${alpha(C.amber, "40")}` }}>
        <Ico name="cloud" size={16} color={C.amber} />
        <span style={{ flex: 1, fontSize: fs(13.5), color: C.cream, lineHeight: 1.4 }}>
          {t ? t("autosave_off_card") : "La sauvegarde auto cloud est éteinte sur cet appareil : vos changements ne partent pas dans le cloud."}
        </span>
        <button type="button"
          onClick={() => {
            writeAutoSavePref(true);
            if (setAutoSaveDrive) setAutoSaveDrive(true);
          }}
          style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", minHeight: 44, padding: "5px 12px", borderRadius: 8, border: `1px solid ${C.amber}`, background: "transparent", color: C.amber, fontSize: fs(12.5), fontWeight: 700, cursor: "pointer" }}>
          {t ? t("autosave_off_enable") : "Activer"}
        </button>
        {/* The same gutter as the cloud-newer block: the way out is never
            adjacent to the action. */}
        <div style={{ width: 14, flexShrink: 0 }} aria-hidden="true" />
        <button type="button"
          onClick={() => { dismissAutoSaveReminder(); setTick((x) => x + 1); }}
          aria-label={t ? t("autosave_off_dismiss") : "Ne plus rappeler"}
          title={t ? t("autosave_off_dismiss") : "Ne plus rappeler"}
          style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0, width: 44, height: 44, background: "transparent", border: "none", color: C.tx3, fontSize: fs(20), cursor: "pointer" }}>×</button>
      </div>
    </div>
  );
}
