// Four rules of `src/views/curator/SettingsModal.tsx` that NOTHING guarded.
//
// Each was probed by mutation, with the WHOLE suite run every time
// (5 859 cases, 302 files): all four mutations went green, give or take the
// background noise (docChecks / docFiles, two pre-existing unrelated
// failures). These are therefore not line-coverage holes — they are four
// controls whose breakage costs CI nothing and the user a lot.
//
// What made them invisible, and it keeps recurring: the business logic of
// these four paths IS tested, elsewhere and well (`cloudEncryptionWiring` for
// encryption, `useImportConfirm` for the merge). What was tested nowhere is
// the view's WIRING to that logic — which button calls what, with which
// argument, and under which condition. A correct engine behind a crossed wire
// behaves exactly like a broken engine.
//
// Shape: finding the control is a PRE-CONDITION (`expect(...).toBeTruthy()`
// before any click), never an `if`. A vanished control must make the case
// FAIL, not let it pass with zero assertions.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, waitFor } from "@testing-library/react";
import { renderWithCtx } from "../viewTestUtils";
import { CuratorSettingsModal } from "../../views/curator/SettingsModal";
import { LANG } from "../../i18n.ts";

// Real FR resolver: the harness's default `t` returns the KEY, so
// « Fusionner » would never appear in the DOM and any assertion on the French
// label would be meaningless.
const trFr = (k: string) => (LANG.fr as any)[k] || k;

beforeEach(() => {
  try { localStorage.setItem("cave-settings-tab", "data"); } catch (_e) {}
});

function baseCtx(over: Record<string, any> = {}): Record<string, any> {
  return {
    importModal: true,
    t: trFr,
    settingsTab: "data",
    setSettingsTab: () => {},
    modalOpenTs: { current: 0 },
    data: { tobaccos: [], pipes: [], accessories: [], sessions: [], wishlist: [] },
    tkGet: () => null,
    ...over,
  };
}

