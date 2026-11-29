// « Annuler » within reach of a keyboard — the undo toast was 24 Tab presses
// away from where focus landed after a delete, against an 8-second lifetime
// (accessibility audit, #12). Three ways in, each locked here: focus is put on
// « Annuler » when it was lost, Ctrl+Z / ⌘Z works while the toast is up, and
// the countdown waits while the user is on the toast.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, act, fireEvent } from "@testing-library/react";
import { AppCtx } from "../AppContext";

vi.mock("../utils/imgCache.ts", async () => {
  const real: any = await vi.importActual("../utils/imgCache.ts");
  return {
    ...real,
    imgCache: {
      open: () => Promise.resolve(null), get: () => Promise.resolve(undefined),
      put: () => Promise.resolve(true), clear: () => Promise.resolve(),
    },
    gcOrphans: () => Promise.resolve(0),
  };
});

let CTX: any = null;
vi.mock("../CuratorApp.tsx", async () => {
  const R: any = await vi.importActual("react");
  const { useAppCtx }: any = await vi.importActual("../AppContext");
  function Probe() { CTX = useAppCtx(); return R.createElement("div", null, "probe"); }
  return { CuratorApp: Probe, default: Probe };
});

import App from "../App";
import { SK } from "../constants";
import { CuratorUndoToast } from "../views/curator/Overlays";

const frame = () => act(async () => { await new Promise((r) => requestAnimationFrame(() => r(null))); });

function toast(extra: any = {}) {
  const restoreFn = vi.fn(), setUndoHeld = vi.fn();
  const ctx: any = {
    t: (k: string) => k, setUndoToast: vi.fn(), setUndoHeld,
    undoToast: { kind: "tobacco", label: "Halvorsen Duskfall", ts: 1, restoreFn },
    ...extra,
  };
  const r = render(<AppCtx.Provider value={ctx}><CuratorUndoToast /></AppCtx.Provider>);
  const undo = r.getByText("btn_undo") as HTMLButtonElement;
  return { ...r, undo, restoreFn, setUndoHeld };
}

afterEach(() => { document.body.innerHTML = ""; });

describe("focus goes to « Annuler » when the delete took it away", () => {
  it("focus on <body> (the trash button is gone) → « Annuler »", async () => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    const { undo } = toast();
    await frame();
    expect(document.activeElement).toBe(undo);
  });
  it("focus still somewhere real (a field being typed in) is never taken", async () => {
    const field = document.createElement("input");
    document.body.appendChild(field);
    field.focus();
    toast();
    await frame();
    expect(document.activeElement).toBe(field);
  });
  it("the shortcut is declared on the button", () => {
    const { undo } = toast();
    expect(undo.getAttribute("aria-keyshortcuts")).toBe("Control+Z Meta+Z");
  });
});

describe("Ctrl+Z / ⌘Z undoes while the toast is up", () => {
  it("Ctrl+Z and ⌘Z both undo", () => {
    const { restoreFn } = toast();
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    fireEvent.keyDown(window, { key: "Z", metaKey: true });
    expect(restoreFn).toHaveBeenCalledTimes(2);
  });
  it("…but never inside a text field, whose own undo the browser keeps", () => {
    const field = document.createElement("textarea");
    document.body.appendChild(field);
    field.focus();
    const { restoreFn } = toast();
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(restoreFn).not.toHaveBeenCalled();
  });
  it("…nor Ctrl+Shift+Z (redo), nor a bare Z", () => {
    const { restoreFn } = toast();
    fireEvent.keyDown(window, { key: "z", ctrlKey: true, shiftKey: true });
    fireEvent.keyDown(window, { key: "z" });
    expect(restoreFn).not.toHaveBeenCalled();
  });
  it("…and does nothing once the toast is gone", () => {
    const restoreFn = vi.fn();
    render(<AppCtx.Provider value={{ t: (k: string) => k, undoToast: null } as any}><CuratorUndoToast /></AppCtx.Provider>);
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(restoreFn).not.toHaveBeenCalled();
  });
});

describe("the toast is held while the user is on it", () => {
  it("focus the USER moves in holds it; leaving releases it", () => {
    const field = document.createElement("input");
    document.body.appendChild(field);
    field.focus();
    const { undo, setUndoHeld } = toast();
    act(() => { undo.focus(); });
    expect(setUndoHeld).toHaveBeenLastCalledWith(true);
    act(() => { field.focus(); });
    expect(setUndoHeld).toHaveBeenLastCalledWith(false);
  });
  it("the focus WE place does not hold it — or it would never close, touch included", async () => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    const { undo, setUndoHeld } = toast();
    await frame();
    expect(document.activeElement).toBe(undo);
    expect(setUndoHeld).not.toHaveBeenCalledWith(true);
  });
});

describe("the 8 s countdown on the real App", () => {
  beforeEach(() => { localStorage.clear(); CTX = null; });
  afterEach(() => { vi.useRealTimers(); });
  async function mount() {
    localStorage.setItem(SK, JSON.stringify({ tobaccos: [], pipes: [], accessories: [], wishlist: [], sessions: [], nxT: 1, nxP: 1, nxA: 1, nxJ: 1, nxW: 1 }));
    localStorage.setItem("cave-terms-accepted", "1");
    localStorage.setItem("cave-curator-welcomed", "1");
    localStorage.setItem("cave-last-export-ts", String(Date.now()));
    await act(async () => { render(<App />); });
    await act(async () => { await new Promise((r) => setTimeout(r, 60)); });
  }
  const t0 = () => ({ kind: "tobacco", label: "x", ts: Date.now(), restoreFn: () => {} });

  it("closes after 8 s; waits while held; restarts a full 8 s on release", async () => {
    await mount();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    act(() => { CTX.setUndoToast(t0()); });
    act(() => { vi.advanceTimersByTime(8100); });
    expect(CTX.undoToast, "an untouched toast still closes").toBeNull();

    act(() => { CTX.setUndoToast(t0()); });
    act(() => { CTX.setUndoHeld(true); });
    act(() => { vi.advanceTimersByTime(60000); });
    expect(CTX.undoToast, "held: still up a minute later").not.toBeNull();

    act(() => { CTX.setUndoHeld(false); });
    act(() => { vi.advanceTimersByTime(7000); });
    expect(CTX.undoToast, "released: a fresh 8 s, not the leftover").not.toBeNull();
    act(() => { vi.advanceTimersByTime(1200); });
    expect(CTX.undoToast).toBeNull();
  });

  it("a hold never outlives its toast: the next one counts down again", async () => {
    await mount();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    act(() => { CTX.setUndoToast(t0()); });
    act(() => { CTX.setUndoHeld(true); });
    act(() => { CTX.setUndoToast(null); });           // « Annuler » pressed while held
    act(() => { CTX.setUndoToast(t0()); });           // the next delete
    act(() => { vi.advanceTimersByTime(8100); });
    expect(CTX.undoToast).toBeNull();
  });
});
