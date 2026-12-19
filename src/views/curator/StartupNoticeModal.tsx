// On-demand broadcast pop-up.
//
// Pairs with the `useStartupNotice` hook (src/hooks/useStartupNotice.ts)
// which fetches `public/notice.json` at every mount. If the file
// declares a fresh (unseen) message, this modal pops up automatically
// the next time the user opens the app — without any new build /
// deploy. Editing the JSON on the live site is the only step required
// to push a message to every user.
//
// Sequencing rule: the welcome modal (one-shot first-run) takes
// precedence — if `cave-curator-welcomed` isn't set yet, the notice
// modal silently defers itself so a brand-new user isn't drowned in
// two pop-ups at once. It will surface on the next launch once the
// welcome is dismissed.

import { useEffect, useState } from "react";
import { useAppCtx } from "../../AppContext.tsx";
import { alpha, fs, C, F } from "../../theme-curator.ts";
import { Lbl, PressCard } from "../../components/curator/primitives.tsx";
import { Orn, Ico } from "../../components/curator/icons.tsx";
import { Modal } from "../../components/curator/Modal.tsx";
import { useStartupNotice } from "../../hooks/useStartupNotice.ts";
import { noticeToneColor, noticeDefaultIcon } from "../../components/curator/Notice.tsx";
import { WELCOME_KEY as WELCOME_KEY_C } from "../../constants.ts";
import { lsGet } from "../../utils/appStorage.ts";

const WELCOME_KEY = WELCOME_KEY_C;

export function CuratorStartupNoticeModal() {
  const ctx = useAppCtx();
  const { t, lang } = ctx;
  const { notice, dismiss } = useStartupNotice(lang || "fr");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!notice) return;
    let welcomed: string;
    try {
      welcomed = lsGet(WELCOME_KEY) || "";
    } catch (_e) {
      welcomed = "1";
    }
    if (welcomed !== "1") return;
    const r = requestAnimationFrame(() => setOpen(true));
    return () => cancelAnimationFrame(r);
  }, [notice]);

  if (!notice) return null;

  const close = () => {
    setOpen(false);
    dismiss();
  };

  const accent = noticeToneColor(notice.tone);
  const glyph = noticeDefaultIcon(notice.tone);
  const heading = notice.title || (t ? t("notice_default_title") : "Information");

  return (
    // `capHeight` + a `flex:1; minHeight:0; overflowY:auto` body — the house
    // pattern for any modal whose content may exceed the screen.
    //
    // IT WAS MISSING HERE, AND THE SYMPTOM IS NOT « ça déborde » (it
    // overflows) BUT « on ne peut pas scroller » (you cannot scroll), reported
    // from an iPhone. The `Modal` backdrop carries `overflowY:auto` AND
    // `alignItems:center`: a child taller than its centred container overflows
    // on BOTH sides, and a scrolling container cannot reach what sticks out
    // BEFORE its origin. The top of the text therefore became unreachable —
    // not merely uncomfortable, unreadable. That is the reason `capHeight`
    // exists, and this caller was not using it.
    //
    // A broadcast notice is precisely the content whose length is NOT known
    // when the component is written: it comes from notice.json and can change
    // without a rebuild. This modal must therefore assume overflow, never
    // depend on its absence. Header and button stay outside the scroll — the
    // « C'est noté » button must stay reachable without reading through the
    // text.
    <Modal
      open={open}
      onClose={close}
      maxWidth={460}
      align="center"
      capHeight
      ariaLabel={heading}
    >
      <div style={{ padding: "26px 24px 4px", textAlign: "center", flexShrink: 0 }}>
        <div style={{
          display: "inline-flex", alignItems: "center", gap: 10, marginBottom: 14,
        }}>
          <Orn color={accent} />
          <Lbl color={accent} size={11}>
            {t ? t("notice_kicker") : "Annonce"}
          </Lbl>
          <Orn color={accent} />
        </div>

        {/* `flex` + `margin: 0 auto`, NOT `inline-flex`. MEASURED in Chromium:
            as inline-flex the badge sat at x=212 while the « ◆ NOTICE ◆ »
            strip ended at x=212 — both on the SAME line, touching, the badge
            biting into the right-hand diamond. Two inline siblings flow one
            after the other, and the `marginBottom` each of them carried shows
            they were meant to be stacked. Predates this fix: both `display`
            values are identical in the previous version. */}
        <div style={{
          display: "flex", alignItems: "center", justifyContent: "center",
          width: 52, height: 52, borderRadius: 26,
          background: alpha(accent, "1f"), border: `1px solid ${alpha(accent, "55")}`,
          color: accent, margin: "0 auto 14px",
        }}>
          <Ico name={glyph} size={22} sw={1.7} />
        </div>

        <div style={{
          fontFamily: F.display, fontSize: fs(28), color: C.ivory,
          letterSpacing: -0.4, lineHeight: 1.15, marginBottom: 10,
          fontStyle: "italic",
        }}>
          {heading}
        </div>
      </div>

      {notice.body && (
        // `minHeight:0` is load-bearing: a flex child defaults to
        // `min-height:auto` and refuses to shrink below its content's height
        // — without it, the region does not scroll and the overflow comes
        // straight back.
        <div style={{
          flex: 1, minHeight: 0, overflowY: "auto", overscrollBehavior: "contain",
          padding: "0 24px",
        }}>
          <div style={{
            fontSize: fs(15), color: C.tx2, lineHeight: 1.55,
            maxWidth: 380, margin: "0 auto",
            fontFamily: F.body, whiteSpace: "pre-wrap",
            // LEFT-ALIGNED, against the centred title. A notice may be a
            // single sentence — centred, it looked fine — but this one carries
            // four numbered steps, and centred lines lose the start of each
            // one. The component does not know the length of what it shows:
            // left is the only alignment correct for both cases.
            textAlign: "left",
          }}>
            {notice.body}
          </div>
        </div>
      )}

      <div style={{ padding: "18px 24px 22px", flexShrink: 0 }}>
        <PressCard onClick={close} style={{
          padding: "12px 14px", textAlign: "center",
          background: `linear-gradient(135deg, ${accent}, ${alpha(accent, "cc")})`,
          border: "none", borderRadius: 8,
          color: C.bg, fontFamily: F.body, fontSize: fs(15), fontWeight: 700,
          boxShadow: `0 6px 18px ${alpha(accent, "55")}`,
        }}>
          {t ? t("welcome_got_it") : "C'est noté"}
        </PressCard>
      </div>
    </Modal>
  );
}
