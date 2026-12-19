// THE FOUR MODULES THAT NO TEST IMPORTED.
//
// Measured rather than estimated: out of ~140 production modules, four were
// imported by NO test file — `EncryptionPromptModal`, `StartupNoticeModal`,
// `DbSyncDiff` and `platform`. It is a small surface, and that is the good
// news; what matters is WHICH.
//
// This header NAMED all four while the file covered only two, `platform`
// being explicitly excused further down and `StartupNoticeModal` neither
// covered nor excused — that is, a header promising more than its file, the
// very shape this repository corrects elsewhere. Fixed by ADDING the missing
// case rather than by weakening the sentence: the modal is mounted by
// `CuratorApp` and carries a rule its hook cannot see.
//
// `EncryptionPromptModal` guards the passphrase of the encrypted cloud
// backups. The repository says so in its own words: « phrase de passe
// oubliée = sauvegardes perdues. Il n'y a aucune récupération. » (forgotten
// passphrase = lost backups; there is no recovery). The two guards that
// protect the user from that loss — the minimum length and the CONFIRMATION
// at creation — were checked by nothing.
//
// `platform.ts` is not covered here: it is two constants computed at module
// load from the user agent, so testing them would require rewriting
// `navigator` before the import, and what that would check is vitest's
// ability to reload a module — not a rule of the application. The iOS/Android
// asymmetry they carry is already pinned elsewhere (`iosPwaDockGuard`, the
// parity note). A deliberate absence, not an oversight.

import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, fireEvent, act } from "@testing-library/react";
import React from "react";
import { AppCtx } from "../../AppContext.tsx";
import { CuratorEncryptionPromptModal } from "../../views/curator/EncryptionPromptModal.tsx";
import { CuratorStartupNoticeModal } from "../../views/curator/StartupNoticeModal.tsx";
import { DbSyncDiff } from "../../components/curator/DbSyncDiff.tsx";
import { CATS_EN, CUTS_EN, WELCOME_KEY } from "../../constants.ts";
import { translate } from "../../i18n.ts";
import { useStartupNotice } from "../../hooks/useStartupNotice.ts";

// The hook is mocked DELIBERATELY: its own suite covers the fetch and the
// parsing, and this block is about the modal's decision. Mocking what is
// already exercised elsewhere is what keeps the test's subject clean.
vi.mock("../../hooks/useStartupNotice.ts", () => ({
  useStartupNotice: vi.fn(() => ({ notice: null, dismiss: () => {} })),
}));

const t = (k: string) => translate("fr", k);

function withCtx(node: React.ReactNode, value: any) {
  return render(
    React.createElement(AppCtx.Provider, { value: value as any }, node),
  );
}

