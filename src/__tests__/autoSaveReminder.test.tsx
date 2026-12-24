// The reminder that cloud auto-save is OFF on a device that uses the cloud
// (utils/autoSaveReminder.ts): the rule, the Home card, and the line under
// the switch in Réglages → Données.

import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent } from "@testing-library/react";
import {
  shouldRemindAutoSaveOff, cloudUsedOnThisDevice, readAutoSaveReminder,
  noteCloudRestoreForAutoSave, writeAutoSavePref, dismissAutoSaveReminder,
  AUTOSAVE_OFFER_KEY, AUTOSAVE_REMINDER_DISMISSED_KEY, CLOUD_USED_KEYS,
} from "../utils/autoSaveReminder";
import { FORBIDDEN } from "../utils/appSettings";
import { renderWithCtx } from "./viewTestUtils";
import { AutoSaveOffCard } from "../components/curator/AutoSaveOffCard";
import { CuratorSettingsModal } from "../views/curator/SettingsModal";
import { LANG } from "../i18n.ts";

const trFr = (k: string) => (LANG.fr as any)[k] || k;
const CARD = "[data-testid='autosave-off-card']";
const WARN = "[data-testid='autosave-off-warn']";

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });

describe("shouldRemindAutoSaveOff", () => {
  const base = { autoSaveOn: false, cloudUsed: true, pendingSync: true, offeredAfterRestore: false, dismissed: false };
  it("off, cloud used, a change not sent: remind", () => {
    expect(shouldRemindAutoSaveOff(base)).toBe(true);
  });
  it("after a cloud restore, even with nothing pending", () => {
    expect(shouldRemindAutoSaveOff({ ...base, pendingSync: false, offeredAfterRestore: true })).toBe(true);
  });
  it("nothing pending and no restore: quiet", () => {
    expect(shouldRemindAutoSaveOff({ ...base, pendingSync: false })).toBe(false);
  });
  it("auto-save on: never", () => {
    expect(shouldRemindAutoSaveOff({ ...base, autoSaveOn: true, offeredAfterRestore: true })).toBe(false);
  });
  it("a device that never used the cloud: never", () => {
    expect(shouldRemindAutoSaveOff({ ...base, cloudUsed: false, offeredAfterRestore: true })).toBe(false);
  });
  it("closed for good: never, the offer after a restore included", () => {
    expect(shouldRemindAutoSaveOff({ ...base, dismissed: true, offeredAfterRestore: true })).toBe(false);
  });
});

describe("what storage says", () => {
  it("an untouched device has not used the cloud", () => {
    expect(cloudUsedOnThisDevice()).toBe(false);
  });
  it.each(CLOUD_USED_KEYS)("%s alone means the cloud was used", (key) => {
    localStorage.setItem(key, "x");
    expect(cloudUsedOnThisDevice()).toBe(true);
  });
  it("the one-hour Google token is not a sign of use", () => {
    localStorage.setItem("gdrive-tk", "x");
    expect(cloudUsedOnThisDevice()).toBe(false);
  });
  it("a restore with the switch off records the offer; with it on, nothing", () => {
    localStorage.setItem("cave-autosave", "1");
    noteCloudRestoreForAutoSave();
    expect(localStorage.getItem(AUTOSAVE_OFFER_KEY)).toBeNull();
    localStorage.setItem("cave-autosave", "0");
    noteCloudRestoreForAutoSave();
    expect(readAutoSaveReminder().offeredAfterRestore).toBe(true);
  });
  it("turning the switch on answers the offer; turning it off leaves it alone", () => {
    localStorage.setItem(AUTOSAVE_OFFER_KEY, "1");
    writeAutoSavePref(false);
    expect(localStorage.getItem("cave-autosave")).toBe("0");
    expect(localStorage.getItem(AUTOSAVE_OFFER_KEY)).toBe("1");
    writeAutoSavePref(true);
    expect(localStorage.getItem("cave-autosave")).toBe("1");
    expect(localStorage.getItem(AUTOSAVE_OFFER_KEY)).toBeNull();
  });
  it("closing for good is remembered and drops the offer", () => {
    localStorage.setItem(AUTOSAVE_OFFER_KEY, "1");
    dismissAutoSaveReminder();
    expect(readAutoSaveReminder()).toMatchObject({ dismissed: true, offeredAfterRestore: false });
  });
  it("neither key ever leaves the device in a backup", () => {
    expect(FORBIDDEN).toContain(AUTOSAVE_OFFER_KEY);
    expect(FORBIDDEN).toContain(AUTOSAVE_REMINDER_DISMISSED_KEY);
  });
});

