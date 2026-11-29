// Accessibility audit (the built app in Chromium, keyboard + accessibility
// tree) — the fixes, each named after the finding it locks. The modal focus
// defect (#1) lives in curator/Modal.test.tsx, with the honest note on what
// jsdom can and cannot reproduce of it.
import { describe, it, expect, vi } from "vitest";
import { render, fireEvent, act } from "@testing-library/react";
import { AppCtx, type AppCtxType } from "../AppContext";
import { renderWithCtx } from "./viewTestUtils";
import { CuratorJournalView } from "../views/curator/JournalView";
import { CuratorTobaccoFormView } from "../views/curator/TobaccoFormView";
import { CuratorSessionFormView } from "../views/curator/SessionFormView";
import { CuratorSearchModal } from "../views/curator/SearchModal";
import { CuratorAutoUpdateBanner } from "../views/curator/Overlays";
import { TopBar, PressCard } from "../components/curator/primitives";
import { hBars, donutChart } from "../components/Charts";

const tob = { id: "T1", brand: "Brackwater", name: "Duskfall", lots: [] };
const pipe = { id: "P1", brand: "Halvorsen", name: "Sherlock", status: "active" };
const sessions = [
  { id: "S1", date: "2026-11-02", tobaccoId: "T1", pipeId: "P1", duration: "30", rating: 4, weightG: "2" },
  { id: "S2", date: "2026-11-05", tobaccoId: "T1", pipeId: "P1", duration: "30", rating: 4, weightG: "2" },
];
const tpl: Record<string, string> = Object.assign(Object.create(null), { aria_session_named: "Séance du {d} · {what}" });
const t = (k: string) => tpl[k] || k;

function journal(extra: any = {}) {
  return render(
    <AppCtx.Provider value={{
      view: "journal", t, xl: (v: string) => v, lang: "fr", nav: () => {}, weightUnit: "g",
      lengthUnit: "mm", dateFormat: "fr", currencySymbol: "€",
      data: { sessions, tobaccos: [tob], pipes: [pipe], accessories: [], wishlist: [] },
      collapsedSessGroups: { "y-2026": false, "m-2026-11": false, ...(extra.groups || {}) },
      toggleSessGroup: vi.fn(), setSessionDetail: vi.fn(),
      ...extra,
    } as unknown as AppCtxType}>
      <CuratorJournalView />
    </AppCtx.Provider>,
  );
}

describe("#3 — each journal card is named after ITS session", () => {
  it("two sessions → two different names, each with its date and tobacco", () => {
    const { container } = journal();
    const names = Array.from(container.querySelectorAll("[aria-label^='Séance du']")).map((e) => e.getAttribute("aria-label"));
    expect(names.length).toBe(2);
    expect(new Set(names).size).toBe(2);
    for (const n of names) expect(n).toMatch(/Duskfall/);
  });
});

describe("#5 — the journal's year / month headers say whether they are open", () => {
  it("aria-expanded follows the group state", () => {
    const { container } = journal({ sessGrouped: true });
    const exp = Array.from(container.querySelectorAll("[aria-expanded]")).map((e) => e.getAttribute("aria-expanded"));
    expect(exp.length).toBeGreaterThanOrEqual(1);
    expect(exp.every((v) => v === "true" || v === "false")).toBe(true);
  });
  it("PressCard renders aria-expanded only when given", () => {
    const { container } = render(<><PressCard onClick={() => {}} ariaExpanded={false}>a</PressCard><PressCard onClick={() => {}}>b</PressCard></>);
    const [a, b] = Array.from(container.querySelectorAll("[role='button']"));
    expect(a!.getAttribute("aria-expanded")).toBe("false");
    expect(b!.hasAttribute("aria-expanded")).toBe(false);
  });
});

describe("#10 — the search result count is a live region", () => {
  it("present from the first render, before any result", () => {
    const { container } = renderWithCtx(<CuratorSearchModal />, { searchOpen: true, setSearchOpen: vi.fn() });
    const st = container.ownerDocument.querySelector("[role='status'][aria-live='polite']");
    expect(st).toBeTruthy();
    expect(st!.textContent).toContain("search_modal_hint_min");
  });
});