// ── The passphrase ───────────────────────────────────────────────────────────
describe("the encryption prompt protects against an unrecoverable loss", () => {
  let resolved: any;
  const ctx = (mode: "setup" | "unlock") => ({
    encryptionPrompt: { mode },
    resolveEncryptionPrompt: (v: any) => { resolved = v; },
    t,
  });

  beforeEach(() => { resolved = undefined; });

  function fields(c: HTMLElement) {
    return Array.from(c.querySelectorAll('input[type="password"]')) as HTMLInputElement[];
  }
  // Selection by the dictionary VALUE, never by a guessed word: my first
  // version looked for « débloquer » where the key says « Déverrouiller », so
  // the button could not be found in unlock mode — the lesson this repository
  // records for quoted labels.
  function byText(c: HTMLElement, txt: string) {
    return Array.from(c.querySelectorAll("[role='button'], button"))
      .find((e) => (e.textContent || "").trim() === txt) as HTMLElement | undefined;
  }
  function submitBtn(c: HTMLElement, mode: "setup" | "unlock") {
    return byText(c, t(mode === "setup" ? "enc_btn_enable" : "enc_btn_unlock"));
  }
  function cancelBtn(c: HTMLElement) {
    return byText(c, t("btn_cancel"));
  }

  it("SETUP mode: two fields, UNLOCK mode: one", () => {
    const a = withCtx(React.createElement(CuratorEncryptionPromptModal), ctx("setup"));
    expect(fields(a.container).length,
      "the confirmation disappeared — a typo would seal the backups").toBe(2);
    a.unmount();
    const b = withCtx(React.createElement(CuratorEncryptionPromptModal), ctx("unlock"));
    expect(fields(b.container).length,
      "unlock mode asks again for a confirmation it has no way to check").toBe(1);
  });

  it("a passphrase that is too short is REFUSED and the message says so", () => {
    const { container } = withCtx(React.createElement(CuratorEncryptionPromptModal), ctx("setup"));
    const [pw, cf] = fields(container);
    fireEvent.change(pw!, { target: { value: "court" } });
    fireEvent.change(cf!, { target: { value: "court" } });
    fireEvent.click(submitBtn(container, "setup")!);
    expect(resolved, "a 5-character passphrase was accepted").toBeUndefined();
    expect(container.textContent).toContain(t("enc_err_short_prefix").trim());
  });

  it("two entries that differ are REFUSED — that is the whole reason for the second field", () => {
    const { container } = withCtx(React.createElement(CuratorEncryptionPromptModal), ctx("setup"));
    const [pw, cf] = fields(container);
    fireEvent.change(pw!, { target: { value: "assez-longue-1" } });
    fireEvent.change(cf!, { target: { value: "assez-longue-2" } });
    fireEvent.click(submitBtn(container, "setup")!);
    expect(resolved,
      "an undetected typo would seal every future backup").toBeUndefined();
    expect(container.textContent).toContain(t("enc_err_mismatch"));
  });

  it("an empty passphrase is refused in BOTH modes", () => {
    for (const mode of ["setup", "unlock"] as const) {
      const { container, unmount } = withCtx(
        React.createElement(CuratorEncryptionPromptModal), ctx(mode));
      fireEvent.click(submitBtn(container, mode)!);
      expect(resolved, mode + ": an empty passphrase got through").toBeUndefined();
      expect(container.textContent, mode).toContain(t("enc_err_empty"));
      unmount();
    }
  });

  it("a valid entry is returned to the caller, as is", () => {
    const { container } = withCtx(React.createElement(CuratorEncryptionPromptModal), ctx("setup"));
    const [pw, cf] = fields(container);
    fireEvent.change(pw!, { target: { value: "une phrase secrète" } });
    fireEvent.change(cf!, { target: { value: "une phrase secrète" } });
    fireEvent.click(submitBtn(container, "setup")!);
    expect(resolved, "the passphrase was not returned, or was transformed")
      .toBe("une phrase secrète");
  });

  it("the irreversibility WARNING only appears at SETUP", () => {
    // At creation it must be read BEFORE choosing; when unlocking, the
    // passphrase already exists and repeating it would be alarm with no
    // possible action.
    const a = withCtx(React.createElement(CuratorEncryptionPromptModal), ctx("setup"));
    expect(a.container.textContent,
      "the user picks an unrecoverable passphrase without being warned")
      .toContain(t("enc_warn_lost_passphrase").slice(0, 30));
    a.unmount();
    const b = withCtx(React.createElement(CuratorEncryptionPromptModal), ctx("unlock"));
    expect(b.container.textContent).not.toContain(t("enc_warn_lost_passphrase").slice(0, 30));
  });

  it("cancel returns null — never a partial passphrase", () => {
    const { container } = withCtx(React.createElement(CuratorEncryptionPromptModal), ctx("setup"));
    fireEvent.change(fields(container)[0]!, { target: { value: "a-moitié-tapée" } });
    fireEvent.click(cancelBtn(container)!);
    expect(resolved,
      "a partial passphrase was returned to the caller, which would have used it to encrypt")
      .toBeNull();
  });

  it("renders nothing when no prompt is requested", () => {
    const { container } = withCtx(
      React.createElement(CuratorEncryptionPromptModal),
      { encryptionPrompt: null, resolveEncryptionPrompt: () => {}, t });
    expect(container.textContent).toBe("");
  });
});

