// CatalogueMissing — no catalogue is loaded, and here is how
// to load one.
//
// It REPLACES the former `CatalogUnavailable`, whose whole subject no longer
// exists: that banner explained a failed CHUNK DOWNLOAD and offered a reload,
// because a dynamic `import()` that fails is remembered as a failure in the
// browser's module map and only a fresh JS context clears it. The app ships no
// chunk now, so there is nothing to re-download and a reload fixes nothing.
//
// It used to appear in the tobacco and wish forms too, on the reasoning that
// a missing catalogue must be visible where it would have helped. REVERSED on
// the user's decision: every newcomer met it in « Identité » for a feature
// they had not set up (first-run audit). It now lives only on the reference
// base's own screen, and the base's surfaces appear once one is loaded.
//
// The CTA opens Paramètres → Données, the only place a base can be loaded.

import { Notice } from "./Notice.tsx";
import { ModalAction } from "./ModalAction.tsx";
import { useAppCtx } from "../../AppContext.tsx";

export function CatalogueMissing() {
  const { t, setImportModal, setSettingsTab } = useAppCtx();
  function open() {
    if (setSettingsTab) setSettingsTab("data");
    if (setImportModal) setImportModal(true);
  }
  return (
    <div style={{ marginBottom: 12 }}>
      <Notice tone="info">
        <div style={{ marginBottom: 8 }}>
          {t ? t("cat_missing_hint") : "Aucune base de référence chargée. La base de référence est votre propre fichier : téléchargez le modèle depuis Paramètres → Données, remplissez-le, puis chargez-le."}
        </div>
        <ModalAction variant="secondary" onClick={open}>
          {t ? t("btn_cat_open_settings") : "Ouvrir Paramètres → Données"}
        </ModalAction>
      </Notice>
    </div>
  );
}