describe("the Home card", () => {
  function renderCard(ctx: Record<string, any> = {}) {
    const setAutoSaveDrive = vi.fn();
    const r = renderWithCtx(<AutoSaveOffCard />, { t: trFr, autoSaveDrive: false, pendingSync: true, setAutoSaveDrive, ...ctx });
    return { ...r, setAutoSaveDrive };
  }

  it("shown on a device that used the cloud, switch off, a change not sent", () => {
    localStorage.setItem("dropbox-rt", "x");
    const { container } = renderCard();
    const card = container.querySelector(CARD);
    expect(card).not.toBeNull();
    expect(card!.textContent).toContain(trFr("autosave_off_card"));
  });

  it("absent on a device that never used the cloud", () => {
    expect(renderCard().container.querySelector(CARD)).toBeNull();
  });

  it("absent while the switch is on, and with nothing pending", () => {
    localStorage.setItem("dropbox-rt", "x");
    expect(renderCard({ autoSaveDrive: true }).container.querySelector(CARD)).toBeNull();
    expect(renderCard({ pendingSync: false }).container.querySelector(CARD)).toBeNull();
  });

  it("shown after a cloud restore with nothing pending", () => {
    localStorage.setItem("gdrive-account-hint", "x");
    localStorage.setItem(AUTOSAVE_OFFER_KEY, "1");
    expect(renderCard({ pendingSync: false }).container.querySelector(CARD)).not.toBeNull();
  });

  it("stands down while a newer cloud backup is offered", () => {
    localStorage.setItem("dropbox-rt", "x");
    expect(renderCard({ cloudNewerBackup: { id: "f", ts: 1 } }).container.querySelector(CARD)).toBeNull();
  });

  it("« Activer » turns the switch on, in state and in storage", () => {
    localStorage.setItem("dropbox-rt", "x");
    localStorage.setItem(AUTOSAVE_OFFER_KEY, "1");
    const { container, setAutoSaveDrive } = renderCard();
    const btn = Array.from(container.querySelectorAll("button"))
      .find((b) => (b.textContent || "").trim() === trFr("autosave_off_enable"));
    expect(btn, "the button is there").toBeTruthy();
    fireEvent.click(btn!);
    expect(setAutoSaveDrive).toHaveBeenCalledWith(true);
    expect(localStorage.getItem("cave-autosave")).toBe("1");
    expect(localStorage.getItem(AUTOSAVE_OFFER_KEY)).toBeNull();
  });

  it("the × closes it for good, and says so", () => {
    localStorage.setItem("dropbox-rt", "x");
    const { container, setAutoSaveDrive } = renderCard();
    const close = container.querySelector(`button[aria-label="${trFr("autosave_off_dismiss")}"]`);
    expect(close, "labelled by what it does").not.toBeNull();
    fireEvent.click(close!);
    expect(container.querySelector(CARD)).toBeNull();
    expect(localStorage.getItem(AUTOSAVE_REMINDER_DISMISSED_KEY)).toBe("1");
    expect(setAutoSaveDrive, "closing changes no setting").not.toHaveBeenCalled();
    expect(localStorage.getItem("cave-autosave")).toBeNull();
  });
});

describe("the line under the switch in Settings", () => {
  function renderSettings(ctx: Record<string, any> = {}) {
    localStorage.setItem("cave-settings-tab", "data");
    return renderWithCtx(<CuratorSettingsModal />, {
      importModal: true, t: trFr, settingsTab: "data", setSettingsTab: () => {},
      modalOpenTs: { current: 0 },
      data: { tobaccos: [], pipes: [], accessories: [], sessions: [], wishlist: [] },
      tkGet: () => null,
      autoSaveDrive: false,
      setAutoSaveDrive: vi.fn(),
      ...ctx,
    });
  }
  const find = (c: HTMLElement) => c.ownerDocument.querySelector(WARN);

  it("switch off on a device that used the cloud: the line is there", () => {
    localStorage.setItem("gdrive-auto-fid", "x");
    const { container } = renderSettings();
    expect(find(container as HTMLElement)!.textContent).toContain(trFr("autosave_off_warn"));
  });

  it("not on a device that never used the cloud, and not with the switch on", () => {
    const a = renderSettings();
    expect(find(a.container as HTMLElement)).toBeNull();
    a.unmount();
    localStorage.setItem("gdrive-auto-fid", "x");
    const b = renderSettings({ autoSaveDrive: true });
    expect(find(b.container as HTMLElement)).toBeNull();
  });

  it("survives the reminder being closed for good", () => {
    localStorage.setItem("gdrive-auto-fid", "x");
    localStorage.setItem(AUTOSAVE_REMINDER_DISMISSED_KEY, "1");
    const { container } = renderSettings();
    expect(find(container as HTMLElement)).not.toBeNull();
  });
});
