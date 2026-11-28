// « Aucune pipe » — shared by the session form and the tasting setup.
//
// A session is smoked IN a pipe, and both screens refuse to save without one
// (`canSave` / `canIgnite` require `pipeId`) — while saying nothing about it.
// A newcomer who had added a tobacco but no pipe met a greyed « Ajouter » /
// « Allumer » next to a Pipe menu holding only « — », with no asterisk on the
// field and no reason anywhere (first-run audit, findings 1 and 2). The
// tasting already had this exact notice for the missing TOBACCO; this is its
// twin, and it carries the way out, because the dock is hidden on the
// tasting screen.
import { useAppCtx } from "../../AppContext.tsx";
import { Notice } from "./Notice.tsx";
import { PressCard } from "./primitives.tsx";
import { alpha, fs, C, F } from "../../theme-curator.ts";

export function NoPipeNotice() {
  const { t, nav, BP, setPipeForm, setEditPipeId } = useAppCtx();
  const openAddPipe = () => {
    // Blank working copy, like every « + » (see openAddPipe in PipesListView).
    if (BP && setPipeForm) setPipeForm(Object.assign({}, BP));
    if (setEditPipeId) setEditPipeId(null);
    nav && nav("addP");
  };
  return (
    <Notice tone="warn">
      {t ? t("no_pipe_notice") : "Aucune pipe en service : une séance se fume dans une pipe. Ajoutez-en une d'abord."}
      <div style={{ marginTop: 10 }}>
        <PressCard onClick={openAddPipe} style={{
          display: "inline-flex", padding: "7px 13px",
          background: alpha(C.amber, "22"), border: `1px solid ${alpha(C.amber, "66")}`,
          borderRadius: 8, color: C.amber,
          fontFamily: F.mono, fontSize: fs(13), letterSpacing: 1.1,
          textTransform: "uppercase", fontWeight: 700,
        }}>{t ? t("btn_add_pipe") : "Ajouter une pipe"}</PressCard>
      </div>
    </Notice>
  );
}
