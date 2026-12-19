// « Contacter le développeur » — the in-app contact form, opened from
// Settings → Aide & infos. It posts through `sendContactMessage`
// (utils/contactForm.ts) to the Cloudflare Worker that mails the owner; the
// app keeps no copy. It is the only way to write from the app: the mailto
// « Contact par e-mail » link that sat beside it in v1.2 build 3 was removed
// on the user's decision.
//
// The draft survives closing this modal while Settings stays open (the
// component stays mounted with it), so a stray tap on the backdrop loses
// nothing; it is cleared once the message is SENT, or when Settings closes.
//
// No honeypot field here, deliberately. The Worker accepts one (`website`), but
// a hidden input in a real form is exactly what a password manager or iOS
// autofill can fill — and a filled honeypot is DROPPED SILENTLY by design, so
// the user would see « envoyé » for a message nobody receives. Bots that find
// the endpoint post to it directly. What limits them is the Worker's caps —
// 3 per minute per IPv4 address or IPv6 /64, 5 per minute for everyone
// together, 100 per UTC day (`daily_limit`, docs/integrations.md) — NOT the
// Origin check, which a script simply forges; that check only keeps other
// sites' pages from posting through a visitor's browser.

import { useEffect, useRef, useState } from "react";
import { useAppCtx } from "../../AppContext.tsx";
import { fs, C, F, CARD_BG } from "../../theme-curator.ts";
import { APP_VERSION, APP_BUILD, CONTACT_EMAIL } from "../../constants.ts";
import { Modal, ModalHeader } from "../../components/curator/Modal.tsx";
import { ModalAction } from "../../components/curator/ModalAction.tsx";
import { Notice } from "../../components/curator/Notice.tsx";
import { TextField, TextAreaField } from "../../components/curator/FormFields.tsx";
import { sendContactMessage, CONTACT_LIMITS, type ContactError } from "../../utils/contactForm.ts";

export function CuratorContactModal({ open, onClose, fetchImpl }: {
  open: boolean;
  onClose: () => void;
  /** Tests inject a fake; the app uses the global fetch. */
  fetchImpl?: typeof fetch;
}) {
  const ctx = useAppCtx();
  const { t, lang } = ctx;
  const setContactFormOpen = ctx.setContactFormOpen;
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState<ContactError | null>(null);

  // A typed message is unsaved work: report it so an automatic update does not
  // reload over it (`deferAutoUpdate` in App.tsx). Only while the modal is ON
  // SCREEN — that predicate describes what the user can see — and cleared on
  // unmount so a closed Settings never blocks an update.
  const hasDraft = open && !sent && (String(message).trim() !== "" || String(name).trim() !== "" || String(email).trim() !== "");
  useEffect(() => {
    if (setContactFormOpen) setContactFormOpen(hasDraft);
    return function () { if (setContactFormOpen) setContactFormOpen(false); };
  }, [hasDraft, setContactFormOpen]);

  // Reopening after a successful send starts a fresh message. Keyed on the
  // OPENING edge, not on `sent`: `sent` flips true while the modal is still up
  // showing the confirmation, and resetting it then would hide it.
  const wasOpen = useRef(open);
  useEffect(() => {
    if (open && !wasOpen.current && sent) { setSent(false); setErr(null); }
    wasOpen.current = open;
  }, [open, sent]);

  // The fallback address comes from .env (CONTACT_EMAIL), not the
  // dictionaries, so a fork changes it in one place.
  function withEmail(s: string): string { return String(s).replace("{email}", () => CONTACT_EMAIL); }

  function errText(code: ContactError): string {
    switch (code) {
      case "offline": return t("contact_err_offline");
      case "network": return t("contact_err_network");
      case "rate_limited": return t("contact_err_rate_limited");
      case "daily_limit": return withEmail(t("contact_err_daily_limit"));
      case "message_required": return t("contact_err_message_required");
      case "message_too_long": return t("contact_err_message_too_long");
      case "name_too_long": return t("contact_err_name_too_long");
      case "bad_email": return t("contact_err_bad_email");
      default: return withEmail(t("contact_err_unavailable"));
    }
  }

  async function submit() {
    if (sending) return;
    setErr(null);
    setSending(true);
    const res = await sendContactMessage(
      { name, email, message },
      { lang: String(lang || ""), build: APP_VERSION + " · " + APP_BUILD },
      fetchImpl,
    );
    setSending(false);
    if (res.ok) {
      setSent(true);
      setName(""); setEmail(""); setMessage("");
    } else {
      setErr(res.error);
    }
  }

  const over = message.length > CONTACT_LIMITS.message;

  return (
    <Modal open={open} onClose={onClose} maxWidth={500} ariaLabel={t("contact_title")}>
      <ModalHeader overline={t("sec_help_info")} title={t("contact_title")} onClose={onClose} accent={C.brassHi} />
      <div style={{ padding: "0 18px 18px" }}>
        {sent ? (
          <>
            <Notice tone="success" style={{ marginBottom: 14 }}>{t("contact_sent")}</Notice>
            <ModalAction variant="primary" onClick={onClose} style={{ width: "100%" }}>
              {t("btn_close")}
            </ModalAction>
          </>
        ) : (
          <>
            <div style={{ fontFamily: F.body, fontSize: fs(15), color: C.tx2, lineHeight: 1.55, marginBottom: 14 }}>
              {t("contact_intro")}
            </div>
            <div style={{
              background: CARD_BG, border: `1px solid ${C.rule}`, borderRadius: 8,
              padding: "14px 16px", display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 14,
            }}>
              <TextField label={t("contact_lbl_name")} value={name} onChange={setName} />
              <TextField label={t("contact_lbl_email")} type="email" value={email} onChange={setEmail} />
              <TextAreaField label={t("contact_lbl_message")} value={message}
                onChange={(v: string) => { setMessage(v); if (err === "message_required") setErr(null); }} minHeight={140} />
              {over && (
                <div style={{ fontFamily: F.mono, fontSize: fs(12), color: C.oxbloodHi, marginTop: -8 }}>
                  {message.length} / {CONTACT_LIMITS.message}
                </div>
              )}
            </div>
            <div style={{ fontFamily: F.body, fontSize: fs(13), color: C.tx3, lineHeight: 1.5, marginTop: 10 }}>
              {t("contact_privacy_note")}
            </div>
            {err && (
              <Notice tone="error" style={{ marginTop: 12 }}>{errText(err)}</Notice>
            )}
            <div style={{ display: "flex", gap: 10, marginTop: 14 }}>
              <ModalAction variant="secondary" onClick={onClose} style={{ flex: 1 }}>
                {t("btn_cancel")}
              </ModalAction>
              {/* ACTIVE even with an empty message, on the user's decision
                  (19 Dec 2026): greyed out, it read as broken with nothing
                  saying why. A tap on an empty draft is caught locally by
                  validateContactDraft (no request) and says « Écrivez votre
                  message… »; only an in-flight send disables it. */}
              <ModalAction variant="primary" onClick={submit} style={{ flex: 1 }}
                disabled={sending}>
                {sending ? t("contact_sending") : t("contact_btn_send")}
              </ModalAction>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