// ─────────────────────────────────────────────────────────────────────────
// 1 + 2. THE CLOUD BACKUP ENCRYPTION TOGGLE
//
// Each direction of this toggle carries a guard, and neither of the two was
// exercised.
//
// TURNING IT OFF costs confidentiality: `saveDriveEncryptionEnabled(false)`
// sits behind a `window.confirm` because the FOLLOWING backups will go to the
// cloud provider in plaintext. Probed by calling
// `saveDriveEncryptionEnabled(false)` whatever the answer: suite green. A
// finger brushing the toggle decrypts the cellar and the refusal is useless.
//
// TURNING IT ON costs THE BACKUP ITSELF, and it is the dearer of the two.
// `requestDrivePassphrase("setup")` can be cancelled (`pw === null`); the
// `if (!pw) return;` exists so that « encryption on » never happens without a
// passphrase. Probed by removing that return: suite green. The resulting
// state is not cosmetic — `cloudEncryptionWiring.test.ts` measures exactly
// what it produces: « encryption on + passphrase missing: the auto-save
// uploads NOTHING ». In other words a cancelled tap silently stops every
// cloud backup, with no message, until the user thinks of going back into
// Settings.
// ─────────────────────────────────────────────────────────────────────────
describe("SettingsModal — the cloud encryption toggle", () => {
  function findToggle(container: HTMLElement): HTMLElement {
    const el = container.querySelector(`[aria-label="${trFr("enc_toggle_label")}"]`);
    expect(el, "the encryption toggle cannot be found in the Data tab")
      .toBeTruthy();
    return el as HTMLElement;
  }

  let confirmSpy: ReturnType<typeof vi.spyOn>;
  afterEach(() => { if (confirmSpy) confirmSpy.mockRestore(); });

  it("turning it OFF asks first — and a refusal leaves encryption in place", () => {
    confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);
    const ctx = baseCtx({
      driveEncryptionEnabled: true,
      drivePassphrase: "la-phrase",
      saveDriveEncryptionEnabled: vi.fn(),
      setDrivePassphrase: vi.fn(),
      requestDrivePassphrase: vi.fn(),
    });
    const { container } = renderWithCtx(<CuratorSettingsModal />, ctx);
    fireEvent.click(findToggle(container as HTMLElement));
    expect(confirmSpy.mock.calls.length,
      "decrypting the following backups without asking anything").toBeGreaterThan(0);
    expect(ctx.saveDriveEncryptionEnabled,
      "a refusal must leave everything in place").not.toHaveBeenCalled();
  });

  it("… and does turn it off when the answer is yes", () => {
    // The positive half. Without it, unplugging the toggle completely would
    // leave the case above green: a dead control passes the refusal test, and
    // the user could never disable it again.
    confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    const ctx = baseCtx({
      driveEncryptionEnabled: true,
      drivePassphrase: "la-phrase",
      saveDriveEncryptionEnabled: vi.fn(),
      setDrivePassphrase: vi.fn(),
      requestDrivePassphrase: vi.fn(),
    });
    const { container } = renderWithCtx(<CuratorSettingsModal />, ctx);
    fireEvent.click(findToggle(container as HTMLElement));
    expect(ctx.saveDriveEncryptionEnabled).toHaveBeenCalledTimes(1);
    expect(ctx.saveDriveEncryptionEnabled).toHaveBeenCalledWith(false);
  });

  it("turning it ON without giving a passphrase enables NOTHING", async () => {
    const ctx = baseCtx({
      driveEncryptionEnabled: false,
      drivePassphrase: null,
      saveDriveEncryptionEnabled: vi.fn(),
      setDrivePassphrase: vi.fn(),
      // The cancelled prompt: the user touched the toggle and then gave
      // up.
      requestDrivePassphrase: vi.fn().mockResolvedValue(null),
    });
    const { container } = renderWithCtx(<CuratorSettingsModal />, ctx);
    fireEvent.click(findToggle(container as HTMLElement));
    await waitFor(() => expect(ctx.requestDrivePassphrase).toHaveBeenCalledTimes(1));
    expect(ctx.requestDrivePassphrase).toHaveBeenCalledWith("setup");
    // Both halves of the forbidden state. `saveDriveEncryptionEnabled(true)`
    // without a passphrase is the auto-save uploading nothing any more; and a
    // `null` passphrase pushed into memory would overwrite an already loaded
    // one along the way.
    expect(ctx.saveDriveEncryptionEnabled,
      "encryption \"on\" without a passphrase = no cloud backup at all any more").not.toHaveBeenCalled();
    expect(ctx.setDrivePassphrase,
      "a cancelled prompt must not touch the passphrase in memory").not.toHaveBeenCalled();
  });

  it("… and does enable it when the passphrase is given", async () => {
    // The mirror: without it, a toggle that NEVER enables would pass the case
    // above, and nobody could encrypt their backups any more.
    const ctx = baseCtx({
      driveEncryptionEnabled: false,
      drivePassphrase: null,
      saveDriveEncryptionEnabled: vi.fn(),
      setDrivePassphrase: vi.fn(),
      requestDrivePassphrase: vi.fn().mockResolvedValue("ma-phrase-secrete"),
    });
    const { container } = renderWithCtx(<CuratorSettingsModal />, ctx);
    fireEvent.click(findToggle(container as HTMLElement));
    await waitFor(() => expect(ctx.saveDriveEncryptionEnabled).toHaveBeenCalledTimes(1));
    expect(ctx.saveDriveEncryptionEnabled).toHaveBeenCalledWith(true);
    expect(ctx.setDrivePassphrase).toHaveBeenCalledWith("ma-phrase-secrete");
  });
});