describe("#2 — the update countdown is announced ONCE, not per tick", () => {
  it("fills a polite region with the restart notice and the way out", () => {
    vi.useFakeTimers();
    try {
      const ctx: any = { t: (k: string) => k === "upd_auto_announce" ? "redémarre dans {n} s, « Plus tard »" : k,
        autoUpdateCountdown: 10, cancelAutoUpdate: vi.fn(), dismissCountdown: vi.fn(), doUpdate: vi.fn() };
      const ui = (n: number) => <AppCtx.Provider value={{ ...ctx, autoUpdateCountdown: n }}><CuratorAutoUpdateBanner /></AppCtx.Provider>;
      const { rerender } = render(ui(10));
      act(() => { vi.advanceTimersByTime(200); });
      const region = document.querySelector("[role='status'][aria-live='polite']")!;
      expect(region.textContent).toBe("redémarre dans 10 s, « Plus tard »");
      rerender(ui(9)); rerender(ui(8));
      act(() => { vi.advanceTimersByTime(200); });
      expect(region.textContent, "a tick must not re-announce").toBe("redémarre dans 10 s, « Plus tard »");
    } finally { vi.useRealTimers(); }
  });
});

describe("#7 — chart drill-downs are keyboard buttons", () => {
  it("a clickable bar row is a named, focusable button that Enter activates", () => {
    const onClick = vi.fn();
    const { container } = render(<div>{hBars([{ label: "Halvorsen", value: 3, onClick }, { label: "Ostrava", value: 1 }], 300, "", (v: number) => String(v))}</div>);
    const btns = container.querySelectorAll("[role='button']");
    expect(btns.length, "only the clickable row").toBe(1);
    expect(btns[0]!.getAttribute("tabindex")).toBe("0");
    expect(btns[0]!.getAttribute("aria-label")).toMatch(/^Halvorsen · 3/);
    fireEvent.keyDown(btns[0]!, { key: "Enter" });
    expect(onClick).toHaveBeenCalled();
  });
  it("a clickable donut slice too", () => {
    const onClick = vi.fn();
    const { container } = render(<div>{donutChart([{ label: "Anglais", value: 2, color: "#000", onClick }, { label: "Virginia", value: 1, color: "#111" }], 120, "g", "", (v: number) => String(v))}</div>);
    const slice = container.querySelector("[role='button']")!;
    expect(slice.getAttribute("aria-label")).toBe("Anglais");
    fireEvent.keyDown(slice, { key: " " });
    expect(onClick).toHaveBeenCalled();
  });
});

describe("#8 — the top-bar title yields to its icons", () => {
  it("the icons never shrink and the title truncates", () => {
    const { container } = render(<TopBar title="CATALOGUE" onTitleClick={() => {}} trailing={<button>x</button>} />);
    const bar = container.querySelector("[data-topbar]")!;
    const icons = bar.children[1] as HTMLElement;
    expect(icons.style.flexShrink).toBe("0");
    const clip = bar.querySelector("button span") as HTMLElement;
    expect(clip.style.textOverflow).toBe("ellipsis");
    expect(clip.style.overflow).toBe("hidden");
  });
});

describe("#11 — a greyed save button says what is missing", () => {
  const save = (c: HTMLElement) => Array.from(c.querySelectorAll("button")).find((b) => b.getAttribute("aria-disabled") !== null)!;
  it("tobacco form: names the empty required fields, and only those", () => {
    const { container: a } = renderWithCtx(<CuratorTobaccoFormView />, { view: "addT", form: { brand: "", name: "" }, setForm: vi.fn() });
    expect(save(a).getAttribute("aria-label")).toBe("btn_add — form_missing lbl_brand_lbl, lbl_name_req");
    const { container: b } = renderWithCtx(<CuratorTobaccoFormView />, { view: "addT", form: { brand: "Halvorsen", name: "" }, setForm: vi.fn() });
    expect(save(b).getAttribute("aria-label")).toBe("btn_add — form_missing lbl_name_req");
  });
  it("once it can save, the button is named by its label alone", () => {
    const { container } = renderWithCtx(<CuratorTobaccoFormView />, { view: "addT", form: { brand: "Halvorsen", name: "Duskfall" }, setForm: vi.fn() });
    expect(save(container).getAttribute("aria-disabled")).toBe("false");
    expect(save(container).hasAttribute("aria-label")).toBe(false);
  });
  it("session form: names the missing tobacco and pipe", () => {
    const { container } = renderWithCtx(<CuratorSessionFormView />, {
      view: "addJ", sessForm: { date: "2026-11-29", tobaccoId: "", pipeId: "", lotId: "", weightG: "3" }, setSessForm: vi.fn(),
      accountingEnabled: true,
    });
    const label = save(container).getAttribute("aria-label") || "";
    expect(label).toContain("lbl_tobacco_sel");
    expect(label).toContain("lbl_pipe_sel");
    expect(label).not.toContain("lbl_date");
  });
});