// ── The catalogue diff ───────────────────────────────────────────────────────
describe("DbSyncDiff translates the enumerations and bounds the prose", () => {
  const xl = (v: string, m: any) => (m === (CATS_EN as any) ? "XL:" + v : "xl:" + v);

  it("category and cut go through xl(), with the RIGHT map", () => {
    // The module's comment says it: a German reader compared their record to
    // the catalogue and read « Anglais » and « Ribbon ». The
    // `no-raw-enum-render` rule is blind here — the read is a generic `d.db`.
    const { container } = render(React.createElement(DbSyncDiff, {
      diffs: [
        { field: "category", db: "Anglais", current: "Virginia" },
        { field: "cut", db: "Flake", current: "Ribbon" },
      ],
      t, xl,
    } as any));
    expect(container.textContent, "the category is not translated").toContain("XL:Anglais");
    expect(container.textContent, "the cut uses the categories map").toContain("xl:Flake");
  });

  it("a NON-enumerated field is not translated", () => {
    // Passing a composition through xl() would leave it intact today, but it
    // is the map that decides, not luck.
    const { container } = render(React.createElement(DbSyncDiff, {
      diffs: [{ field: "blend", db: "Virginia, Perique", current: "" }], t, xl,
    } as any));
    expect(container.textContent).toContain("Virginia, Perique");
    expect(container.textContent).not.toContain("xl:");
  });

  it("a long description is truncated to ~70 characters, with the ellipsis", () => {
    const long = "x".repeat(200);
    const { container } = render(React.createElement(DbSyncDiff, {
      diffs: [{ field: "description", db: long, current: "" }], t, xl,
    } as any));
    expect(container.textContent, "a 200-character line would break the diff's readability")
      .not.toContain("x".repeat(80));
    expect(container.textContent).toContain("…");
  });

  it("a missing value displays « — », never « undefined »", () => {
    const { container } = render(React.createElement(DbSyncDiff, {
      diffs: [{ field: "force", db: 3, current: 0 }], t, xl,
    } as any));
    expect(container.textContent).toContain("—");
    expect(container.textContent).not.toMatch(/undefined|null/);
  });

  it("a forged key does not resolve on Object.prototype", () => {
    // `ENUM_MAPS` is null-prototype by construction; a `field` equal to
    // `constructor` must fall back to the generic label, not to a function
    // rendered as a React child (which would bring the record down).
    expect(() => render(React.createElement(DbSyncDiff, {
      diffs: [{ field: "__proto__", db: "x", current: "y" },
              { field: "constructor", db: "a", current: "b" }],
      t, xl,
    } as any))).not.toThrow();
  });

  it("without xl(), the raw value passes — the fallback must not throw", () => {
    const { container } = render(React.createElement(DbSyncDiff, {
      diffs: [{ field: "category", db: "Anglais", current: "Virginia" }], t,
    } as any));
    expect(container.textContent).toContain("Anglais");
  });

  it("the field labels come from the dictionary, not from a literal", () => {
    const { container } = render(React.createElement(DbSyncDiff, {
      diffs: [{ field: "cut", db: "Flake", current: "Ribbon" }], t, xl,
    } as any));
    expect(container.textContent).toContain(t("lbl_cut"));
  });

  it("CUTS_EN is the map used for the cut", () => {
    // Non-vacuity: without it, the two cases above would pass with any map
    // whatsoever.
    const seen: string[] = [];
    render(React.createElement(DbSyncDiff, {
      diffs: [{ field: "cut", db: "Flake", current: "" }],
      t,
      xl: (v: string, m: any) => { seen.push(m === (CUTS_EN as any) ? "cuts" : "other"); return v; },
    } as any));
    expect(seen).toContain("cuts");
  });
});

// ── The startup notice ───────────────────────────────────────────────────────
// `useStartupNotice` has its own cases (JSON parsing, freshness, languages);
// what the HOOK cannot see is the rule carried by the MODAL — DEFERENCE to the
// welcome modal. The hook decides that a message is fresh, the modal decides
// whether it opens, and that second choice is guarded by
// `cave-curator-welcomed`. If it gives way, a brand-new user gets two stacked
// pop-ups, i.e. exactly what the file's comment claims to prevent. A shape
// already paid for here several times: it is the WIRING that rots, not the
// helper it calls.
describe("the startup notice defers to the welcome modal", () => {
  const notice = { id: "n1", tone: "info" as const, title: "Titre annonce", body: "Corps" };
  let dismissed = 0;

  beforeEach(() => {
    dismissed = 0;
    localStorage.removeItem(WELCOME_KEY);
    vi.mocked(useStartupNotice).mockReturnValue({
      notice, dismiss: () => { dismissed += 1; },
    } as any);
  });

  // The modal only opens on the NEXT frame (`requestAnimationFrame`), so we
  // wait for the FRAME and not for a delay: my first version slept 0 ms and
  // passed intermittently — a case that succeeds depending on scheduling is
  // the failure this repository names « a fix is a CONDITION, not a longer
  // sleep ».
  async function flushFrame() {
    await act(async () => {
      await new Promise((r) => requestAnimationFrame(() => r(null)));
    });
  }

  it("opens once the welcome has been acknowledged", async () => {
    localStorage.setItem(WELCOME_KEY, "1");
    const { container } = withCtx(
      React.createElement(CuratorStartupNoticeModal), { t, lang: "fr" },
    );
    await flushFrame();
    expect(container.textContent).toContain("Titre annonce");
  });

  it("renders NOTHING until the welcome is acknowledged", async () => {
    // The flag is absent: first launch. The message stays fresh and will come
    // up again at the next launch — it must not stack up now.
    const { container } = withCtx(
      React.createElement(CuratorStartupNoticeModal), { t, lang: "fr" },
    );
    await flushFrame();
    expect(container.textContent).not.toContain("Titre annonce");
  });

  it("closing consumes the notice (otherwise it would come back at every launch)", async () => {
    localStorage.setItem(WELCOME_KEY, "1");
    const { container } = withCtx(
      React.createElement(CuratorStartupNoticeModal), { t, lang: "fr" },
    );
    await flushFrame();
    const btn = Array.from(container.querySelectorAll("[role='button'], button"))
      .find((e) => (e.textContent || "").trim() === t("welcome_got_it")) as HTMLElement;
    // No `if (btn)`: a vanished button must turn RED, never pass.
    expect(btn, "the acknowledge button").toBeTruthy();
    fireEvent.click(btn);
    expect(dismissed).toBe(1);
  });
});