// ─────────────────────────────────────────────────────────────────────────
// 3 + 4. THE IMPORT PANEL — the three cards and the picker
//
// This panel is the only surface of the app where the user explicitly
// chooses to OVERWRITE their cellar. `applyImport("replace")` erases the
// local data; `applyImport("merge")` erases nothing. A single word separates
// the two calls, they are thirty lines apart in the same file, and the two
// cards look alike feature for feature.
//
// Probed by rewiring the « Fusionner » card to `applyImport("replace")`:
// WHOLE suite green. It is the dearest mutation of the four — the card whose
// text promises « Rien n'est effacé » (nothing is erased) erases everything,
// and there is neither a confirmation nor a trash behind it (the trash keeps
// deletions one by one, not a replacement of the whole database).
//
// Also probed by removing `selectedSet` from the picker's call: suite green.
// A user who ticks two tobaccos out of four hundred receives four hundred,
// and there is no undo for a merge.
// ─────────────────────────────────────────────────────────────────────────
describe("SettingsModal — the import panel", () => {
  const parsed = {
    tobaccos: [
      { id: "t1", brand: "Halvorsen", name: "Brackwater" },
      { id: "t2", brand: "R.T. Mallow", name: "Vondel" },
    ],
    pipes: [{ id: "p1", brand: "Østergaard", name: "Corvane" }],
    wishlist: [],
    accessories: [],
    sessions: [],
  };

  function renderPanel(over: Record<string, any> = {}) {
    const applyImport = vi.fn();
    const cancelImport = vi.fn();
    const r = renderWithCtx(<CuratorSettingsModal />, baseCtx({
      applyImport,
      cancelImport,
      importConfirm: {
        parsed,
        imgData: {},
        dupCounts: { tobaccos: 0, pipes: 0, wishlist: 0, accessories: 0 },
        incoming: { tobaccos: 2, pipes: 1, wishlist: 0, accessories: 0, sessions: 0 },
      },
      ...over,
    }));
    return { ...r, applyImport, cancelImport };
  }

  // The three cards are `PressCard`s: `role="button"` ONLY as long as they
  // carry an `onClick`. An unplugged card therefore drops out of this search
  // — and the `expect(...).toBe(1)` turns that into a failure instead of a
  // silence.
  function findCard(container: HTMLElement, label: string): HTMLElement {
    const hits = (Array.from(container.querySelectorAll("[role='button']")) as HTMLElement[])
      .filter((b) => (b.textContent || "").trim().startsWith(label));
    expect(hits.length, `the « ${label} » card must be present and unique`).toBe(1);
    return hits[0]!;
  }

  it("« Fusionner » requests a MERGE — never a replace", () => {
    const { container, applyImport } = renderPanel();
    fireEvent.click(findCard(container as HTMLElement, trFr("import_merge")));
    expect(applyImport).toHaveBeenCalledTimes(1);
    // The first argument IS the rule. The card announces « Rien n'est
    // effacé »: a "replace" here erases the whole cellar without confirmation.
    expect(applyImport.mock.calls[0]![0]).toBe("merge");
  });

  it("« Remplacer » ASKS first — and a refusal imports nothing", () => {
    // The card is the only one of the three that erases, and the only one
    // without a safety net: the trash keeps individual deletions, not a
    // database replacement. It therefore got the same confirmation as « Vider
    // la corbeille » and « Retirer le catalogue ». Without this case, removing
    // the confirmation would cost CI nothing.
    const spy = vi.spyOn(window, "confirm").mockReturnValue(false);
    try {
      const { container, applyImport } = renderPanel();
      fireEvent.click(findCard(container as HTMLElement, trFr("import_replace")));
      expect(spy.mock.calls.length, "erasing the cellar without asking anything").toBeGreaterThan(0);
      expect(applyImport, "a refusal must leave everything in place").not.toHaveBeenCalled();
    } finally { spy.mockRestore(); }
  });

  it("… and does replace when the answer is yes", () => {
    // Both mirrors at once. Without this one, a confirmation that NEVER
    // accepts would pass the case above and a clean restore from a backup
    // would become impossible; and wiring BOTH cards to "merge" would pass
    // too, the user then getting a mix of their old cellar and the backup
    // instead of the backup.
    const spy = vi.spyOn(window, "confirm").mockReturnValue(true);
    try {
      const { container, applyImport } = renderPanel();
      fireEvent.click(findCard(container as HTMLElement, trFr("import_replace")));
      expect(applyImport).toHaveBeenCalledTimes(1);
      expect(applyImport.mock.calls[0]![0]).toBe("replace");
    } finally { spy.mockRestore(); }
  });

  // Build 46: a file that DESCENDS from the device's cellar (its lineage
  // contains the local revision) erases nothing that does not come back. The
  // panel says so, recommends « Remplacer », and the confirmation no longer
  // shouts « effacés » (erased) — but it stays, fail-closed.
  it("descendant file: note, « Recommandé », and a confirmation that does not talk about erasing", () => {
    const spy = vi.spyOn(window, "confirm").mockReturnValue(false);
    try {
      const base = renderPanel();
      expect(base.container.textContent).not.toContain(trFr("import_lossless_note"));
      base.unmount();
      const { container, applyImport } = renderPanel({
        importConfirm: {
          parsed, imgData: {}, replaceIsLossless: true,
          dupCounts: { tobaccos: 0, pipes: 0, wishlist: 0, accessories: 0 },
          incoming: { tobaccos: 2, pipes: 1, wishlist: 0, accessories: 0, sessions: 0 },
        },
      });
      expect(container.textContent).toContain(trFr("import_lossless_note"));
      const card = findCard(container as HTMLElement, trFr("import_replace"));
      expect(card.textContent).toContain(trFr("import_recommended"));
      fireEvent.click(card);
      expect(spy.mock.calls[0]![0]).toBe(trFr("import_replace_confirm_lossless"));
      expect(applyImport, "a refusal still imports nothing").not.toHaveBeenCalled();
    } finally { spy.mockRestore(); }
  });

  // A cloud file that arrived in clear while encryption is on used to be
  // accepted without a word. The panel says it before anything is applied,
  // and refuses nothing: a backup older than the switch is in this state.
  it("unencrypted cloud file with encryption on: an announced warning, and both choices still there", () => {
    const base = renderPanel();
    expect(base.container.querySelector("[data-testid='import-unencrypted-warn']"), "control: no warning by default").toBeNull();
    base.unmount();
    const { container } = renderPanel({
      importConfirm: {
        parsed, imgData: {}, unencryptedFile: true,
        dupCounts: { tobaccos: 0, pipes: 0, wishlist: 0, accessories: 0 },
        incoming: { tobaccos: 2, pipes: 1, wishlist: 0, accessories: 0, sessions: 0 },
      },
    });
    const warn = container.querySelector("[data-testid='import-unencrypted-warn']");
    expect(warn, "the warning is shown").not.toBeNull();
    expect(warn!.getAttribute("role")).toBe("alert");
    expect(warn!.textContent).toContain(trFr("import_unencrypted_warn"));
    findCard(container as HTMLElement, trFr("import_replace"));
    findCard(container as HTMLElement, trFr("import_merge"));
  });

  it("merge only (CSV): no recommendation for an absent « Remplacer »", () => {
    const { container } = renderPanel({
      importConfirm: {
        parsed, imgData: {}, replaceIsLossless: true, mergeOnly: true,
        dupCounts: { tobaccos: 0, pipes: 0, wishlist: 0, accessories: 0 },
        incoming: { tobaccos: 2, pipes: 1, wishlist: 0, accessories: 0, sessions: 0 },
      },
    });
    expect(container.textContent).not.toContain(trFr("import_lossless_note"));
  });

  it("« Annuler » touches nothing", () => {
    // Third exit of the same panel: it must give up, not import.
    const { container, applyImport, cancelImport } = renderPanel();
    fireEvent.click(findCard(container as HTMLElement, trFr("btn_cancel")));
    expect(cancelImport).toHaveBeenCalledTimes(1);
    expect(applyImport, "giving up must import NOTHING").not.toHaveBeenCalled();
  });

  it("« Importer la sélection » passes the SELECTION, not the whole file", () => {
    const { container, applyImport } = renderPanel();
    // Switch to the picker.
    fireEvent.click(findCard(container as HTMLElement, trFr("import_select_items")));

    const rows = Array.from(
      (container as HTMLElement).querySelectorAll("[role='checkbox']"),
    ) as HTMLElement[];
    expect(rows.length, "the picker must list the file's three entities").toBe(3);

    const target = rows.find((r) =>
      (r.getAttribute("aria-label") || "").includes("Brackwater"));
    expect(target, "the tobacco row to tick cannot be found").toBeTruthy();

    const confirmBtn = () => Array.from(
      (container as HTMLElement).querySelectorAll("button"),
    ).find((b) => (b.textContent || "").includes(trFr("import_action_selection")));

    // ── REVERSAL, recorded on the assertion rather than deleted ──
    // This required the button to be INERT on opening, because nothing was
    // ticked. The screen now opens with EVERYTHING TICKED: a usage report had
    // concluded that the import « only brought the tobaccos » when only the
    // tobaccos had been ticked, the short path — tick the first section and
    // confirm — leaving the rest aside without anything saying so.
    //
    // THE CASE'S CONCERN REMAINS WHOLE, AND IT IS BETTER EXERCISED THAN BEFORE.
    // `applyImport` treats the absence of a selection as « take everything »,
    // so confirming an EMPTY set would import the whole file. That state used
    // to be the opening state; it is now reachable only by unticking
    // everything — which is what this case now does, i.e. through the path a
    // user can actually take.
    const before = confirmBtn();
    expect(before, "the picker's confirm button cannot be found").toBeTruthy();
    expect((before as HTMLButtonElement).disabled,
      "the selection does not start fully ticked").toBe(false);

    // Untick everything: we fall back to the empty set, and the guard must hold.
    rows.forEach((r) => fireEvent.click(r));
    expect((confirmBtn() as HTMLButtonElement).disabled,
      "confirming an empty selection would import the whole file").toBe(true);

    // Then a single row ticked again.
    fireEvent.click(target as HTMLElement);

    const after = confirmBtn();
    expect(after, "the confirm button disappeared after ticking").toBeTruthy();
    expect((after as HTMLButtonElement).disabled,
      "a ticked row must enable the confirmation").toBe(false);
    fireEvent.click(after as HTMLButtonElement);

    expect(applyImport).toHaveBeenCalledTimes(1);
    expect(applyImport.mock.calls[0]![0]).toBe("merge");
    // The SECOND argument is the whole rule: without it, `applyImport` merges
    // the entire file. The "kind:id" encoding is the one
    // `useImportConfirm.applyImport` expects — a badly encoded set would
    // select nothing, which is the other half of the same defect.
    const sel = applyImport.mock.calls[0]![1];
    expect(sel, "the selection must be passed on").toBeInstanceOf(Set);
    expect(Array.from(sel as Set<string>)).toEqual(["tobacco:t1"]);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// 5 + 6. THE DRIVE BACKUP PICKER — the radio must choose THE ONE it names,
// and the panel must describe THE ONE that is chosen.
//
// It leads to the most destructive action of the application: « Importer »
// there opens the picker whose « Remplacer » replaces the whole cellar, with
// no trash behind it — the trash keeps individual deletions, not a database
// replacement. (The panel once replaced at once and said « Remplace tout. »;
// it now says the choice comes next, `confirm_restore_next`.)
//
// Probed, WHOLE suite every time (5881 cases / 305 files):
//
//   the radio always writes `sel: 0`                        → 5881 green
//   the three `options[sel]` reads become `options[0]`      → 5881 green
//
// The first breakage restores the WRONG backup: one picks the one from the
// day before yesterday because yesterday's was incomplete, and gets
// yesterday's. The second is nastier — the restore goes to the right one,
// but BOTH warnings (« this backup seems empty », « it contains less data
// than your local version ») describe another row: a safeguard that
// reassures about a file one is not going to restore, or that alarms about a
// file one did not choose.
//
// WHY NOTHING SAW IT, and it is exactly the defect already paid for on
// `CompareModal`'s cross: the existing cases mount the picker with `sel: 0`.
// At `sel: 0`, reading `options[sel]` and reading `options[0]` are
// indistinguishable. The rule is only verifiable from TWO options upward,
// with a chosen one that is NOT the first.
// ─────────────────────────────────────────────────────────────────────────
describe("SettingsModal — the Drive backup picker", () => {
  const makeCounts = (n: number) => ({
    tobaccos: n, pipes: n, wishlist: n, accessories: n, sessions: n,
  });

  function showsPicker(over: Record<string, any> = {}) {
    const setGdriveConfirm = vi.fn();
    const r = renderWithCtx(<CuratorSettingsModal />, baseCtx({
      setGdriveConfirm,
      doGdriveConfirm: vi.fn(),
      gdriveLoadOptionPayload: vi.fn(),
      ...over,
    }));
    return { ...r, setGdriveConfirm };
  }

  /** The picker's options are `role="radio"`. */
  function radios(container: HTMLElement): HTMLElement[] {
    const rs = Array.from(container.querySelectorAll("[role='radio']")) as HTMLElement[];
    expect(rs.length, "the picker does not list its backups").toBeGreaterThan(1);
    return rs;
  }

  it("choosing the SECOND row selects the second, not the first", () => {
    const gdriveConfirm = {
      sel: 0,
      options: [
        { id: "f1", modifiedTime: "2026-07-02T12:00:00Z", counts: makeCounts(9) },
        { id: "f2", modifiedTime: "2026-07-01T12:00:00Z", counts: makeCounts(4) },
      ],
    };
    const { container, setGdriveConfirm } = showsPicker({ gdriveConfirm });
    fireEvent.click(radios(container as HTMLElement)[1]!);
    expect(setGdriveConfirm, "the tapped row selected nothing").toHaveBeenCalledTimes(1);
    // The shape of the call is the rule: `sel` must equal the tapped INDEX.
    const arg = setGdriveConfirm.mock.calls[0]![0];
    const next = typeof arg === "function" ? arg(gdriveConfirm) : arg;
    expect(next.sel, "restoring a backup other than the chosen one").toBe(1);
  });

  it("the « sauvegarde vide » warning describes the CHOSEN row", () => {
    // `sel: 1` and it is the SECOND one that is empty: at `sel: 0` this case
    // would distinguish nothing. The negative half follows, on the same setup
    // inverted, otherwise a panel that always shouts would pass this one.
    const empty = { id: "f2", modifiedTime: "2026-07-01T12:00:00Z", counts: makeCounts(0) };
    const full = { id: "f1", modifiedTime: "2026-07-02T12:00:00Z", counts: makeCounts(9) };

    const a = showsPicker({ gdriveConfirm: { sel: 1, options: [full, empty] } });
    expect(
      (a.container as HTMLElement).textContent || "",
      "the chosen backup is empty and nothing says so — importing it erases everything",
    ).toContain(trFr("backup_empty_warn"));

    const b = showsPicker({ gdriveConfirm: { sel: 0, options: [full, empty] } });
    expect(
      (b.container as HTMLElement).textContent || "",
      "emptiness warning on a FULL backup — the alarm becomes noise",
    ).not.toContain(trFr("backup_empty_warn"));
  });

  it("the « moins de données » warning compares the CHOSEN row", () => {
    // Same setup: the loss is carried by the SECOND option.
    const large = { id: "f1", modifiedTime: "2026-07-02T12:00:00Z", counts: makeCounts(9) };
    const small = { id: "f2", modifiedTime: "2026-07-01T12:00:00Z", counts: makeCounts(1) };
    const local = {
      tobaccos: [{ id: 1 }, { id: 2 }, { id: 3 }], pipes: [], wishlist: [],
      accessories: [], sessions: [],
    };

    const a = showsPicker({ gdriveConfirm: { sel: 1, options: [large, small] }, data: local });
    expect(
      (a.container as HTMLElement).textContent || "",
      "the chosen backup loses tobaccos and nothing says so",
    ).toContain(trFr("restore_fewer_title"));

    const b = showsPicker({ gdriveConfirm: { sel: 0, options: [large, small] }, data: local });
    expect(
      (b.container as HTMLElement).textContent || "",
      "loss alert on a backup BIGGER than the local data",
    ).not.toContain(trFr("restore_fewer_title"));
  });
});

// ─────────────────────────────────────────────────────────────────────────
// Build 48 — « vérifié à 14:07, rien de nouveau » (checked at 14:07, nothing
// new). The multi-device check line also shows when all is well, with the
// time and the number of cloud queries of the day.
describe("SettingsModal — the multi-device check line", () => {
  afterEach(() => { localStorage.removeItem("cave-cloudcheck-diag"); });
  function hhmm(ms: number) {
    const d = new Date(ms);
    return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  }
  function dayKey(ms: number) {
    const d = new Date(ms);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  it("a check with nothing new: the time, « rien de nouveau » and the day's count", () => {
    const ts = Date.now() - 60000;
    localStorage.setItem("cave-cloudcheck-diag", JSON.stringify({ ts, stage: "none", day: dayKey(ts), n: 12 }));
    const { container } = renderWithCtx(<CuratorSettingsModal />, baseCtx());
    const text = (container as HTMLElement).textContent || "";
    expect(text).toContain(trFr("settings_cloudcheck_diag_label") + " " + hhmm(ts) + " — " + trFr("cloudcheck_diag_none"));
    expect(text).toContain(trFr("cloudcheck_diag_today").replace("{n}", "12"));
  });

  it("an offered backup is stated too", () => {
    const ts = Date.now() - 60000;
    localStorage.setItem("cave-cloudcheck-diag", JSON.stringify({ ts, stage: "found", day: dayKey(ts), n: 1 }));
    const { container } = renderWithCtx(<CuratorSettingsModal />, baseCtx());
    expect((container as HTMLElement).textContent).toContain(hhmm(ts) + " — " + trFr("cloudcheck_diag_found"));
  });

  it("a check from another day carries its date, and not today's count", () => {
    const ts = Date.now() - 3 * 86400000;
    localStorage.setItem("cave-cloudcheck-diag", JSON.stringify({ ts, stage: "none", day: dayKey(ts), n: 40 }));
    const { container } = renderWithCtx(<CuratorSettingsModal />, baseCtx());
    const text = (container as HTMLElement).textContent || "";
    expect(text).toContain(trFr("cloudcheck_diag_none"));
    expect(text, "« 14:07 » from three days ago would read as this afternoon").not.toContain(trFr("settings_cloudcheck_diag_label") + " " + hhmm(ts) + " —");
    expect(text).not.toContain(trFr("cloudcheck_diag_today").replace("{n}", "40"));
  });
});

// Build 50 — after a destination switch, the panel offers to put the current
// cellar there. Build 51 — only when that is TRUE: switching back to Dropbox,
// which held this very cellar, said « ne contient pas encore votre cave
// actuelle » with no way to refuse (reported from the iPhone, screenshot).
describe("SettingsModal — sending the cellar to the new destination", () => {
  afterEach(() => {
    for (const k of ["cave-cloud-switched-gdrive", "cave-saved-rev-gdrive", "cave-cellar-rev",
                     "cave-cloud-offer-dismissed-gdrive"]) localStorage.removeItem(k);
  });
  const btn = (c: HTMLElement, key: string) => Array.from(c.querySelectorAll("button, [role='button']"))
    .find((b) => (b.textContent || "").includes(trFr(key))) as HTMLElement | undefined;
  function switched(savedRev: string | null, curRev: string) {
    const sw = Date.now() - 60000;
    localStorage.setItem("cave-cloud-switched-gdrive", String(sw));
    localStorage.setItem("cave-cellar-rev", curRev);
    if (savedRev) localStorage.setItem("cave-saved-rev-gdrive", savedRev);
    return sw;
  }

  it("never backed up here: says so, and the button is the ordinary backup", () => {
    switched(null, "cur1");
    const gdriveSave = vi.fn();
    const { container } = renderWithCtx(<CuratorSettingsModal />, baseCtx({
      cloudProviderId: "gdrive", lastAutoSaveTs: null, gdriveSave,
    }));
    expect((container as HTMLElement).textContent).toContain(trFr("cloud_switch_send_never"));
    fireEvent.click(btn(container as HTMLElement, "cloud_switch_send_btn")!);
    expect(gdriveSave).toHaveBeenCalledTimes(1);
  });

  it("THE REPORT: the destination already has this cellar (same revision) — nothing is shown", () => {
    const sw = switched("cur1", "cur1");
    const { container } = renderWithCtx(<CuratorSettingsModal />, baseCtx({
      cloudProviderId: "gdrive", lastAutoSaveTs: sw - 3000000,
    }));
    const text = (container as HTMLElement).textContent || "";
    expect(text).not.toContain(trFr("cloud_switch_send_changed"));
    expect(text).not.toContain(trFr("cloud_switch_send_never"));
  });

  it("the cellar changed since the last backup here: says so", () => {
    const sw = switched("old1", "cur1");
    const { container } = renderWithCtx(<CuratorSettingsModal />, baseCtx({
      cloudProviderId: "gdrive", lastAutoSaveTs: sw - 3000000,
    }));
    expect((container as HTMLElement).textContent).toContain(trFr("cloud_switch_send_changed"));
  });

  it("a backup from before build 51 (unknown revision): nothing is asserted", () => {
    const sw = switched(null, "cur1");
    const { container } = renderWithCtx(<CuratorSettingsModal />, baseCtx({
      cloudProviderId: "gdrive", lastAutoSaveTs: sw - 3000000,
    }));
    expect((container as HTMLElement).textContent).not.toContain(trFr("cloud_switch_send_changed"));
  });

  it("« Non merci » hides it for that change; a later change may ask again", () => {
    const sw = switched("old1", "cur1");
    const r = renderWithCtx(<CuratorSettingsModal />, baseCtx({ cloudProviderId: "gdrive", lastAutoSaveTs: sw - 3000000 }));
    fireEvent.click(btn(r.container as HTMLElement, "cloud_switch_send_dismiss")!);
    expect((r.container as HTMLElement).textContent).not.toContain(trFr("cloud_switch_send_changed"));
    expect(localStorage.getItem("cave-cloud-offer-dismissed-gdrive")).toBe(String(sw));
    r.unmount();
    localStorage.setItem("cave-cloud-switched-gdrive", String(sw + 5000));   // a later switch
    const r2 = renderWithCtx(<CuratorSettingsModal />, baseCtx({ cloudProviderId: "gdrive", lastAutoSaveTs: sw - 3000000 }));
    expect((r2.container as HTMLElement).textContent).toContain(trFr("cloud_switch_send_changed"));
  });

  it("absent without a destination change (a device installed from scratch)", () => {
    const { container } = renderWithCtx(<CuratorSettingsModal />, baseCtx({
      cloudProviderId: "gdrive", lastAutoSaveTs: null,
    }));
    expect((container as HTMLElement).textContent).not.toContain(trFr("cloud_switch_send_never"));
  });
});
